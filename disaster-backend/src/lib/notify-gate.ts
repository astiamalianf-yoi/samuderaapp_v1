import type { ActiveWarning } from "./crowdsource";

const RANK: Record<string, number> = { NORMAL: 0, AMAN: 0, WASPADA: 1, SIAGA: 2, EKSTREM: 3, BAHAYA: 3 };
const rank = (v: unknown) => RANK[String(v ?? "").toUpperCase()] ?? 0;

export type NotifyDecision = { notify: boolean; reason: "first" | "new_sign" | "level_up" | "no_change"; newCodes: string[] };

/**
 * While a fishermen's warning is active at a beach, new reports only notify again (WhatsApp group,
 * push, buzzer) when the level rises. A new sign at the same level, or the same sign again, updates
 * the warning quietly (app card, signs, number of fishermen, end time). Decision of 3 Dec 2026;
 * before (14 Nov), a new sign at the same level also notified.
 */
export function notifyDecision(existing: ActiveWarning | null, triggeredCodes: string[], newLevel: string): NotifyDecision {
	if (!existing) return { notify: true, reason: "first", newCodes: [...triggeredCodes] };
	const known = new Set(existing.codes ?? []);
	const newCodes = triggeredCodes.filter((c) => !known.has(c));
	const ev = (existing.alertEvent ?? {}) as Record<string, any>;
	const prevDistributed = ev.decision?.shouldDistribute ?? true;
	const prevLevel = prevDistributed ? (ev.decision?.final_risk_level ?? ev.riskLevel) : "NORMAL";
	if (rank(newLevel) > rank(prevLevel)) return { notify: true, reason: "level_up", newCodes };
	return { notify: false, reason: newCodes.length ? "new_sign" : "no_change", newCodes };
}

/** The signature of what a notification announces: the beach, its signs and its level. */
export function notifySignature(beach: string, codes: string[], level: string): string {
	return `${beach}:${[...new Set(codes)].sort().join(",")}:${String(level).toUpperCase()}`;
}

type SetNx = { set(key: string, value: string, opts: { NX: true; PX: number }): Promise<unknown> };

/**
 * Reports that arrive at the same moment all see "no active warning yet", so each would announce
 * the same first warning. Only the first report to claim the signature notifies; the others are
 * merged quietly (found by the 5,000-report load test, 16 Nov 2026).
 */
export async function claimNotify(store: SetNx, beach: string, codes: string[], level: string, windowMs = 120_000): Promise<boolean> {
	const res = await store.set(`warning:notified:${notifySignature(beach, codes, level)}`, String(Date.now()), { NX: true, PX: windowMs });
	return res === "OK";
}
