import { describe, expect, test } from "bun:test";
import {
	buildNowcastAlertEvent,
	capAppliesToBeach,
	formatNowcastWhatsApp,
	nowcastNews,
	shortNowcastDescription,
	parseCap,
	parseRssItems,
	capFromRss,
	eventKey,
} from "./bmkg-nowcast";

const RSS = `<?xml version="1.0"?><rss><channel>
<item><title>Peringatan Dini Cuaca Aceh</title><link>https://www.bmkg.go.id/alerts/nowcast/id/CBT20261106001_alert.xml</link><pubDate>Fri, 06 Nov 2026 09:40:00 +0000</pubDate></item>
<item><title>Peringatan Dini Cuaca Jawa Timur</title><link>https://www.bmkg.go.id/alerts/nowcast/id/x.xml</link></item>
</channel></rss>`;

const capXml = (description: string, polygon = "") => `<?xml version="1.0"?>
<alert xmlns="urn:oasis:names:tc:emergency:cap:1.2">
<identifier>CBT20261106001</identifier>
<info><language>id</language><event>Hujan Lebat dan Petir</event>
<effective>2026-11-06T16:45:00+07:00</effective><expires>2026-11-06T20:06:00+07:00</expires>
<headline>Peringatan Dini Cuaca Aceh</headline>
<description>${description}</description>
<area><areaDesc>Aceh</areaDesc>${polygon ? `<polygon>${polygon}</polygon>` : ""}</area></info></alert>`;

const WEST_ACEH = "Hujan lebat disertai petir akan terjadi di sebagian wilayah Aceh, khususnya di ARONGAN LAMBALEK, BUBON, DANAU PARIS, DARUL HIKMAH, DARUL MAKMUR, GEUMPANG, GUNUNG MERIAH";

describe("BMKG nowcast parsing", () => {
	test("reads RSS items", () => {
		const items = parseRssItems(RSS);
		expect(items).toHaveLength(2);
		expect(items[0]!.title).toBe("Peringatan Dini Cuaca Aceh");
	});

	test("reads the CAP info", () => {
		const cap = parseCap(capXml(WEST_ACEH))!;
		expect(cap.id).toBe("CBT20261106001");
		expect(cap.event).toBe("Hujan Lebat dan Petir");
		expect(cap.expires).toBe(Date.parse("2026-11-06T20:06:00+07:00"));
	});
});

describe("capAppliesToBeach", () => {
	test("a warning for West Aceh districts does not cover Lampuuk", () => {
		expect(capAppliesToBeach("pantai_lampuuk", parseCap(capXml(WEST_ACEH))!)).toBe(false);
	});
	test("naming the kecamatan or kabupaten covers the beach", () => {
		expect(capAppliesToBeach("pantai_lampuuk", parseCap(capXml(`${WEST_ACEH}, LHOKNGA`))!)).toBe(true);
		expect(capAppliesToBeach("pantai_ulee_lheue", parseCap(capXml("Kota Banda Aceh"))!)).toBe(true);
		expect(capAppliesToBeach("pantai_ulee_lheue", parseCap(capXml("Kab. Aceh Besar"))!)).toBe(false);
	});
	test("a polygon around the beach covers it", () => {
		const cap = parseCap(capXml("tanpa nama wilayah", "-8.1,110.2 -8.1,110.4 -7.9,110.4 -7.9,110.2 -8.1,110.2"))!;
		expect(capAppliesToBeach("pantai_depok", cap)).toBe(true);
		expect(capAppliesToBeach("pantai_lampuuk", cap)).toBe(false);
	});
});

describe("broadcast content", () => {
	const w = parseCap(capXml(`${WEST_ACEH}, LHOKNGA`))!;
	test("alert event is SIAGA and marked as BMKG", () => {
		const ev = buildNowcastAlertEvent(w, "pantai_lampuuk", 0);
		expect(ev.source).toBe("BMKG");
		expect(ev.riskLevel).toBe("siaga");
		expect(ev.decision.final_risk_level).toBe("SIAGA");
		expect(ev.ml.action_recommendation).toContain("Tunda melaut");
		expect(buildNowcastAlertEvent(w, "pantai_lhoknga", 0).alertId).not.toBe(ev.alertId);
	});
	test("with an active fishermen's warning at SIAGA, the BMKG event is BAHAYA (EKSTREM)", () => {
		const ev = buildNowcastAlertEvent(w, "pantai_lampuuk", 0, "SIAGA");
		expect(ev.riskLevel).toBe("ekstrem");
		expect(ev.decision.final_risk_level).toBe("EKSTREM");
		expect(ev.ml.action_recommendation).toContain("Jangan melaut");
		expect(buildNowcastAlertEvent(w, "pantai_lampuuk", 0, "WASPADA").riskLevel).toBe("siaga");
	});
	test("the BMKG-only WhatsApp message uses the agreed wording (row 3)", () => {
		const one = formatNowcastWhatsApp(w, ["pantai_lampuuk"]).replace(/\*/g, "");
		expect(one).toContain("STATUS LAUT HARI INI\nLokasi: Pantai Lampuuk\n🟠 !! SIAGA");
		expect(one).toContain("Sumber: peringatan dini BMKG (resmi)");
		expect(one).toContain("20.06 WIB");
		expect(one).toContain("tunda melaut");
	});
});

describe("BMKG re-issues are not broadcast again", () => {
	const now = Date.UTC(2026, 10, 12, 17, 38); // 00.38 WIB
	const h = 3600_000;
	const last = { event: "Hujan Lebat dan Petir", expires: now + 3 * h, level: "SIAGA" };

	test("the first warning for a beach is news", () => {
		expect(nowcastNews({ event: "Hujan Lebat dan Petir", expires: now + 3 * h }, "SIAGA", null, now)).toBe("new");
	});
	test("a re-issue with the same event and end time is not sent again", () => {
		expect(nowcastNews({ event: "Hujan Lebat dan Petir", expires: now + 3 * h }, "SIAGA", last, now + h)).toBeNull();
	});
	test("a later end time is sent as an extension", () => {
		expect(nowcastNews({ event: "Hujan Lebat dan Petir", expires: now + 5 * h }, "SIAGA", last, now + h)).toBe("extended");
	});
	test("BAHAYA (fishermen also report) is sent", () => {
		expect(nowcastNews({ event: "Hujan Lebat dan Petir", expires: now + 3 * h }, "EKSTREM", last, now + h)).toBe("escalated");
	});
	test("another event, or after the earlier warning ended, is new", () => {
		expect(nowcastNews({ event: "Angin Kencang", expires: now + 3 * h }, "SIAGA", last, now + h)).toBe("new");
		expect(nowcastNews({ event: "Hujan Lebat dan Petir", expires: now + 6 * h }, "SIAGA", last, now + 4 * h)).toBe("new");
	});
	test("a warning ending within 15 minutes is not sent", () => {
		expect(nowcastNews({ event: "Hujan Lebat dan Petir", expires: now + 7 * 60_000 }, "SIAGA", null, now)).toBeNull();
	});
});

describe("BMKG text in WhatsApp", () => {
	const long = "Hujan lebat disertai petir akan terjadi pada 13 November 2026, 00:20 WIB di sebagian wilayah Aceh, khususnya di BABUL MAKMUR, BABUL RAHMAH, BABUSSALAM, BADAR, BAKONGAN, LHOKNGA, MEURAXA";
	test("drops the kecamatan list and names the beach's own area", () => {
		const text = shortNowcastDescription(long, ["pantai_lhoknga"]);
		expect(text).toBe("Hujan lebat disertai petir akan terjadi pada 13 November 2026, 00:20 WIB di sebagian wilayah Aceh, termasuk Aceh Besar.");
		expect(text).not.toContain("BABUL");
	});
	test("the end time is in the message", () => {
		const w = { id: "x", event: "Hujan Lebat dan Petir", headline: "", description: long, effective: null, expires: Date.UTC(2026, 10, 12, 21, 0) };
		expect(formatNowcastWhatsApp(w, ["pantai_lampuuk"], [], true)).toContain("Berlaku sampai 04.00 WIB");
	});
});

describe("noteGroupLevel (Lampuuk, 1 Dec 2026)", () => {
	const { noteGroupLevel, nowcastNews } = require("./bmkg-nowcast");
	function store(init: Record<string, string>) {
		const m = new Map(Object.entries(init));
		return { m, get: async (k: string) => m.get(k) ?? null, set: async (k: string, v: string) => (m.set(k, v), "OK") };
	}
	test("a report that already sent BAHAYA stops a BMKG re-issue from sending it again", async () => {
		const now = Date.now();
		const w = { event: "Hujan Lebat dan Petir", expires: now + 3 * 3600_000 };
		const s = store({ "bmkg:nowcast:last:pantai_lampuuk": JSON.stringify({ ...w, level: "SIAGA" }) });
		expect(nowcastNews(w, "EKSTREM", JSON.parse(s.m.get("bmkg:nowcast:last:pantai_lampuuk")!), now)).toBe("escalated");
		await noteGroupLevel("pantai_lampuuk", "EKSTREM", s as never);
		const last = JSON.parse(s.m.get("bmkg:nowcast:last:pantai_lampuuk")!);
		expect(last.level).toBe("EKSTREM");
		expect(nowcastNews(w, "EKSTREM", last, now)).toBeNull();
	});
	test("does nothing without an active BMKG warning", async () => {
		const s = store({});
		await noteGroupLevel("pantai_lampuuk", "EKSTREM", s as never);
		expect(s.m.size).toBe(0);
	});
});

describe("warning from BMKG's list while its file is not online (3 Dec 2026)", () => {
	const item = {
		title: "Hujan Lebat disertai Petir di Aceh", link: "https://www.bmkg.go.id/alerts/nowcast/id/CAH20261203003_alert.xml",
		guid: "2.49.0.1.360.0.2026.12.03.10.11.003", pubDate: "Thu, 03 Dec 2026 16:42:00 +0700",
		description: "Hujan lebat disertai petir akan terjadi pada 03 December 2026, 16:52 WIB di sebagian wilayah Aceh, khususnya di DANAU PARIS, INDRAPURI, KOTA JANTHO, LEUPUNG, LHOKNGA, MONTASIK, PEUNARON. Kondisi ini berpotensi menimbulkan dampak berupa jarak pandang berkurang. Kondisi diperkirakan dapat berlangsung hingga 03 December 2026, 21:13 WIB.",
	};
	test("the list item carries the description, id and time", () => {
		const rss = `<rss><channel><item><title>${item.title}</title><link>${item.link}</link><description>${item.description}</description><guid isPermaLink="false">${item.guid}</guid><pubDate>${item.pubDate}</pubDate></item></channel></rss>`;
		expect(parseRssItems(rss)[0]).toEqual(item);
	});
	test("start, end and the kecamatan come from the text", () => {
		const cap = capFromRss(item)!;
		expect(cap.id).toBe("2.49.0.1.360.0.2026.12.03.10.11.003");
		expect(cap.event).toBe("Hujan Lebat dan Petir");
		expect(cap.effective).toBe(Date.parse("2026-12-03T16:52:00+07:00"));
		expect(cap.expires).toBe(Date.parse("2026-12-03T21:13:00+07:00"));
		expect(capAppliesToBeach("pantai_lhoknga", cap)).toBe(true);
		expect(capAppliesToBeach("pantai_lampuuk", cap)).toBe(true);
		expect(capAppliesToBeach("pantai_ulee_lheue", cap)).toBe(false);
	});
	test("no end in the text: 3 hours after the start; no text: nothing", () => {
		const cap = capFromRss({ ...item, description: "Hujan lebat akan terjadi pada 03 Desember 2026, 16.52 WIB di LHOKNGA." })!;
		expect(cap.expires! - cap.effective!).toBe(3 * 3600_000);
		expect(capFromRss({ ...item, description: "" })).toBeNull();
	});
});

describe("the same warning from the list and later from its file is not sent twice (3 Dec 2026)", () => {
	const now = Date.parse("2026-12-03T19:52:00+07:00");
	const end = Date.parse("2026-12-03T21:13:00+07:00");
	const last = { event: "Hujan Lebat disertai Petir", expires: end, level: "SIAGA" } as never;
	test("CAP file of the same warning: no news", () => {
		expect(nowcastNews({ event: "Hujan Lebat dan Petir", expires: end }, "SIAGA", last, now)).toBeNull();
	});
	test("other wording of the same event: no news; later end: extended; BAHAYA: escalated", () => {
		expect(nowcastNews({ event: "Hujan lebat, petir", expires: end + 5 * 60_000 }, "SIAGA", last, now)).toBeNull();
		expect(nowcastNews({ event: "Hujan Lebat dan Petir disertai Angin Kencang", expires: end }, "SIAGA", last, now)).toBeNull();
		expect(nowcastNews({ event: "Hujan Lebat dan Petir", expires: end + 60 * 60_000 }, "SIAGA", last, now)).toBe("extended");
		expect(nowcastNews({ event: "Hujan Lebat dan Petir", expires: end }, "EKSTREM", last, now)).toBe("escalated");
	});
	test("another event with another end is still new", () => {
		expect(nowcastNews({ event: "Angin Kencang", expires: end + 3 * 3600_000 }, "SIAGA", last, now)).toBe("new");
		expect(eventKey("Hujan Lebat disertai Petir")).toBe(eventKey("Hujan Lebat dan Petir"));
	});
});
