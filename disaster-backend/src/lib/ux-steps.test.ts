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
const U = (await import("./ux-steps.ts?real-ux-steps")) as typeof import("./ux-steps");

describe("step log of the field tasks (17 Dec 2026)", () => {
	const now = Date.parse("2026-12-18T16:30:00+07:00");
	test("keeps valid steps, masks numbers, cuts long text, drops bad step names", () => {
		const s = U.cleanSteps([
			{ step: "tap", screen: "/profil/ubah", detail: "Daftar  sekarang", at: now },
			{ step: "error", screen: "/profil/ubah", detail: "Nomor 081234567890 belum benar", at: now + 1000 },
			{ step: "Bad Step!", at: now },
			{ step: "tap", detail: "x".repeat(300), at: now },
			{ step: "screen", screen: "/lapor" }, // no time: server time
		], now);
		expect(s.map((r) => r.step)).toEqual(["tap", "error", "tap", "screen"]);
		expect(s[0]!.detail).toBe("Daftar sekarang");
		expect(s[1]!.detail).toBe("Nomor # belum benar");
		expect(s[2]!.detail.length).toBe(120);
		expect(s[3]!.atMs).toBe(now);
	});
	test("a phone clock far off is replaced by the server time; at most 50 steps a call", () => {
		expect(U.cleanSteps([{ step: "tap", at: now - 5 * 24 * 3600_000 }], now)[0]!.atMs).toBe(now);
		expect(U.cleanSteps(Array.from({ length: 80 }, () => ({ step: "tap", at: now })), now).length).toBe(50);
		expect(U.cleanSteps("nope", now)).toEqual([]);
	});
	test("rows keep the phone id, the fisherman once registered, and the session", () => {
		const steps = U.cleanSteps([{ step: "screen", screen: "/mulai", at: now }, { step: "register_ok", at: now + 90_000 }], now);
		expect(U.saveSteps("dev-12345678", null, "sess-abc123", steps.slice(0, 1))).toBe(1);
		expect(U.saveSteps("dev-12345678", "f1", "sess-abc123", steps.slice(1))).toBe(1);
		const rows = sqlite.query("select device_id, fisherman_id, session, step, at_ms from ux_steps order by id").all() as Record<string, unknown>[];
		expect(rows).toEqual([
			{ device_id: "dev-12345678", fisherman_id: null, session: "sess-abc123", step: "screen", at_ms: now },
			{ device_id: "dev-12345678", fisherman_id: "f1", session: "sess-abc123", step: "register_ok", at_ms: now + 90_000 },
		]);
	});
});
