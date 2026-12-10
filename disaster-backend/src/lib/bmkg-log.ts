import { sql } from "drizzle-orm";
import { initDb as getDb } from "../db";
import { bmkgWarningLog } from "../db/schema";

const iso = (t: number | null | undefined) => (typeof t === "number" && Number.isFinite(t) ? new Date(t).toISOString() : null);
const seen = new Set<string>();

/** First time a BMKG warning is read: once per warning id (also after a restart, via the unique index). */
export function logBmkgFirstSeen(w: {
	id: string; event?: string; sent?: string | null; effective?: number | null; expires?: number | null;
	areaDescs?: string[]; beaches: string[]; url?: string | null; source?: "cap" | "list"; listBuiltAt?: number | null;
}): void {
	const key = `${w.source ?? "cap"}:${w.id}`;
	if (seen.has(key)) return;
	seen.add(key);
	try {
		getDb().insert(bmkgWarningLog).values({
			kind: w.source === "list" ? "first_seen_list" : "first_seen", capId: w.id, event: w.event ?? null, sentAt: w.sent || null,
			effectiveAt: iso(w.effective), expiresAt: iso(w.expires),
			areas: (w.areaDescs ?? []).join("; ").slice(0, 2000), beaches: JSON.stringify(w.beaches), url: w.url ?? null, listBuiltAt: iso(w.listBuiltAt),
		}).onConflictDoNothing().run();
		console.log(`[bmkg-log] first seen ${w.id} (${w.event ?? ""}) effective ${iso(w.effective)} -> ${w.beaches.join(",") || "no field beach"}${w.listBuiltAt ? `, BMKG list built ${iso(w.listBuiltAt)}` : ""}${w.source === "list" ? " (from BMKG's list; file not online yet)" : ""}`);
	} catch (err) {
		console.warn("[bmkg-log] not logged:", err);
	}
}

let feedDown = false;
/** BMKG's feed could (not) be read: a row only when this changes, so a long outage is one row, not hundreds. */
export function logBmkgFeed(ok: boolean, url: string): void {
	if (ok === !feedDown) return;
	feedDown = !ok;
	try {
		getDb().insert(bmkgWarningLog).values({ kind: ok ? "feed_ok" : "feed_failed", url }).run();
		console[ok ? "log" : "warn"](`[bmkg-log] BMKG feed ${ok ? "readable again" : "could not be read"}: ${url}`);
	} catch (err) {
		console.warn("[bmkg-log] not logged:", err);
	}
}

const capFailed = new Set<string>();
/** A warning file listed by BMKG could not be read (once per file). */
export function logBmkgCapFailed(url: string): void {
	if (capFailed.has(url)) return;
	capFailed.add(url);
	try {
		getDb().insert(bmkgWarningLog).values({ kind: "cap_failed", url }).run();
		console.warn(`[bmkg-log] BMKG warning could not be read: ${url}`);
	} catch (err) {
		console.warn("[bmkg-log] not logged:", err);
	}
}

/** For tests. */
export function resetBmkgLogState(): void {
	seen.clear(); capFailed.clear(); feedDown = false;
	void sql;
}
