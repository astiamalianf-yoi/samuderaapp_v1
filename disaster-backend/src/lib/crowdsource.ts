import { ACTIVE_WARNING_TTL_SECONDS } from "../config";
import { redis } from "./redis";

const QUEUE_PREFIX = "reports:queue";
const WARNING_PREFIX = "warnings:active";

export type ActiveWarning = {
	codes: string[];
	triggeredAt: number;
	alertId: string;
	/** When it ends (ms): its own end, or later while a BMKG warning covering the beach lasts longer. */
	expiresAt?: number;
	/** Its own end: 1 hour after the last trigger (ACTIVE_WARNING_TTL_SECONDS). */
	ownExpiresAt?: number;
	alertEvent?: Record<string, unknown>;
	/** Everyone behind the warning (reporter keys; an anonymous report keeps its own entry). */
	reporters?: string[];
};

const REPEAT_PREFIX = "reports:recent";

/** Default: the same reporter repeating the same sign at the same beach within 5 minutes counts once. */
export const DEFAULT_REPEAT_WINDOW_MS = 5 * 60 * 1000;

/**
 * Stable identity of the person behind a report, shared by every channel.
 * - logged-in app user: "user:<jwt sub>"
 * - anonymous app install: "device:<uuid kept in the phone>"
 * - WhatsApp sender: "wa:<phone digits>"
 * Returns null when the channel gives no identity; such a report is always counted.
 */
export function reporterKeyFor(opts: {
	userId?: string | null;
	deviceId?: string | null;
	waSender?: string | null;
}): string | null {
	if (opts.userId) return `user:${opts.userId}`;
	if (opts.deviceId && /^[0-9a-z-]{8,64}$/i.test(opts.deviceId)) return `device:${opts.deviceId.toLowerCase()}`;
	if (opts.waSender) {
		// "6281234567890@s.whatsapp.net", "+62 812-3456-7890" -> "6281234567890"; group ids are not a person.
		if (/@g\.us$/i.test(opts.waSender)) return null;
		const digits = opts.waSender.split("@")[0]!.replace(/\D/g, "");
		if (digits.length >= 6) return `wa:${digits}`;
	}
	return null;
}

/** Reporter part of a queue member ("<reporterKey>|<uuid>"); old members are a bare uuid. */
function memberReporter(member: string): string {
	const i = member.lastIndexOf("|");
	return i > 0 ? member.slice(0, i) : member;
}

/**
 * Adds one report to the per-(beach, sign) queues and checks the threshold.
 * Reports from the app and from WhatsApp go into the same queues. When the reporter is known,
 * the same reporter sending the same sign for the same beach again within `repeatWindowMs`
 * is not counted again (the code is returned in `duplicateCodes`).
 */
export async function processReport(
	beachLocation: string,
	likCodes: string[],
	windowMs: number,
	threshold: number,
	reporterKey: string | null = null,
	repeatWindowMs: number = DEFAULT_REPEAT_WINDOW_MS,
	gate: { minReporters?: number; warningActive?: boolean } = {},
): Promise<{ triggeredCodes: string[]; codeCounts: Record<string, number>; duplicateCodes: string[]; reporters?: number; minReporters?: number }> {
	const now = Date.now();
	const windowStart = now - windowMs;
	const triggeredCodes: string[] = [];
	const duplicateCodes: string[] = [];
	const codeCounts: Record<string, number> = {};

	for (const code of likCodes) {
		const codeKey = code.toLowerCase();
		const key = `${QUEUE_PREFIX}:${beachLocation}:${codeKey}`;

		let counted = true;
		if (reporterKey && repeatWindowMs > 0) {
			const fresh = await redis.set(`${REPEAT_PREFIX}:${beachLocation}:${codeKey}:${reporterKey}`, String(now), {
				NX: true,
				PX: repeatWindowMs,
			});
			counted = fresh === "OK";
		}

		if (counted) {
			const member = `${reporterKey ?? "anon"}|${crypto.randomUUID()}`;
			await redis.zAdd(key, { score: now, value: member });
		} else {
			duplicateCodes.push(code);
		}
		await redis.zRemRangeByScore(key, 0, windowStart);
		const count = await redis.zCard(key);

		codeCounts[code] = count;

		if (counted && count >= threshold) {
			triggeredCodes.push(code);
		}
	}

	// "Maker and checker" (production, 3 Dec 2026): a new warning needs at least `minReporters`
	// different people at the beach within the window, with any signs. Their signs together start
	// the warning. While a warning is active, a single report still joins it as before.
	const minReporters = Math.max(1, gate.minReporters ?? 1);
	if (minReporters > 1 && !gate.warningActive && triggeredCodes.length > 0) {
		const prefix = `${QUEUE_PREFIX}:${beachLocation}:`;
		const keys = await redis.keys(`${prefix}*`);
		const queued: string[] = [];
		for (const k of keys) {
			await redis.zRemRangeByScore(k, 0, windowStart);
			const n = await redis.zCard(k);
			if (n === 0) continue;
			const code = k.slice(prefix.length);
			queued.push(likCodes.find((c) => c.toLowerCase() === code) ?? code.replace(/^wn-/, "Wn-"));
		}
		const reporters = (await reportersOf(beachLocation, queued)).length;
		if (reporters < minReporters) return { triggeredCodes: [], codeCounts, duplicateCodes, reporters, minReporters };
		return { triggeredCodes: queued, codeCounts, duplicateCodes, reporters, minReporters };
	}

	return { triggeredCodes, codeCounts, duplicateCodes };
}

/**
 * Number of different people behind the queued reports of these signs (for "Dilaporkan oleh N
 * nelayan"). Anonymous reports each count as one person. Call before resetQueues().
 */
export async function countReporters(beachLocation: string, codes: string[]): Promise<number> {
	const people = new Set<string>();
	let anonymous = 0;
	for (const code of codes) {
		const members = await redis.zRange(`${QUEUE_PREFIX}:${beachLocation}:${code.toLowerCase()}`, 0, -1);
		for (const m of members) {
			const who = memberReporter(m);
			if (who === "anon" || who === m) anonymous += 1;
			else people.add(who);
		}
	}
	return people.size + anonymous;
}

/**
 * Who is behind the queued reports of these signs: one entry per person, and one per anonymous
 * report. Kept on the active warning, because the queues are reset when a warning is triggered.
 */
export async function reportersOf(beachLocation: string, codes: string[]): Promise<string[]> {
	const out = new Set<string>();
	for (const code of codes) {
		const members = await redis.zRange(`${QUEUE_PREFIX}:${beachLocation}:${code.toLowerCase()}`, 0, -1);
		for (const m of members) {
			const who = memberReporter(m);
			out.add(who === "anon" || who === m ? m : who);
		}
	}
	return [...out];
}

export async function getReportTimeRange(
	beachLocation: string,
	codes: string[],
): Promise<{ firstReportAt: number; lastReportAt: number }> {
	let minTs = Infinity;
	let maxTs = 0;
	for (const code of codes) {
		const key = `${QUEUE_PREFIX}:${beachLocation}:${code.toLowerCase()}`;
		const earliest = await redis.zRangeWithScores(key, 0, 0);
		const latest = await redis.zRangeWithScores(key, -1, -1);
		if (earliest.length > 0) {
			if (earliest[0].score < minTs) minTs = earliest[0].score;
		}
		if (latest.length > 0) {
			if (latest[0].score > maxTs) maxTs = latest[0].score;
		}
	}
	return {
		firstReportAt: minTs === Infinity ? Date.now() : minTs,
		lastReportAt: maxTs === 0 ? Date.now() : maxTs,
	};
}

export async function resetQueues(beachLocation: string, codes: string[]): Promise<void> {
	for (const code of codes) {
		const key = `${QUEUE_PREFIX}:${beachLocation}:${code.toLowerCase()}`;
		await redis.del(key);
	}
}

export async function getActiveWarning(beachLocation: string): Promise<ActiveWarning | null> {
	const key = `${WARNING_PREFIX}:${beachLocation}`;
	const val = await redis.get(key);
	if (!val) return null;
	try {
		return JSON.parse(val) as ActiveWarning;
	} catch {
		return null;
	}
}

/**
 * The end of an active LIK warning follows BMKG (decided 14 Nov 2026): it is the later of its own
 * end (1 hour after the last trigger, `ownExpiresAt`) and the end of a BMKG warning covering the
 * beach. So it is extended while BMKG warns, and goes back to its own end when BMKG's warning ends
 * or is withdrawn early; if that own end has passed, the warning ends now.
 * Returns the new end (ms), null when it ended, or undefined when there was no active warning.
 */
export async function syncActiveWarningWithBmkg(beachLocation: string, bmkgEndMs: number | null, now = Date.now()): Promise<number | null | undefined> {
	const key = `${WARNING_PREFIX}:${beachLocation}`;
	const current = await getActiveWarning(beachLocation);
	if (!current) return undefined;
	const own = current.ownExpiresAt ?? current.expiresAt;
	if (own === undefined) return current.expiresAt; // older entry without end times: leave its TTL
	const end = Math.max(own, bmkgEndMs ?? 0);
	if (end === current.expiresAt) return end;
	if (end <= now) {
		await redis.del(key);
		return null;
	}
	await redis.set(key, JSON.stringify({ ...current, expiresAt: end }), { EX: Math.ceil((end - now) / 1000) });
	return end;
}

export async function setActiveWarning(
	beachLocation: string,
	codes: string[],
	alertId: string,
	ttlSeconds: number,
	alertEvent?: Record<string, unknown>,
	reporters?: string[],
): Promise<void> {
	const key = `${WARNING_PREFIX}:${beachLocation}`;
	// A warning that is still active keeps its start ("Mulai") when a new sign or a higher level
	// is added; only its end moves (UAT 2.6/8.7, 8 Dec 2026).
	const current = await getActiveWarning(beachLocation).catch(() => null);
	const warning: ActiveWarning = {
		codes,
		triggeredAt: current?.triggeredAt ?? Date.now(),
		alertId,
		expiresAt: Date.now() + ttlSeconds * 1000,
		ownExpiresAt: Date.now() + Math.min(ttlSeconds, ACTIVE_WARNING_TTL_SECONDS) * 1000,
		...(alertEvent ? { alertEvent } : {}),
		...(reporters?.length ? { reporters } : {}),
	};
	await redis.set(key, JSON.stringify(warning), { EX: ttlSeconds });
	void import("./warning-history").then((m) => m.noteWarningChange([beachLocation])).catch(() => undefined);
}
