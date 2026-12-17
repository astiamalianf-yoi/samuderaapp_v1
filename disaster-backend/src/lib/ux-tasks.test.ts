import { describe, expect, test } from "bun:test";
import { taskRows, taskSummary, type Step } from "./ux-tasks";

const T0 = Date.parse("2026-12-18T09:50:00Z"); // 16.50 WIB
const at = (min: number, sec = 0) => T0 + (min * 60 + sec) * 1000;
const st = (min: number, step: string, extra: Partial<Step> = {}, sec = 0): Step =>
	({ deviceId: "d1", fishermanId: null, step, screen: "", detail: "", atMs: at(min, sec), ...extra });

describe("taps per field task", () => {
	const steps: Step[] = [
		st(0, "screen", { screen: "/profil" }), st(0, "tap", {}, 10), st(1, "tap"), st(2, "register_invalid", { detail: "phone" }),
		st(3, "tap"), st(4, "register_ok", { fishermanId: "f1" }),
		st(6, "tap", { fishermanId: "f1" }), st(7, "notif_permission", { fishermanId: "f1", detail: "granted" }), // phone setup
		st(15, "screen", { fishermanId: "f1", screen: "/lapor" }), st(15, "tap", { fishermanId: "f1" }, 20), st(16, "back", { fishermanId: "f1" }),
		st(17, "tap", { fishermanId: "f1" }), st(18, "report_ok", { fishermanId: "f1" }),
		st(19, "tap", { fishermanId: "f1" }), st(20, "followup_ok", { fishermanId: "f1", detail: "response:amankan" }),
		st(21, "tap", { fishermanId: "f1" }), st(22, "followup_ok", { fishermanId: "f1", detail: "hazard:ya" }),
		st(26, "tap", { fishermanId: "f1", detail: "Lapor lewat WhatsApp → link" }),
		st(30, "tap", { fishermanId: "f1" }), st(31, "why_open", { fishermanId: "f1" }),
		{ deviceId: "d2", fishermanId: null, step: "tap", screen: "", detail: "", atMs: at(1) }, // someone else
	];
	const wa = [{ fishermanId: "f1", ref: "lapor", atMs: at(27) }, { fishermanId: "f1", ref: "lapor", atMs: at(40) }];
	const rows = taskRows(steps, wa);
	const r = (t: string) => rows.find((x) => x.task === t)!;

	test("registration counts the taps before he was registered, on the same phone", () => {
		expect(r("FT1")).toMatchObject({ fishermanId: "f1", finished: true, taps: 3, errors: 1, seconds: 240 });
	});
	test("FT2 starts at the Lapor page, so phone setup is not counted", () => {
		expect(r("FT2")).toMatchObject({ finished: true, taps: 2, backs: 1, seconds: 180 });
	});
	test("FT-S needs both questions; WhatsApp tasks end at the first command; FT4 at Mengapa", () => {
		expect(r("FT-S")).toMatchObject({ finished: true, taps: 2, seconds: 240 });
		expect(r("FT3")).toMatchObject({ finished: true, taps: 1, seconds: 300 });
		expect(r("FT4")).toMatchObject({ finished: true, taps: 1 });
		expect(r("FT6").finished).toBe(false);
	});
	test("summary per task", () => {
		const s = taskSummary(rows);
		expect(s.find((x) => x.task === "FT1")).toMatchObject({ fishermen: 1, finished: 1, taps_median: 3 });
		expect(s.find((x) => x.task === "FT7")).toMatchObject({ finished: 0, taps_median: null });
		expect(rows.every((x) => x.fishermanId === "f1")).toBe(true); // the unregistered phone has no rows
	});
});
