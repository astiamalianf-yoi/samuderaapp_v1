import { Hono } from "hono";
import { redis } from "../lib/redis";
import { beachesByGroup, sendOpenClawToGroups } from "../lib/openclaw";
import { groupMessageFor } from "../lib/group-alert";
import { beachStatus } from "../lib/map-status";

const route = new Hono();

const BEACH_COORDS = [
	{ slug: "pantai_lampuuk", name: "Pantai Lampuuk", lat: 5.4487, lon: 95.2144 },
	{ slug: "pantai_lhoknga", name: "Pantai Lhoknga", lat: 5.4733, lon: 95.2167 },
	{ slug: "pantai_ulee_lheue", name: "Pantai Ulee Lheue", lat: 5.5547, lon: 95.3172 },
	{ slug: "pantai_kuala_gigieng", name: "Pantai Kuala Gigieng", lat: 5.6189, lon: 95.4027 },
	{ slug: "pantai_lamnga", name: "Pantai Lamnga", lat: 5.6155, lon: 95.416 },
	{ slug: "pantai_peukan_bada", name: "Pantai Peukan Bada", lat: 5.548, lon: 95.266 },
	{ slug: "pantai_lampulo", name: "Pantai Lampulo", lat: 5.583, lon: 95.323 },
	{ slug: "pantai_leupung", name: "Pantai Leupung", lat: 5.387, lon: 95.256 },
	{ slug: "pantai_depok", name: "Pantai Depok", lat: -7.8856, lon: 110.3319 },
	{ slug: "pantai_samas", name: "Pantai Samas", lat: -8.0283, lon: 110.3275 },
	{ slug: "pantai_pangandaran", name: "Pantai Pangandaran", lat: -7.6955, lon: 108.653 },
	{ slug: "pantai_batu_karas", name: "Pantai Batu Karas", lat: -7.7486, lon: 108.4966 },
	{ slug: "pantai_bojongsalawe", name: "Pantai Bojongsalawe", lat: -7.7033, lon: 108.5275 },
];

const MOON_PHASE: Record<string, string> = {
	"New Moon": "Bulan Baru",
	"Waxing Crescent": "Bulan Sabit Meningkat",
	"First Quarter": "Bulan Separuh",
	"Waxing Gibbous": "Bulan Cembung Meningkat",
	"Full Moon": "Bulan Purnama",
	"Waning Gibbous": "Bulan Cembung Menurun",
	"Last Quarter": "Bulan Separuh Akhir",
	"Waning Crescent": "Bulan Sabit Menurun",
};

/** "2026-12-04T06:52" (local time of the beach, as open-meteo gives it) -> "06.52". */
export function clockOf(iso: string | undefined): string | null {
	const m = /T(\d{2}):(\d{2})/.exec(String(iso ?? ""));
	return m ? `${m[1]}.${m[2]}` : null;
}

/**
 * Sunrise, sunset and moon phase for ONE beach (3 Dec 2026). Before, one request asked open-meteo for
 * all eight beaches at once, which returns a list, so nothing was read; and the moon phase was asked
 * for Jakarta (-6.2, 106.8). Sunrise in Aceh is about 40 minutes later than in Jakarta.
 */
export async function fetchAstronomy(lat: number, lon: number, fetcher: typeof fetch = fetch): Promise<Astronomy> {
	try {
		const res = await fetcher(
			`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&daily=sunrise,sunset&timezone=Asia/Jakarta&forecast_days=1`,
		);
		if (!res.ok) return null;
		const data = (await res.json()) as { daily?: { sunrise?: string[]; sunset?: string[] } };
		const sunrise = clockOf(data.daily?.sunrise?.[0]);
		const sunset = clockOf(data.daily?.sunset?.[0]);
		if (!sunrise || !sunset) return null;

		let moonPhase = "";
		const key = process.env.WEATHERAPI_KEY;
		if (key) {
			const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
			const moonRes = await fetcher(`https://api.weatherapi.com/v1/astronomy.json?key=${key}&q=${lat},${lon}&dt=${today}`).catch(() => null);
			if (moonRes?.ok) {
				const moonData = (await moonRes.json()) as { astronomy?: { astro?: { moon_phase?: string } } };
				const rawPhase = moonData.astronomy?.astro?.moon_phase;
				moonPhase = rawPhase ? MOON_PHASE[rawPhase] ?? rawPhase : "";
			}
		}
		return { sunrise, sunset, moonPhase };
	} catch (err) {
		console.error("[broadcast-morning] Failed to fetch astronomy:", err);
		return null;
	}
}

/** A warning level in either vocabulary (fusion: waspada/siaga/ekstrem; legacy: unsafe…). */
export const isWarningLevel = (level: string) => /unsafe|waspada|siaga|ekstrem|awas/i.test(level);

type Astronomy = { sunrise: string; sunset: string; moonPhase: string } | null;

/**
 * The morning message before the fishermen go to sea (27 Nov 2026): for each group, the current
 * final card of its beach exactly as the app shows it now, in the Warning Strategy Matrix wording
 * (rows 1–19, the same text as the group warnings), with a greeting and sunrise / moon phase.
 * It reports the status; it does not count as a sent warning (no AMAN message follows from it).
 */
export async function buildMorningFor(beaches: string[], astronomy: Astronomy): Promise<string> {
	const cards = await Promise.all(beaches.map((b) => groupMessageFor(b, null, undefined, { mark: false })));
	const sections = ["\u{1F305} *SELAMAT PAGI*", "", cards.join("\n\n---\n\n")];
	if (astronomy) {
		sections.push("", "\u{1F319} *INFO LAUT*", `Matahari terbit ${astronomy.sunrise} WIB · terbenam ${astronomy.sunset} WIB`);
		if (astronomy.moonPhase) sections.push(`Fase bulan: ${astronomy.moonPhase}`);
	}
	return sections.join("\n");
}

/** Sends the morning message to every WhatsApp group (each about its own beach). */
export async function runMorningBroadcast(): Promise<{ sent: boolean; groups: number; alertsCount: number; weatherAvailable: boolean; astronomyAvailable: boolean }> {
	console.log("[broadcast-morning] Starting morning broadcast...");
	const groups = beachesByGroup(BEACH_COORDS.map((b) => b.slug));
	console.log("[broadcast-morning] Sending broadcast to", groups.size, "group(s)");
	let unsafeCount = 0;
	let astronomyAvailable = false;
	for (const [group, beaches] of groups) {
		for (const b of beaches) {
			const st = await beachStatus(b).catch(() => null);
			if (st && st.level !== "NORMAL") unsafeCount += 1;
		}
		// Sun and moon of the group's own beach (each group is about one beach).
		const at = BEACH_COORDS.find((c) => c.slug === beaches[0]);
		const astronomy = at ? await fetchAstronomy(at.lat, at.lon) : null;
		if (astronomy) astronomyAvailable = true;
		await sendOpenClawToGroups([group], await buildMorningFor(beaches, astronomy), { kind: "morning" });
	}
	return { sent: groups.size > 0, groups: groups.size, alertsCount: unsafeCount, weatherAvailable: true, astronomyAvailable };
}

/** Only with the researcher key: otherwise anyone could make the bot message every group. */
export function broadcastKeyOk(given: string | null | undefined, expected = process.env.RESEARCH_API_KEY): boolean {
	return Boolean(expected) && given === expected;
}

/** Manual trigger (testing): GET /api/broadcast/morning with header X-Research-Key. */
route.get("/broadcast/morning", async (c) => {
	if (!broadcastKeyOk(c.req.header("X-Research-Key"))) return c.json({ ok: false, error: "unauthorized" }, 401);
	try {
		return c.json({ ok: true, ...(await runMorningBroadcast()) });
	} catch (err) {
		console.error("[broadcast-morning] Failed to send:", err);
		return c.json({ ok: true, sent: false, error: "Failed to send broadcast" }, 500);
	}
});

/**
 * Daily schedule: MORNING_BROADCAST_TIME (WIB, "HH:MM", default 05:30; empty = off). Checked every
 * minute; a Redis key makes sure it is sent once per day even after a restart.
 */
export function morningDue(now: Date, time: string, lastSentDay: string | null): { due: boolean; day: string } {
	const wib = new Date(now.getTime() + 7 * 3600_000);
	const day = wib.toISOString().slice(0, 10);
	const m = /^(\d{1,2}):(\d{2})$/.exec(time.trim());
	if (!m) return { due: false, day };
	const minutes = wib.getUTCHours() * 60 + wib.getUTCMinutes();
	const target = Number(m[1]) * 60 + Number(m[2]);
	return { due: minutes >= target && minutes < target + 60 && lastSentDay !== day, day };
}

export function startMorningSchedule(time = process.env.MORNING_BROADCAST_TIME ?? "03:30") {
	if (!time.trim()) {
		console.log("[broadcast-morning] daily schedule off (MORNING_BROADCAST_TIME empty)");
		return;
	}
	const tick = async () => {
		try {
			const last = await redis.get("broadcast:morning:last-day");
			const { due, day } = morningDue(new Date(), time, last);
			if (!due) return;
			await redis.set("broadcast:morning:last-day", day, { EX: 3 * 86400 });
			await runMorningBroadcast();
		} catch (err) {
			console.error("[broadcast-morning] scheduled run failed:", err);
		}
	};
	setInterval(tick, 60_000);
	console.log(`[broadcast-morning] daily at ${time} WIB`);
}

export default route;
