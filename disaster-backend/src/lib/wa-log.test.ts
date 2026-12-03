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
const queued: Record<string, string>[] = [];
mock.module("./redis", () => ({ redis: { xAdd: async (_s: string, _id: string, f: Record<string, string>) => { queued.push(f); return "1"; } } }));
// @ts-expect-error -- the query string only makes Bun load the real file
const W = (await import("./wa-log.ts?real-wa-log")) as typeof import("./wa-log");
// @ts-expect-error -- the query string only makes Bun load the real file
const O = (await import("./openclaw.ts?real-openclaw-walog")) as typeof import("./openclaw");
const rows = () => sqlite.query("select direction, kind, channel, beach, level, who from wa_messages order by id").all() as Record<string, string | null>[];
const clear = () => { sqlite.run("delete from wa_messages"); queued.length = 0; };

describe("WhatsApp log (field study, 3 Dec 2026)", () => {
	test("group or private chat from the chat id", () => {
		expect(W.waChannel("120363000@g.us")).toBe("WA_GROUP");
		expect(W.waChannel("+6281200000000")).toBe("WA_PRIVATE");
		expect(W.waChannel(undefined)).toBe("WA_PRIVATE");
	});
	test("ordinary group messages are counted only when WA_CHAT_LOG is on", () => {
		expect(W.chatLogOn(false)).toBe(false);
		expect(W.chatLogOn(true)).toBe(true);
	});
	test("a warning to two groups of a beach is two rows, with beach and level, and no text", async () => {
		clear();
		await O.sendOpenClawToGroups(["g1@g.us", "g2@g.us"], "PERINGATAN ...", { kind: "warning", beach: "lampuuk", level: "SIAGA" });
		expect(rows()).toEqual([
			{ direction: "out", kind: "warning", channel: "WA_GROUP", beach: "lampuuk", level: "SIAGA", who: null },
			{ direction: "out", kind: "warning", channel: "WA_GROUP", beach: "lampuuk", level: "SIAGA", who: null },
		]);
		expect(queued.length).toBe(1);
		expect(JSON.stringify(sqlite.query("select * from wa_messages").all())).not.toContain("PERINGATAN");
	});
	test("no group configured: nothing sent, nothing logged", async () => {
		clear();
		await O.sendOpenClawToGroups([], "x", { kind: "bmkg" });
		expect(rows()).toEqual([]);
	});
	test("a reply in a private chat is logged without the number", async () => {
		clear();
		await O.sendOpenClawReply("+6281200000000", "Terima kasih");
		expect(rows()).toEqual([{ direction: "out", kind: "reply", channel: "WA_PRIVATE", beach: null, level: null, who: null }]);
	});
	test("a received command and a counted chat message keep the coded sender", () => {
		clear();
		W.logWaMessage({ direction: "in", kind: "command", channel: "WA_GROUP", beach: "lhoknga", who: "anon-wa:abc" });
		W.logWaMessage({ direction: "in", kind: "chat", channel: "WA_GROUP", beach: "lhoknga", who: "f1" });
		expect(rows().map((r) => [r.kind, r.who])).toEqual([["command", "anon-wa:abc"], ["chat", "f1"]]);
	});
});
