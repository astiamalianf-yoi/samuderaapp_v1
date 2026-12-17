import { initDb as getDb } from "../db";
import { uxSteps } from "../db/schema";

/** Step log of the app (17 Dec 2026): see the table comment in schema.ts. Off with UX_STEP_LOG=false. */
export const UX_STEP_LOG = String(process.env.UX_STEP_LOG ?? "true").toLowerCase() !== "false";
export const UX_STEP = /^[a-z][a-z0-9_]{1,31}$/;
export const UX_SESSION = /^[a-z0-9-]{6,40}$/i;
export const UX_MAX_BATCH = 50;
/** Rows per phone and WIB day: far above a busy day of real use, low enough that a fault cannot flood the log. */
export const UX_MAX_PER_DEVICE_DAY = 5000;

export interface UxStepIn { step?: unknown; screen?: unknown; detail?: unknown; at?: unknown }

/** Keeps the valid steps of a batch, cut to size; digits of 4 or more are masked, so no number is ever kept. */
export function cleanSteps(raw: unknown, now = Date.now()): { step: string; screen: string; detail: string; atMs: number }[] {
	if (!Array.isArray(raw)) return [];
	const out: { step: string; screen: string; detail: string; atMs: number }[] = [];
	for (const r of raw.slice(0, UX_MAX_BATCH) as UxStepIn[]) {
		if (!r || typeof r.step !== "string" || !UX_STEP.test(r.step)) continue;
		const mask = (v: unknown, n: number) => (typeof v === "string" ? v : "").replace(/\s+/g, " ").trim().replace(/\d{4,}/g, "#").slice(0, n);
		const at = typeof r.at === "number" && Number.isFinite(r.at) && Math.abs(r.at - now) < 2 * 24 * 3600_000 ? Math.round(r.at) : now;
		out.push({ step: r.step, screen: mask(r.screen, 60), detail: mask(r.detail, 120), atMs: at });
	}
	return out;
}

export function saveSteps(deviceId: string, fishermanId: string | null, session: string, steps: ReturnType<typeof cleanSteps>): number {
	if (!steps.length) return 0;
	getDb().insert(uxSteps).values(steps.map((s) => ({ ...s, deviceId, fishermanId, session }))).run();
	return steps.length;
}
