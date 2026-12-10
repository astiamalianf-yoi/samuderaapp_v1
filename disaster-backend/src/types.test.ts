import { describe, expect, test } from "bun:test";
import { likRiskLevel, type MlResult } from "./types";

const base: MlResult = {
	active_warning: [],
	sign_description: "",
	community_characteristics: "Actionable",
	action_recommendation: "",
};

describe("likRiskLevel", () => {
	test("uses the strategy-based level from the model service", () => {
		expect(likRiskLevel({ ...base, lik_risk_level: "WASPADA" }, true)).toBe("WASPADA");
		expect(likRiskLevel({ ...base, lik_risk_level: "SIAGA" }, false)).toBe("SIAGA");
	});

	test("falls back to the legacy mapping for older responses", () => {
		expect(likRiskLevel(base, true)).toBe("SIAGA");
		expect(likRiskLevel(base, false)).toBe("WASPADA");
		expect(likRiskLevel({ ...base, community_characteristics: "Low Actionable" }, false)).toBe("NORMAL");
	});
});

describe("likRiskLevel without lik_risk_level (2 Dec 2026)", () => {
	test("uses the trust tier, never Actionable/Inaction", () => {
		const low = { community_characteristics: "Actionable", warning_strategy: { trust_tier: "Low" } } as never;
		const high = { community_characteristics: "Actionable", signs: [{ trust_tier: "Low" }, { trust_tier: "High" }] } as never;
		expect(likRiskLevel(low, false)).toBe("WASPADA");
		expect(likRiskLevel(high, true)).toBe("SIAGA");
		expect(likRiskLevel({ lik_risk_level: "WASPADA" } as never, true)).toBe("WASPADA");
	});
});
