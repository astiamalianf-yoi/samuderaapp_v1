import { describe, expect, test } from "bun:test";
import { buildWarningMessage, marineLevel, seaWindLevel, toWhatsAppText, waveForecastLevel, waveWarningActive, waveWarningLevel, type WarningMessageInput } from "./warning-message";

// Warning Strategy Matrix Update, BMKG input table and "Final-card wording when hazards meet" (H1–H19), agreed 8 Dec 2026.
const T = (h: number, m = 0) => Date.UTC(2026, 11, 8, h - 7, m);
const AREA = "Perairan Aceh Besar - Meulaboh";
const period = { start: T(15), end: T(18) };
const UNTIL = Date.UTC(2026, 11, 10, 0); // 10 Des 07.00 WIB
const lik = (level: "WASPADA" | "SIAGA") => ({ level, signs: "Awan hitam di laut", reporters: 3, highTrust: level === "SIAGA", inaction: false, startedAt: T(8), endsAt: T(9) });
const ww = (category: string) => ({ category, validUntil: UNTIL });

function card(final: WarningMessageInput["final"], bmkg: Partial<WarningMessageInput["bmkg"]>, l: ReturnType<typeof lik> | null = null) {
	return toWhatsAppText(buildWarningMessage({
		beach: "Pantai Lampuuk", final, lik: l, channel: "wa", reportUrl: "wa.me/62xxx?text=%21lapor",
		bmkg: { forecastLevel: "NORMAL", windKmh: 10, ...bmkg },
	}));
}

describe("BMKG Maritim levels", () => {
	test("sea wind: 16–24 knot or gusts 25–33 WASPADA, >= 25 knot or gusts >= 34 SIAGA", () => {
		expect(seaWindLevel(15, 24)).toBe(0);
		expect(seaWindLevel(16, 0)).toBe(1);
		expect(seaWindLevel(10, 25)).toBe(1);
		expect(seaWindLevel(25, 0)).toBe(2);
		expect(seaWindLevel(10, 34)).toBe(2);
	});
	test("waves: Sedang 1.25–2.5 m WASPADA, >= 2.5 m SIAGA; warning Sedang WASPADA, Tinggi+ SIAGA", () => {
		expect(waveForecastLevel(1.2)).toBe(0);
		expect(waveForecastLevel(1.25)).toBe(1);
		expect(waveForecastLevel(2.5)).toBe(2);
		expect(waveWarningLevel("Sedang")).toBe(1);
		expect(waveWarningLevel("Tinggi")).toBe(2);
		expect(waveWarningLevel("Ekstrem")).toBe(2);
	});
	test("only a high-wave warning at SIAGA counts as an official warning (BAHAYA with the fishermen at SIAGA)", () => {
		expect(marineLevel({ areaName: AREA, waveHeight: 2.8 })).toEqual({ level: 2, officialWarning: false });
		expect(marineLevel({ areaName: AREA, warning: ww("Sedang") })).toEqual({ level: 1, officialWarning: false });
		expect(marineLevel({ areaName: AREA, warning: ww("Tinggi") })).toEqual({ level: 2, officialWarning: true });
	});
	test("a high-wave warning is in force only between its start and end", () => {
		expect(waveWarningActive({ validFrom: T(7), validUntil: UNTIL }, T(8))).toBe(true);
		expect(waveWarningActive({ validFrom: T(7), validUntil: UNTIL }, UNTIL + 1)).toBe(false);
		expect(waveWarningActive({ validFrom: T(9), validUntil: UNTIL }, T(8))).toBe(false);
	});
});

describe("final card when hazards meet", () => {
	test("AMAN: angin and gelombang from the forecast", () => {
		expect(card("NORMAL", { windKmh: 12, marine: { areaName: AREA, waveHeight: 0.9 } })).toContain("Prakiraan BMKG: angin ±12 km/jam, gelombang ±0,9 m.");
	});
	test("H3 sea wind WASPADA", () => {
		const m = card("WASPADA", { period, marine: { areaName: AREA, windKt: 20, gustKt: 28 } });
		expect(m).toContain("🟡 *WASPADA · ANGIN CUKUP KENCANG DI LAUT (±37 km/jam, hembusan 28 knot)*");
		expect(m).toContain("Sumber: prakiraan BMKG Maritim\n");
		expect(m).toContain("BMKG Maritim memperkirakan angin ±37 km/jam (hembusan 28 knot) di Perairan Aceh Besar - Meulaboh pada 15.00–18.00 WIB.");
	});
	test("H5 high-wave warning Tinggi: SIAGA, sent, valid until the warning ends", () => {
		const m = card("SIAGA", { marine: { areaName: AREA, warning: ww("Tinggi") } });
		expect(m).toContain("🟠 *SIAGA · GELOMBANG TINGGI (2,5–4 m)*");
		expect(m).toContain("Sumber: peringatan gelombang tinggi BMKG\n🕒 Berlaku sampai 10 Des 07.00 WIB");
		expect(m).toContain("BMKG memperingatkan gelombang 2,5–4 m di Perairan Aceh Besar - Meulaboh sampai 10 Des 07.00 WIB.");
		expect(m).toContain("tunda melaut sampai 10 Des 07.00 WIB");
		expect(m).toContain("Pesan AMAN dikirim bila peringatan berakhir.");
	});
	test("H5 high-wave warning Sedang: WASPADA, not sent (no AMAN line)", () => {
		const m = card("WASPADA", { marine: { areaName: AREA, warning: ww("Sedang") } });
		expect(m).toContain("🟡 *WASPADA · GELOMBANG SEDANG (1,25–2,5 m)*");
		expect(m).not.toContain("Pesan AMAN");
	});
	test("H6 wave forecast", () => {
		expect(card("WASPADA", { period, marine: { areaName: AREA, waveHeight: 1.4 } })).toContain("*WASPADA · GELOMBANG SEDANG (±1,4 m)*");
		expect(card("SIAGA", { period, marine: { areaName: AREA, waveHeight: 2.8 } })).toContain("*SIAGA · GELOMBANG TINGGI (±2,8 m)*");
	});
	test("H9 angin + gelombang at the same level", () => {
		const m = card("SIAGA", { forecastLevel: "SIAGA", windKmh: 50, period, marine: { areaName: AREA, warning: ww("Tinggi") } });
		expect(m).toContain("*SIAGA · ANGIN KENCANG DAN GELOMBANG TINGGI*");
		expect(m).toContain("Sumber: prakiraan BMKG + peringatan gelombang tinggi BMKG");
		expect(m).toContain("BMKG memperkirakan angin ±50 km/jam di Lampuuk pada 15.00–18.00 WIB dan memperingatkan gelombang 2,5–4 m");
	});
	test("H12 gelombang + hujan & petir", () => {
		const m = card("SIAGA", { official: { event: "Hujan Lebat dan Petir", expires: T(16), sent: T(12, 35) }, marine: { areaName: AREA, warning: ww("Tinggi") } });
		expect(m).toContain("*SIAGA · GELOMBANG TINGGI, HUJAN LEBAT DAN PETIR*");
		expect(m).toContain("Sumber: peringatan gelombang tinggi BMKG + peringatan dini BMKG (resmi)");
	});
	test("H14 different levels: only the higher in the heading, the other in Juga", () => {
		const m = card("SIAGA", { forecastLevel: "SIAGA", windKmh: 50, period, marine: { areaName: AREA, warning: ww("Sedang") } });
		expect(m).toContain("*SIAGA · ANGIN KENCANG (±50 km/jam)*");
		expect(m).toContain("Sumber: prakiraan BMKG + peringatan gelombang tinggi BMKG");
		expect(m).toContain("Juga: gelombang sedang (1,25–2,5 m).");
	});
	test("H17 fishermen SIAGA + high-wave warning SIAGA -> BAHAYA", () => {
		const m = card("EKSTREM", { marine: { areaName: AREA, warning: ww("Tinggi") } }, lik("SIAGA"));
		expect(m).toContain("🔴 *BAHAYA · ANGIN KENCANG DAN GELOMBANG TINGGI*");
		expect(m).toContain("Sumber: peringatan gelombang tinggi BMKG + tanda angin kencang dari 3 nelayan Lampuuk (tanda alam terpercaya)");
		expect(m).toContain("Dalam bahaya di laut? Ketik !tolong, lalu kirim lokasi Anda: wa.me/62xxx?text=%21tolong");
	});
	test("H18 fishermen SIAGA + waves WASPADA: the sign leads", () => {
		const m = card("SIAGA", { marine: { areaName: AREA, warning: ww("Sedang") } }, lik("SIAGA"));
		expect(m).toContain("*SIAGA · TANDA ANGIN KENCANG*");
		expect(m).toContain("Sumber: tanda angin kencang dari 3 nelayan Lampuuk (tanda alam terpercaya) + peringatan gelombang tinggi BMKG");
		expect(m).toContain("Juga: gelombang sedang (1,25–2,5 m).");
	});
	test("H20 fishermen WASPADA + wave warning Sedang: impact names the waves (8 Dec 2026)", () => {
		const m = card("WASPADA", { marine: { areaName: AREA, warning: ww("Sedang") } }, lik("WASPADA"));
		expect(m).toContain("*WASPADA · ANGIN KENCANG DAN GELOMBANG SEDANG*");
		expect(m).toContain("Sumber: peringatan gelombang tinggi BMKG + tanda angin kencang dari 3 nelayan Lampuuk");
		expect(m).toContain("*Dampak untuk perahu:* angin kencang diperkirakan datang dan kapal nelayan serta kapal tongkang perlu waspada terhadap gelombang sedang.");
	});
	test("H19 fishermen WASPADA + high-wave warning SIAGA: BMKG hazard leads", () => {
		const m = card("SIAGA", { marine: { areaName: AREA, warning: ww("Tinggi") } }, lik("WASPADA"));
		expect(m).toContain("*SIAGA · GELOMBANG TINGGI (2,5–4 m)*");
		expect(m).toContain("Sumber: peringatan gelombang tinggi BMKG + tanda angin kencang dari 3 nelayan Lampuuk");
		expect(m).toContain("Juga: nelayan melihat awan hitam di laut (tanda angin kencang).");
		expect(m).toContain("ℹ️ Level SIAGA karena peringatan gelombang tinggi BMKG.");
		expect(m).not.toContain("Laporan Anda membantu");
	});
	test("card 20: forecast SIAGA without fishermen lasts to the end of the forecast window", () => {
		expect(card("SIAGA", { forecastLevel: "SIAGA", windKmh: 50, period })).toContain("tunda melaut sampai 18.00 WIB");
	});
});

describe("end time with a BMKG warning and a WASPADA forecast (14 Dec 2026, Ulee Lheue 19.55)", () => {
	const official = { event: "Hujan Lebat dan Petir", expires: T(22, 45), sent: T(19, 45) };
	const late = { start: T(20), end: Date.UTC(2026, 11, 8, 19) }; // forecast 20.00–02.00 WIB
	test("light-rain forecast does not stretch 'tunda melaut' past the warning", () => {
		const m = card("SIAGA", { official, forecastLevel: "WASPADA", weather: "Hujan Ringan", windKmh: 13, period: late });
		expect(m).toContain("berlaku sampai 22.45 WIB");
		expect(m).toContain("tunda melaut sampai 22.45 WIB");
		expect(m).not.toContain("02.00 WIB.");
	});
	test("a forecast alone still lasts to the end of its window (card 20)", () => {
		const m = card("WASPADA", { forecastLevel: "WASPADA", weather: "Hujan Ringan", windKmh: 13, period: late });
		expect(m).not.toContain("22.45");
	});
});
