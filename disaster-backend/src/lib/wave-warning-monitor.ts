/**
 * BMKG high-wave warning, Tinggi or higher, for a beach's sea area: sent once to the beach's WhatsApp
 * group, push and buzzer, like the nowcast (Warning Strategy Matrix Update, table 3 and the sending
 * table, agreed 8 Dec 2026). Sedang is WASPADA and is shown in the app only. The message is the beach's
 * current final card (groupMessageFor), which also records the warning so the AMAN message follows
 * when the beach is back to AMAN.
 *
 * BMKG issues the warning about once a day for 3 days; it is sent again only when it is news for the
 * beach: a new warning period, or a higher category than the one already sent in that period.
 */
import { createHash } from "node:crypto";
import { ALERTS_CHANNEL, ALERTS_STREAM, BMKG_NOWCAST_ENABLED } from "../config";
import { BEACH_SEA_AREA, getBeachWaves, WAVE_CATS, type WaveInfo } from "./bmkg-waves";
import { redis } from "./redis";
import { dateTimeWib, waveWarningActive, waveWarningLevel, WAVE_RANGE } from "./warning-message";

const SENT_KEY = (beach: string) => `wave:sent:${beach}`;
const INTERVAL_MS = 5 * 60_000; // BMKG Maritim is cached 30 minutes

type Sent = { validFrom: number | null; category: string };

type Deps = {
	wavesFor?: (beach: string, now: number) => Promise<WaveInfo | null>;
	/** Group -> the beaches it covers (default: OPENCLAW_BEACH_GROUPS / OPENCLAW_BROADCAST_GROUPS). */
	groupsFor?: (beaches: string[]) => Map<string, string[]>;
	sendWhatsApp?: (group: string, text: string) => Promise<void>;
	messageFor?: (beach: string) => Promise<string>;
	publishIot?: (event: unknown) => Promise<unknown>;
	likLevelFor?: (beach: string) => Promise<string | null>;
};

/** Alert event for push/SSE/WS/IoT, same shape as the nowcast's (source BMKG). */
export function buildWaveAlertEvent(beach: string, w: NonNullable<WaveInfo["warning"]>, area: string, now = Date.now(), likLevel: string | null = null) {
	const l = String(likLevel ?? "").toUpperCase();
	const bahaya = l === "SIAGA" || l === "EKSTREM";
	const range = WAVE_RANGE[w.category] ?? w.category;
	const until = w.validUntil ? ` sampai ${dateTimeWib(w.validUntil)} WIB` : "";
	const event = `Gelombang ${w.category} (${range})`;
	const action = bahaya
		? `BAHAYA: BMKG memperingatkan gelombang ${range} di ${area}${until} dan nelayan juga melaporkan tanda alam bahaya. Jangan melaut.`
		: `Peringatan gelombang tinggi BMKG: ${range} di ${area}${until}. Tunda melaut sampai peringatan berakhir.`;
	return {
		alertId: `bmkg-wave-${createHash("sha1").update(`${beach}|${w.validFrom}|${w.category}`).digest("hex").slice(0, 16)}`,
		source: "BMKG",
		beachLocation: beach,
		riskLevel: bahaya ? "ekstrem" : "siaga",
		serverTimestamp: now,
		reporterCount: 0,
		decision: { is_actionable: true, shouldDistribute: true, final_risk_level: bahaya ? "EKSTREM" : "SIAGA", community_characteristics: "Actionable" },
		reassurance: { shapRisk: l || "NORMAL", bmkgRisk: "HIGH", agreed: bahaya, finalLevel: bahaya ? "EKSTREM" : "SIAGA" },
		ml: { action_recommendation: action, active_warning: [], triggered_lik_codes: [], sign_description: event },
		input: { lik_codes: [], beach_location: beach },
		bmkg: { id: `wave|${area}|${w.validFrom}`, event, headline: `Peringatan gelombang tinggi BMKG, ${area}`, effective: w.validFrom, expires: w.validUntil, sent: null },
	};
}

/** Is this warning news for the beach (not sent yet in this period, or a higher category)? */
export function waveNews(w: NonNullable<WaveInfo["warning"]>, last: Sent | null): boolean {
	if (!last || last.validFrom !== w.validFrom) return true;
	return WAVE_CATS.indexOf(w.category as (typeof WAVE_CATS)[number]) > WAVE_CATS.indexOf(last.category as (typeof WAVE_CATS)[number]);
}

async function storedLikLevel(beach: string): Promise<string | null> {
	const { getActiveWarning } = await import("./crowdsource");
	const active = await getActiveWarning(beach).catch(() => null);
	return (active?.alertEvent as { ml?: { lik_risk_level?: string } } | undefined)?.ml?.lik_risk_level ?? null;
}

/** One pass over the beaches with a BMKG sea area. */
export async function runWaveWarningCheck(deps: Deps = {}, now = Date.now()) {
	const wavesFor = deps.wavesFor ?? getBeachWaves;
	const fresh: string[] = [];
	for (const beach of Object.keys(BEACH_SEA_AREA)) {
		const info = await wavesFor(beach, now).catch(() => null);
		const w = info?.warning ?? null;
		if (!info || !w || !waveWarningActive(w, now) || waveWarningLevel(w.category) < 2) continue;
		let last: Sent | null = null;
		try {
			const raw = await redis.get(SENT_KEY(beach));
			last = raw ? (JSON.parse(raw) as Sent) : null;
		} catch {
			last = null;
		}
		if (!waveNews(w, last)) continue;
		const ttl = Math.max(3600, Math.ceil(((w.validUntil ?? now + 3 * 86_400_000) - now) / 1000) + 3600);
		await redis.set(SENT_KEY(beach), JSON.stringify({ validFrom: w.validFrom, category: w.category } satisfies Sent), { EX: ttl });

		const lik = await (deps.likLevelFor ?? storedLikLevel)(beach).catch(() => null);
		const json = JSON.stringify(buildWaveAlertEvent(beach, w, info.areaName, now, lik));
		await redis.xAdd(ALERTS_STREAM, "*", { json });
		await redis.publish(ALERTS_CHANNEL, json);
		await deps.publishIot?.(JSON.parse(json)).catch(() => undefined);
		fresh.push(beach);
	}
	if (fresh.length) {
		const { beachesByGroup } = await import("./openclaw");
		const { groupMessageFor } = await import("./group-alert");
		for (const [group, own] of (deps.groupsFor ?? beachesByGroup)(fresh)) {
			const texts: string[] = [];
			for (const b of own) texts.push(await (deps.messageFor ?? ((x: string) => groupMessageFor(x)))(b).catch(() => ""));
			const text = texts.filter(Boolean).join("\n\n");
			if (text) await deps.sendWhatsApp?.(group, text).catch(() => undefined);
		}
		void import("./warning-history").then((m) => m.noteWarningChange()).catch(() => undefined);
	}
	return { beaches: fresh };
}

let timer: ReturnType<typeof setInterval> | null = null;
let monitorDeps: Deps | null = null;

/** Runs one pass now (used by the UAT test switch so a simulated high-wave warning is sent at once). */
export function triggerWaveWarningCheck() {
	return runWaveWarningCheck(monitorDeps ?? {});
}

export function startWaveWarningMonitor(deps: Deps) {
	monitorDeps = deps;
	if (!BMKG_NOWCAST_ENABLED || timer) return;
	const run = () =>
		runWaveWarningCheck(deps)
			.then((r) => r.beaches.length && console.log("[bmkg-waves] high-wave warning sent", r.beaches))
			.catch((err) => console.error("[bmkg-waves] check failed", err instanceof Error ? err.message : err));
	setTimeout(run, 20_000);
	timer = setInterval(run, INTERVAL_MS);
}
