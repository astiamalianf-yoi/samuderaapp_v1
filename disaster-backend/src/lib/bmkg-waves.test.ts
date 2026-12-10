import { describe, expect, test } from "bun:test";
import { currentSlot, utcTime, waveInfo, warningFor } from "./bmkg-waves";

// Shapes as BMKG served them on 7 Dec 2026 (perairan/P.A.05.json, wave-warning.json), shortened.
const perairan = {
	code: "P.A.05", name: { id: "Perairan Aceh Besar - Meulaboh" }, issued: "2026-12-05 12:00 UTC",
	forecast_day1: [
		{ time: "2026-12-06 00:00 UTC", wave_cat: "Rendah", wave_height: 1.1 },
		{ time: "2026-12-06 23:00 UTC", wave_cat: "Rendah", wave_height: 1.0 },
	],
	"forecast_day2-4": [
		{ time: "2026-12-07 06:00 UTC", wave_cat: "Rendah", wave_height: 1.1, wind_speed: 4, wind_gust: 16, wind_from: "Timur Laut" },
		{ time: "2026-12-07 09:00 UTC", wave_cat: "Sedang", wave_height: 1.4 },
	],
};
const ww = { regions: {
	Aceh: { valid_from: "2026-12-07T07:00", valid_until: "2026-12-10T07:00", time_zone: "WIB", synoptic: { id: "Terpantau gelombang Rossby." },
		warning: { sedang: [{ code: "P.A.04" }], tinggi: [], sangat_tinggi: [], ekstrem: [] } },
} };

describe("BMKG waves for the Prakiraan card (7 Dec 2026)", () => {
	test("BMKG's UTC slot times", () => expect(utcTime("2026-12-07 06:00 UTC")).toBe(Date.UTC(2026, 11, 7, 6)));
	test("the slot in force now is the latest one that has started", () => {
		expect(currentSlot(perairan, Date.UTC(2026, 11, 7, 7, 13))?.wave_height).toBe(1.1);
		expect(currentSlot(perairan, Date.UTC(2026, 11, 7, 9, 30))?.wave_cat).toBe("Sedang");
	});
	test("Lampuuk (P.A.05): 1.1 m Rendah, not on the high-wave warning", () => {
		const w = waveInfo("P.A.05", perairan, ww, Date.UTC(2026, 11, 7, 7, 13));
		expect(w).toMatchObject({ areaName: "Perairan Aceh Besar - Meulaboh", height: 1.1, category: "Rendah", warning: null, windKt: 4, gustKt: 16, windFrom: "Timur Laut" });
		expect(w.slots.map((x) => x.height)).toEqual([1.1, 1.0, 1.1, 1.4]);
		expect(w.warningPeriod).toEqual({ validFrom: Date.UTC(2026, 11, 7, 0), validUntil: Date.UTC(2026, 11, 10, 0), synoptic: "Terpantau gelombang Rossby." });
	});
	test("Ulee Lheue (P.A.04): high-wave warning Sedang until 10 Dec 07.00 WIB", () => {
		expect(warningFor(ww, "P.A.04")).toEqual({ category: "Sedang", validFrom: Date.UTC(2026, 11, 7, 0), validUntil: Date.UTC(2026, 11, 10, 0), synoptic: "Terpantau gelombang Rossby." });
	});
	test("the next period is hidden until it starts (8 Dec 2026)", () => {
		const before = waveInfo("P.A.04", perairan, ww, Date.UTC(2026, 11, 6, 23, 59));
		expect(before.warning).toBeNull();
		expect(before.warningPeriod).toBeNull();
		const at = waveInfo("P.A.04", perairan, ww, Date.UTC(2026, 11, 7, 0));
		expect(at.warning?.category).toBe("Sedang");
		expect(waveInfo("P.A.04", perairan, ww, Date.UTC(2026, 11, 10, 0)).warning).toBeNull();
	});
});
