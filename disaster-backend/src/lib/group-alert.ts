import { warningSignLabel, BEACH_DISPLAY } from "./whatsapp-commands";
import { buildWarningMessage, strategyTraits, toWhatsAppText, type MarineInput, type MsgLevel } from "./warning-message";
import { APP_URL, WHATSAPP_BOT_NUMBER } from "../config";

/**
 * The warning sent to a beach's WhatsApp group (and shown in the app to users who have not
 * registered): the agreed wording of 23 Nov 2026 (Warning Strategy Matrix, rows 1–15), built by
 * warning-message.ts from the community view of the beach (community strategy, LIK fused with BMKG now).
 */
const norm = (v: unknown): MsgLevel => {
	const s = String(v ?? "").toUpperCase();
	if (s === "BAHAYA" || s === "EKSTREM") return "EKSTREM";
	if (s === "SIAGA" || s === "HIGH") return "SIAGA";
	if (s === "WASPADA" || s === "MEDIUM") return "WASPADA";
	return "NORMAL";
};

/** wa.me link to the bot with "!lapor" typed (a real command), the help link with "!tolong", and the app's Kejadian page. */
export const reportUrl = () => (WHATSAPP_BOT_NUMBER ? `wa.me/${WHATSAPP_BOT_NUMBER}?text=%21lapor` : null);
export const tolongUrl = () => (WHATSAPP_BOT_NUMBER ? `wa.me/${WHATSAPP_BOT_NUMBER}?text=%21tolong` : null);
export const kejadianUrl = () => `${APP_URL.replace(/^https?:\/\//, "").replace(/\/$/, "")}/kejadian`;

export function formatGroupAlert(p: {
	beachLocation: string;
	/** All signs in the warning (earlier ones too); none for a BMKG-only message. */
	codes: string[];
	/** The fishermen's own level for the beach (ml.lik_risk_level); null when there is no LIK warning. */
	likLevel: unknown;
	/** The final level shown on the card (LIK fused with BMKG now). */
	finalLevel: unknown;
	strategyCode?: string | null;
	/** BMKG level from the forecast (wind/weather), without the official warning. */
	bmkgForecastLevel?: unknown;
	windKmh?: number | null;
	weather?: string | null;
	/** Forecast window with bad weather (from getBmkgData periodStart/periodEnd). */
	bmkgPeriod?: { start: number; end: number } | null;
	bmkgWarnings?: { event?: string; expires?: number | null; effective?: number | null; sent?: number | null }[];
	/** BMKG Maritim: sea wind, waves, high-wave warning in force (map-status marineInput). */
	marine?: MarineInput | null;
	reporterCount: number;
	startedAt: number;
	endsAt?: number | null;
	now?: number;
}): string {
	const beach = BEACH_DISPLAY[p.beachLocation] ?? p.beachLocation;
	const w0 = (p.bmkgWarnings ?? []).find((w) => w.event);
	const hasLik = p.likLevel != null && norm(p.likLevel) !== "NORMAL" && p.codes.length > 0;
	const traits = strategyTraits(p.strategyCode);
	const blocks = buildWarningMessage({
		beach,
		final: norm(p.finalLevel),
		lik: hasLik ? {
			level: norm(p.likLevel),
			signs: p.codes.map(warningSignLabel).join("; "),
			reporters: Math.max(1, p.reporterCount || 1),
			highTrust: traits.highTrust,
			inaction: traits.inaction,
			startedAt: p.startedAt,
			endsAt: p.endsAt ?? null,
		} : null,
		bmkg: {
			official: w0 ? { event: w0.event!, expires: w0.expires ?? null, effective: w0.effective ?? null, sent: w0.sent ?? null } : null,
			forecastLevel: norm(p.bmkgForecastLevel),
			windKmh: p.windKmh ?? null,
			weather: p.weather ?? null,
			period: p.bmkgPeriod ?? null,
			marine: p.marine ?? null,
		},
		channel: "wa",
		now: p.now,
		reportUrl: reportUrl(),
		kejadianUrl: kejadianUrl(),
		tolongUrl: tolongUrl(),
	});
	return toWhatsAppText(blocks);
}

/** The hazard named in the AMAN message: "gelombang tinggi" for a card about waves only, else "angin kencang" (as before). */
export function allClearHazard(text: string): string {
	const head = /· ([^*\n]+)\*/.exec(text)?.[1] ?? "";
	return /GELOMBANG/.test(head) && !/ANGIN/.test(head) ? "gelombang tinggi" : "angin kencang";
}

/** Forecast-only BMKG level, same limits as map-status (wind >= 46 SIAGA, >= 30 or bad weather WASPADA). */
const forecastLevel = (wind?: number | null, weather?: string | null, unsafe?: boolean): MsgLevel =>
	wind != null && wind >= 46 ? "SIAGA" : (wind != null && wind >= 30) || unsafe ? "WASPADA" : "NORMAL";

/**
 * Only SIAGA and BAHAYA go to the WhatsApp group (10 Dec 2026). A final WASPADA, from BMKG or from a
 * low-trust fishermen's report (cards 4, 7, 16, 17, H20), is shown in the app only.
 */
export const groupSendable = (level: unknown): boolean => {
	const l = norm(level);
	return l === "SIAGA" || l === "EKSTREM";
};

/** "Mulai" of a group message: the active warning's start when it began earlier than this report. */
export const warningStart = (reportAt?: number | null, warningAt?: number | null): number =>
	reportAt && warningAt ? Math.min(reportAt, warningAt) : reportAt ?? warningAt ?? Date.now();

/**
 * The group message for a beach as the app shows it now (active LIK warning + current BMKG state).
 * alertEvent: the event that triggered it (LIK report); omitted for a BMKG warning.
 * Records the warning so the one-time AMAN message can follow when it ends.
 */
export async function groupMessageFor(
	beachLocation: string,
	alertEvent: Record<string, any> | null = null,
	startedAt?: number,
	opts: { mark?: boolean; onlyIfSendable?: boolean; onlyIfLikSendable?: boolean } = {},
): Promise<string> {
	return (await groupMessageWithLevel(beachLocation, alertEvent, startedAt, opts)).text;
}

/** groupMessageFor, plus the final level the message shows (for the WhatsApp log, 11 Dec 2026). */
export async function groupMessageWithLevel(
	beachLocation: string,
	alertEvent: Record<string, any> | null = null,
	startedAt?: number,
	/** mark: false for the morning message, which reports the status and is not itself a warning.
	 * onlyIfSendable: return "" (and record nothing) when the final level is below SIAGA.
	 * onlyIfLikSendable: also return "" when the fishermen's own level is below SIAGA (11 Dec 2026). */
	opts: { mark?: boolean; onlyIfSendable?: boolean; onlyIfLikSendable?: boolean } = {},
): Promise<{ text: string; level: string }> {
	const { getActiveWarning } = await import("./crowdsource");
	const { beachStatus } = await import("./map-status");
	const { getBmkgData } = await import("./bmkg-fetch");
	const { markWarned } = await import("./all-clear");
	const [aw, st, fc] = await Promise.all([
		getActiveWarning(beachLocation).catch(() => null),
		beachStatus(beachLocation).catch(() => null),
		getBmkgData(beachLocation).catch(() => null),
	]);
	const ev = (alertEvent ?? (aw?.alertEvent as Record<string, any> | undefined) ?? null) as Record<string, any> | null;
	const ml = ev?.ml ?? {};
	const distributed = aw ? ((aw.alertEvent as any)?.decision?.shouldDistribute ?? true) : !!alertEvent;
	const lik = distributed && (aw || alertEvent) ? (ml.lik_risk_level ?? ev?.riskLevel ?? null) : null;
	const final = st?.level ?? ev?.decision?.final_risk_level ?? "NORMAL";
	const level = norm(final);
	if (opts.onlyIfSendable && !groupSendable(final)) return { text: "", level };
	if (opts.onlyIfLikSendable && !groupSendable(lik)) return { text: "", level };
	const text = formatGroupAlert({
		beachLocation,
		codes: lik ? (aw?.codes?.length ? aw.codes : (ml.active_warning ?? ev?.decision?.validatedSigns ?? [])) : [],
		likLevel: lik,
		finalLevel: final,
		strategyCode: ml.warning_strategy?.code ?? ev?.decision?.warning_strategy,
		bmkgForecastLevel: forecastLevel(fc?.windSpeed, fc?.weather, fc ? !fc.isSafe : false),
		windKmh: fc?.windSpeed ?? st?.bmkg?.windSpeed ?? null,
		weather: fc?.weather ?? null,
		bmkgPeriod: fc?.periodStart && fc?.periodEnd ? { start: fc.periodStart, end: fc.periodEnd } : null,
		bmkgWarnings: st?.bmkg?.warnings ?? [],
		marine: st?.bmkg?.marine ?? null,
		reporterCount: aw?.reporters?.length || Number(ev?.reporterCount) || 1,
		// The warning's own start, as the app card and later messages show it: a report that raises an
		// active warning (WASPADA 18.38 -> SIAGA 18.41) does not move "Mulai" (14 Dec 2026, Lampuuk).
		startedAt: warningStart(startedAt, aw?.triggeredAt),
		endsAt: aw?.expiresAt ?? null,
	});
	if (opts.mark !== false) await markWarned(beachLocation, level, Date.now(), allClearHazard(text)).catch(() => undefined);
	return { text, level };
}

/**
 * Builds the group message for a fishermen's warning (report from the app or from !lapor);
 * "" when the final level is WASPADA or AMAN (app only, 10 Dec 2026), and also when the fishermen's
 * own level is WASPADA, even on a card that BMKG keeps at SIAGA (11 Dec 2026): a fishermen's WASPADA
 * is like a BMKG forecast (never sent), a fishermen's SIAGA like a BMKG warning (sent).
 */
export async function groupAlertFor(beachLocation: string, alertEvent: Record<string, any>, startedAt: number): Promise<{ text: string; level: string }> {
	return groupMessageWithLevel(beachLocation, alertEvent, startedAt, { onlyIfSendable: true, onlyIfLikSendable: true });
}

/** The rule above without the lookups: does a fishermen's report go to the group? */
export const likReportSendable = (likLevel: unknown, finalLevel: unknown): boolean =>
	groupSendable(likLevel) && groupSendable(finalLevel);
