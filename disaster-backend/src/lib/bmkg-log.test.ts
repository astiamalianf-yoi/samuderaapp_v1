import { describe, expect, mock, test } from "bun:test";
import { Database } from "bun:sqlite";
import { drizzle } from "drizzle-orm/bun-sqlite";
import { migrate } from "drizzle-orm/bun-sqlite/migrator";
import path from "path";
import * as schema from "../db/schema";

const sqlite = new Database(":memory:");
const db = drizzle(sqlite, { schema });
migrate(db, { migrationsFolder: path.join(import.meta.dir, "..", "db", "migrations") });
mock.module("../db", () => ({ initDb: () => db, getDb: () => db, schema }));
// @ts-expect-error -- the query string only makes Bun load the real file
const L = (await import("./bmkg-log.ts?real-bmkg-log")) as typeof import("./bmkg-log");
const rows = () => sqlite.query("select kind, cap_id, effective_at, areas, beaches, url from bmkg_warning_log order by id").all() as Record<string, string | null>[];

describe("BMKG check log (3 Dec 2026)", () => {
	test("a warning is logged once, with BMKG's time, its areas and the field beaches it counts for", () => {
		sqlite.run("delete from bmkg_warning_log"); L.resetBmkgLogState();
		const w = { id: "cap-1", event: "Hujan Lebat dan Petir", effective: Date.parse("2026-12-03T05:32:00Z"), expires: Date.parse("2026-12-03T08:53:00Z"),
			areaDescs: ["Kec. Lhoknga, Kab. Aceh Besar"], beaches: ["pantai_lhoknga", "pantai_lampuuk"], url: "https://x/cap-1.xml" };
		L.logBmkgFirstSeen(w); L.logBmkgFirstSeen(w);
		L.resetBmkgLogState(); L.logBmkgFirstSeen(w); // after a restart the unique index keeps it single
		expect(rows()).toEqual([{ kind: "first_seen", cap_id: "cap-1", effective_at: "2026-12-03T05:32:00.000Z",
			areas: "Kec. Lhoknga, Kab. Aceh Besar", beaches: '["pantai_lhoknga","pantai_lampuuk"]', url: "https://x/cap-1.xml" }]);
	});
	test("a warning that names no field beach is still kept (to see that BMKG added a beach later)", () => {
		sqlite.run("delete from bmkg_warning_log"); L.resetBmkgLogState();
		L.logBmkgFirstSeen({ id: "cap-2", areaDescs: ["Kec. Indrapuri"], beaches: [] });
		expect(rows()[0]!.beaches).toBe("[]");
	});
	test("feed failures: one row when it stops and one when it works again, not one per check", () => {
		sqlite.run("delete from bmkg_warning_log"); L.resetBmkgLogState();
		L.logBmkgFeed(true, "u"); L.logBmkgFeed(false, "u"); L.logBmkgFeed(false, "u"); L.logBmkgFeed(false, "u"); L.logBmkgFeed(true, "u"); L.logBmkgFeed(true, "u");
		L.logBmkgCapFailed("https://x/a.xml"); L.logBmkgCapFailed("https://x/a.xml");
		expect(rows().map((r) => r.kind)).toEqual(["feed_failed", "feed_ok", "cap_failed"]);
	});
	test("a warning taken from BMKG's list is logged as first_seen_list, and again as first_seen when its file is read", () => {
		sqlite.run("delete from bmkg_warning_log"); L.resetBmkgLogState();
		L.logBmkgFirstSeen({ id: "g-3", beaches: ["pantai_lhoknga"], source: "list" });
		L.logBmkgFirstSeen({ id: "g-3", beaches: ["pantai_lhoknga"], source: "list" });
		L.logBmkgFirstSeen({ id: "g-3", beaches: ["pantai_lhoknga"], source: "cap" });
		expect(rows().map((r) => r.kind)).toEqual(["first_seen_list", "first_seen"]);
	});
	test("BMKG's list build time is kept with the first sighting (7 Dec 2026)", () => {
		sqlite.run("delete from bmkg_warning_log"); L.resetBmkgLogState();
		L.logBmkgFirstSeen({ id: "cap-9", beaches: ["pantai_lhoknga"], source: "list", listBuiltAt: Date.parse("2026-12-07T06:19:00Z") });
		const r = sqlite.query("select list_built_at from bmkg_warning_log").get() as { list_built_at: string };
		expect(r.list_built_at).toBe("2026-12-07T06:19:00.000Z");
	});
});
