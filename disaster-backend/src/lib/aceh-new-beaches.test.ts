import { describe, expect, test } from "bun:test";
import { parseLaporCommand } from "./whatsapp-commands";
import { capAppliesToBeach } from "./bmkg-nowcast";
import { BEACH_SEA_AREA } from "./bmkg-waves";
import { TRUST_INDEX_BEACHES } from "./trust-index";
import { ALLOWED_BEACH_LOCATIONS } from "../types";
import { majorityClasses, majorityMinFor } from "./community-class";

const cap = (description: string, headline = "") => ({ polygons: [], areaDescs: [], description, headline });
const NEW = ["pantai_kuala_gigieng", "pantai_lamnga", "pantai_peukan_bada", "pantai_lampulo", "pantai_leupung"];

describe("Aceh beaches added 17 Dec 2026", () => {
	test("are allowed, have a BMKG sea area and count in the Aceh Trust Index", () => {
		for (const b of NEW) {
			expect(ALLOWED_BEACH_LOCATIONS).toContain(b as never);
			expect(BEACH_SEA_AREA[b]).toMatch(/^P\.A\.0[345]$/);
			expect(TRUST_INDEX_BEACHES).toContain(b as never);
		}
	});

	test("WhatsApp: !lapor names the beach", () => {
		expect(parseLaporCommand("!lapor ada kilat di kuala gigieng")).toMatchObject({ ok: true, beachLocation: "pantai_kuala_gigieng" });
		expect(parseLaporCommand("!lapor ombak besar di lamnga")).toMatchObject({ beachLocation: "pantai_lamnga" });
		expect(parseLaporCommand("!lapor ada kilat di peukan bada")).toMatchObject({ beachLocation: "pantai_peukan_bada" });
		expect(parseLaporCommand("!lapor ada kilat di lampulo")).toMatchObject({ beachLocation: "pantai_lampulo" });
		expect(parseLaporCommand("!lapor ombak besar di leupung")).toMatchObject({ beachLocation: "pantai_leupung" });
	});

	test("BMKG: the 14 Dec warning text covers Kuala Gigieng (Baitussalam), not Lampulo", () => {
		const w = cap("Hujan lebat disertai petir akan terjadi pada 14 December 2026, 18:06 WIB di sebagian wilayah Aceh, khususnya di BAITURRAHMAN, BAITUSSALAM, BANDA RAYA, BLANG BINTANG.");
		expect(capAppliesToBeach("pantai_kuala_gigieng", w)).toBe(true);
		expect(capAppliesToBeach("pantai_lampulo", w)).toBe(false);
		expect(capAppliesToBeach("pantai_lamnga", cap("... di sebagian wilayah Aceh, khususnya di MESJID RAYA, DARUSSALAM."))).toBe(true);
		expect(capAppliesToBeach("pantai_peukan_bada", cap("... di sebagian wilayah Aceh, khususnya di PEUKAN BADA, LHOKNGA."))).toBe(true);
		expect(capAppliesToBeach("pantai_lampulo", cap("... di sebagian wilayah Aceh, khususnya di KUTA ALAM, SYIAH KUALA."))).toBe(true);
		expect(capAppliesToBeach("pantai_leupung", cap("... di sebagian wilayah Aceh, khususnya di LEUPUNG, LHOONG."))).toBe(true);
		expect(capAppliesToBeach("pantai_leupung", cap("... di sebagian wilayah Aceh, khususnya di LHOKNGA, PEUKAN BADA."))).toBe(false);
	});

	test("the group class follows the registered fishermen from the first one (no survey profile)", () => {
		for (const b of NEW) expect(majorityMinFor(b)).toBe(1);
		expect(majorityMinFor("pantai_lampuuk")).toBe(10);
		expect(majorityClasses([{ "Wn-3": 0.4 }], majorityMinFor("pantai_lamnga"))?.classes).toEqual({ "Wn-3": 0 });
		expect(majorityClasses([{ "Wn-3": 0.4 }], majorityMinFor("pantai_lampuuk"))).toBeNull();
	});
});
