import { and, eq, gte, sql } from "drizzle-orm";
import { initDb as getDb } from "../db";
import { fishermanReports } from "../db/schema";
import { Hono } from "hono";
import { deleteFishermanIdentity, findFishermanByToken, loginFisherman, registerFisherman, toPublic, updateFisherman } from "../lib/fishermen";
import { currentEffectiveProfile, loadActivity } from "../lib/adaptive-profile";
import { classIsStale, profileView, profileViewEnabled } from "../lib/profile-view";
import { recordClass } from "../lib/class-history";
import { saveIncident } from "../lib/incident-store";
import { answerCrossCheck, answerFollowup, crossCheckFor, pendingFollowup, pendingFollowups } from "../lib/report-followup";
import { ANON_DEVICE_ID, APP_EVENTS, anonAppId, recordEvent, wibDay } from "../lib/app-events";
import { getClientIp } from "../lib/rate-limit";
import { UX_MAX_PER_DEVICE_DAY, UX_SESSION, UX_STEP_LOG, cleanSteps, saveSteps } from "../lib/ux-steps";
import { redis } from "../lib/redis";
import { ALLOWED_BEACH_LOCATIONS } from "../types";

const route = new Hono();

const ERRORS: Record<string, string> = {
	invalid_phone: "Nomor WhatsApp tidak valid",
	invalid_beach: "Pantai asal tidak dikenal",
	invalid_profile: "Jawaban profil belum lengkap atau di luar batas",
	consent_required: "Persetujuan diperlukan",
};

/** Token from the app: header X-Fisherman-Token (or body.fishermanToken for queued offline reports). */
export const tokenFrom = (header: string | undefined, body?: Record<string, unknown> | null) =>
	header || (typeof body?.fishermanToken === "string" ? body.fishermanToken : null);

/**
 * POST /api/fishermen/register { phone, homeBeach, profile, consent: true }
 * -> { ok, fisherman: { id, phoneLast4, homeBeach, profile }, token }
 * Registering the same number again updates the fisherman and issues a new token.
 */
route.post("/fishermen/register", async (c) => {
	const body = await c.req.json<Record<string, unknown>>().catch(() => null);
	if (!body) return c.json({ ok: false, error: "Invalid JSON" }, 400);
	const res = await registerFisherman(body);
	if (!res.ok) return c.json({ ok: false, error: res.error, message: ERRORS[res.error] }, 422);
	const row = findFishermanByToken(res.token);
	if (row) await recordClass(row, res.created ? "registration" : "re-registration");
	return c.json({ ok: true, fisherman: res.fisherman, token: res.token, created: res.created }, res.created ? 201 : 200);
});

/**
 * POST /api/fishermen/login { phone } -> { ok, fisherman, token } (30 Nov 2026): a registered number
 * logs in on one more phone with his saved profile; 404 not_registered when the number is new.
 * At most 30 tries per IP and hour, so numbers cannot be guessed in bulk.
 */
route.post("/fishermen/login", async (c) => {
	const body = await c.req.json<Record<string, unknown>>().catch(() => null);
	const key = `login-tries:${getClientIp(c.req.header("x-forwarded-for"))}`;
	const n = await redis.incr(key).catch(() => 0);
	if (n === 1) await redis.expire(key, 3600).catch(() => undefined);
	if (n > 30) return c.json({ ok: false, error: "too_many", message: "Terlalu banyak percobaan. Coba lagi nanti." }, 429);
	const res = loginFisherman(body?.phone);
	if (!res.ok) {
		return res.error === "not_registered"
			? c.json({ ok: false, error: "not_registered", message: "Nomor ini belum terdaftar. Silakan daftar dulu." }, 404)
			: c.json({ ok: false, error: res.error, message: ERRORS.invalid_phone }, 422);
	}
	return c.json({ ok: true, fisherman: res.fisherman, token: res.token });
});

/** GET /api/fishermen/me (X-Fisherman-Token) */
route.get("/fishermen/me", async (c) => {
	const f = findFishermanByToken(c.req.header("X-Fisherman-Token"));
	if (!f) return c.json({ ok: false, error: "registration_required" }, 401);
	// His own activity is shown to him. The model category is shown only as colours ("Profil Anda"),
	// unless PROFILE_CLASS_VISIBLE=false.
	// Where his reports of the last 30 days came from, so he can see WhatsApp reports count too.
	const since = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 19).replace("T", " ");
	const channels = getDb()
		.select({ channel: fishermanReports.channel, n: sql<number>`count(*)` })
		.from(fishermanReports)
		.where(and(eq(fishermanReports.fishermanId, f.id), gte(fishermanReports.createdAt, since)))
		.groupBy(fishermanReports.channel)
		.all();
	const whatsapp = channels.filter((r) => r.channel === "WHATSAPP").reduce((n, r) => n + Number(r.n), 0);
	const app = channels.filter((r) => r.channel !== "WHATSAPP").reduce((n, r) => n + Number(r.n), 0);
	const effective = currentEffectiveProfile(f);
	// Catch up a class that is behind his current profile, but never keep the page waiting long.
	if (profileViewEnabled() && classIsStale(f.id, effective))
		await Promise.race([recordClass(f, "catch-up"), new Promise((r) => setTimeout(r, 3000))]);
	const view = profileView(f.id, effective);
	return c.json({
		ok: true,
		fisherman: toPublic(f),
		activity: { ...loadActivity(f.id), channels_30d: { app, whatsapp } },
		...(view ? { profile_view: view } : {}),
	});
});

/**
 * DELETE /api/fishermen/me (X-Fisherman-Token): "Hapus data saya". His identity, answers and class
 * history are deleted; his reports and incidents stay as anonymous rows (lib/fishermen.ts).
 */
route.delete("/fishermen/me", (c) => {
	const f = findFishermanByToken(c.req.header("X-Fisherman-Token"));
	if (!f) return c.json({ ok: false, error: "registration_required" }, 401);
	deleteFishermanIdentity(f);
	console.log("[fishermen] identity deleted at his request:", f.id);
	return c.json({ ok: true, deleted: true });
});

/**
 * GET /api/fishermen/me/followup (X-Fisherman-Token): the two Beranda questions after his own sign
 * report of the last 24 h (app or WhatsApp). { pending: null } when there is nothing to ask.
 */
/** The open questions: the first (older clients) and all of them, oldest first (Beranda ‹ 1 / 2 ›). */
const openOf = (fishermanId: string) => {
	const all = pendingFollowups(fishermanId);
	return { pending: all[0] ?? null, all };
};

route.get("/fishermen/me/followup", (c) => {
	const f = findFishermanByToken(c.req.header("X-Fisherman-Token"));
	if (!f) return c.json({ ok: false, error: "registration_required" }, 401);
	// The others of his home beach: "angin kencang datang?" after someone else's sign report.
	return c.json({ ok: true, ...openOf(f.id), crosscheck: crossCheckFor(f.id, f.homeBeach) });
});

/** POST /api/fishermen/me/followup { reportId, kind: "response" | "hazard", value } (X-Fisherman-Token) */
route.post("/fishermen/me/followup", async (c) => {
	const f = findFishermanByToken(c.req.header("X-Fisherman-Token"));
	if (!f) return c.json({ ok: false, error: "registration_required" }, 401);
	const body = await c.req.json<Record<string, unknown>>().catch(() => null);
	const kind = body?.kind;
	if (kind === "crosscheck") {
		// One tap: "Ya, ada" is saved as a strong-wind incident at his beach (it answers the question
		// and confirms the others' signs in the Trust Index); "Tidak ada" is saved as an answer.
		const value = body?.value;
		if (value !== "came" && value !== "not_came") return c.json({ ok: false, error: "invalid_value" }, 400);
		if (!crossCheckFor(f.id, f.homeBeach)) return c.json({ ok: false, error: "no_question" }, 409);
		if (value === "came") {
			saveIncident({ fishermanId: f.id, beach: f.homeBeach, type: "angin_kencang", channel: "APP" });
			void recordClass(f, "incident");
		} else answerCrossCheck({ fishermanId: f.id, beach: f.homeBeach, channel: "APP" });
		return c.json({ ok: true, ...openOf(f.id), crosscheck: crossCheckFor(f.id, f.homeBeach) });
	}
	if (kind !== "response" && kind !== "hazard") return c.json({ ok: false, error: "invalid_kind" }, 400);
	// One tap: "Ya, datang" is saved as a strong-wind incident at the beach of his report.
	if (kind === "hazard" && body?.value === "came") {
		const open = pendingFollowups(f.id);
		const p = typeof body?.reportId === "number" ? open.find((x) => x.reportId === body.reportId) : open[0];
		if (!p) return c.json({ ok: false, error: open.length ? "stale_report" : "no_report" }, 409);
		if (!p.needHazard) return c.json({ ok: false, error: "already_answered" }, 409);
		saveIncident({ fishermanId: f.id, beach: p.beach, type: "angin_kencang", channel: "APP" });
		void recordClass(f, "incident");
		return c.json({ ok: true, ...openOf(f.id), crosscheck: crossCheckFor(f.id, f.homeBeach) });
	}
	const res = answerFollowup({
		fishermanId: f.id, kind, value: String(body?.value ?? ""), channel: "APP",
		reportId: typeof body?.reportId === "number" ? body.reportId : undefined,
	});
	if (!res.ok) return c.json(res, res.error === "invalid_value" ? 400 : 409);
	return c.json({ ...res, crosscheck: crossCheckFor(f.id, f.homeBeach) });
});

/**
 * POST /api/fishermen/me/events { event: app_open | warning_seen | why_open | push_click, ref?, beach? }
 * (X-Fisherman-Token): the usage log of the field study. Repeats on the same WIB day are one row.
 */
route.post("/fishermen/me/events", async (c) => {
	const f = findFishermanByToken(c.req.header("X-Fisherman-Token"));
	if (!f) return c.json({ ok: false, error: "registration_required" }, 401);
	const body = await c.req.json<Record<string, unknown>>().catch(() => null);
	const event = body?.event;
	if (typeof event !== "string" || !(APP_EVENTS as readonly string[]).includes(event)) return c.json({ ok: false, error: "invalid_event" }, 400);
	const recorded = recordEvent({
		fishermanId: f.id, event: event as (typeof APP_EVENTS)[number], channel: "APP",
		ref: typeof body?.ref === "string" ? body.ref : "", beach: typeof body?.beach === "string" ? body.beach : f.homeBeach,
	});
	return c.json({ ok: true, recorded });
});

/**
 * POST /api/events/anon { deviceId, event, ref?, beach? }: the same usage log for people who use
 * the app without registering, under a random id kept on the phone (no number, no name).
 * At most 300 rows per IP and day, so the log cannot be flooded.
 */
route.post("/events/anon", async (c) => {
	const body = await c.req.json<Record<string, unknown>>().catch(() => null);
	const deviceId = body?.deviceId, event = body?.event;
	if (typeof deviceId !== "string" || !ANON_DEVICE_ID.test(deviceId)) return c.json({ ok: false, error: "invalid_device" }, 400);
	if (typeof event !== "string" || !(APP_EVENTS as readonly string[]).includes(event)) return c.json({ ok: false, error: "invalid_event" }, 400);
	const key = `anon-events:${getClientIp(c.req.header("x-forwarded-for"))}:${wibDay()}`;
	const n = await redis.incr(key).catch(() => 0);
	if (n === 1) await redis.expire(key, 2 * 24 * 3600).catch(() => undefined);
	if (n > 300) return c.json({ ok: false, error: "too_many" }, 429);
	const beach = typeof body?.beach === "string" && (ALLOWED_BEACH_LOCATIONS as readonly string[]).includes(body.beach) ? body.beach : null;
	const recorded = recordEvent({ fishermanId: anonAppId(deviceId), event: event as (typeof APP_EVENTS)[number], channel: "APP", ref: typeof body?.ref === "string" ? body.ref : "", beach });
	return c.json({ ok: true, recorded });
});

/**
 * POST /api/ux/steps { deviceId, session, steps: [{ step, screen?, detail?, at }] } (X-Fisherman-Token optional):
 * the step log of the field tasks (17 Dec 2026). Up to 50 steps a call, 5000 per phone and day.
 */
route.post("/ux/steps", async (c) => {
	if (!UX_STEP_LOG) return c.json({ ok: true, saved: 0, off: true });
	const body = await c.req.json<Record<string, unknown>>().catch(() => null);
	const deviceId = body?.deviceId, session = body?.session;
	if (typeof deviceId !== "string" || !ANON_DEVICE_ID.test(deviceId)) return c.json({ ok: false, error: "invalid_device" }, 400);
	if (typeof session !== "string" || !UX_SESSION.test(session)) return c.json({ ok: false, error: "invalid_session" }, 400);
	const steps = cleanSteps(body?.steps);
	if (!steps.length) return c.json({ ok: true, saved: 0 });
	const key = `ux-steps:${deviceId}:${wibDay()}`;
	const n = await redis.incrBy(key, steps.length).catch(() => 0);
	if (n === steps.length) await redis.expire(key, 2 * 24 * 3600).catch(() => undefined);
	if (n > UX_MAX_PER_DEVICE_DAY) return c.json({ ok: false, error: "too_many" }, 429);
	const f = findFishermanByToken(c.req.header("X-Fisherman-Token"));
	return c.json({ ok: true, saved: saveSteps(deviceId, f?.id ?? null, session, steps) });
});

/** PUT /api/fishermen/me { homeBeach?, profile? } (X-Fisherman-Token) */
route.put("/fishermen/me", async (c) => {
	const f = findFishermanByToken(c.req.header("X-Fisherman-Token"));
	if (!f) return c.json({ ok: false, error: "registration_required" }, 401);
	const body = await c.req.json<Record<string, unknown>>().catch(() => null);
	if (!body) return c.json({ ok: false, error: "Invalid JSON" }, 400);
	const res = updateFisherman(f, body);
	if (!res.ok) return c.json({ ok: false, error: res.error, message: ERRORS[res.error] }, 422);
	const row = findFishermanByToken(c.req.header("X-Fisherman-Token"));
	// Awaited, so the Profil page opened right after saving shows the new class, not the old one.
	if (row) await recordClass(row, "profile-update");
	return c.json({ ok: true, fisherman: res.fisherman });
});

export default route;
