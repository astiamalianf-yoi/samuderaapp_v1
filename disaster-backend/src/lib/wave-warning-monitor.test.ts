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
