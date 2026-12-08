import { describe, expect, test } from "bun:test";
import { buildWaveAlertEvent, waveNews } from "./wave-warning-monitor";

const W = { category: "Tinggi", validFrom: Date.UTC(2026, 11, 7, 0), validUntil: Date.UTC(2026, 11, 10, 0), synoptic: null };
const AREA = "Perairan Aceh Besar - Meulaboh";

describe("BMKG high-wave warning sending", () => {
	test("sent once per warning period; again only for a higher category", () => {
		expect(waveNews(W, null)).toBe(true);
		expect(waveNews(W, { validFrom: W.validFrom, category: "Tinggi" })).toBe(false);
		expect(waveNews({ ...W, category: "Sangat Tinggi" }, { validFrom: W.validFrom, category: "Tinggi" })).toBe(true);
		expect(waveNews(W, { validFrom: W.validFrom - 86_400_000, category: "Tinggi" })).toBe(true);
	});
	test("alert event: SIAGA, BAHAYA with the fishermen at SIAGA", () => {
		const e = buildWaveAlertEvent("pantai_lampuuk", W, AREA, W.validFrom);
		expect(e.decision.final_risk_level).toBe("SIAGA");
		expect(e.ml.action_recommendation).toContain("2,5–4 m di Perairan Aceh Besar - Meulaboh sampai 10 Des 07.00 WIB");
		expect(buildWaveAlertEvent("pantai_lampuuk", W, AREA, W.validFrom, "SIAGA").decision.final_risk_level).toBe("EKSTREM");
	});
});

import { withSim, type WaveInfo } from "./bmkg-waves";
describe("UAT test switch for BMKG Maritim", () => {
	const base: WaveInfo = { area: "P.A.05", areaName: "Perairan Aceh Besar - Meulaboh", height: 0.9, category: "Rendah", slotTime: 1000, windKt: 6, gustKt: 11, windFrom: "Barat",
		issued: 0, station: "Stasiun", warning: null, warningPeriod: null, slots: [{ time: 1000, height: 0.9, category: "Rendah", windKt: 6, gustKt: 11, windFrom: "Barat" }] };
	test("simulated waves, sea wind and a high-wave warning replace BMKG's for the current slot", () => {
		const w = withSim(base, { waveHeight: 2.8, windKt: 20, gustKt: 28, warning: "Tinggi", startedAt: 500, expiresAt: 9000 });
		expect(w.height).toBe(2.8);
		expect(w.category).toBe("Tinggi");
		expect(w.windKt).toBe(20);
		expect(w.warning).toEqual({ category: "Tinggi", validFrom: 500, validUntil: 9000, synoptic: "SIMULASI UAT" });
		expect(w.slots[0]).toMatchObject({ height: 2.8, windKt: 20, gustKt: 28 });
	});
	test("values not simulated stay BMKG's", () => {
		const w = withSim(base, { warning: "Sedang", startedAt: 500, expiresAt: 9000 });
		expect(w.height).toBe(0.9);
		expect(w.warning?.category).toBe("Sedang");
	});
});
