import { describe, expect, it, vi } from "vitest"
vi.mock("react-leaflet", () => ({ MapContainer: () => null, Marker: () => null, Popup: () => null, TileLayer: () => null }))
import { popupLines, waveLines } from "../MapPage"
import type { BeachStatus } from "../../services/reportService"

const base = (o: Partial<BeachStatus> = {}): BeachStatus => ({
  beach: "pantai_lhoknga", level: "NORMAL", lik: null,
  bmkg: { level: "NORMAL", forecastLevel: "NORMAL", warnings: [], weather: "Cerah", windSpeed: 1.4, windDirection: "SW", temperature: 25 },
  ...o,
})
const H = 3600_000, T = Date.parse("2026-11-24T01:00:00Z")

describe("Peta popup follows the Beranda card", () => {
  it("bad-weather forecast: a forecast, not a BMKG warning", () => {
    const r = popupLines(base({ level: "WASPADA", bmkg: { ...base().bmkg, level: "WASPADA", forecastLevel: "WASPADA", weather: "Hujan Ringan", periodStart: T, periodEnd: T + 6 * H } }), "Pantai Lhoknga")
    expect(r.head).toEqual(["🟡 ! WASPADA · CUACA KURANG BAIK", "Sumber: prakiraan BMKG (belum ada laporan dari nelayan)", "Prakiraan 08.00–14.00 WIB"])
    expect(r.forecast).toBe("Prakiraan BMKG: Hujan Ringan · angin ±1 km/jam dari SW · 25°C")
    expect(JSON.stringify(r)).not.toContain("Peringatan dari BMKG")
  })
  it("AMAN", () => {
    const r = popupLines(base(), "Pantai Lhoknga")
    expect(r.head).toEqual(["🟢 ✓ AMAN", "Tidak ada peringatan dari nelayan maupun BMKG saat ini."])
  })
  it("official BMKG warning + trusted sign = BAHAYA, with the card's source and time", () => {
    const r = popupLines(base({ level: "EKSTREM",
      lik: { level: "SIAGA", codes: ["Wn-3"], triggeredAt: T, endsAt: T + 7 * H, reporters: 2, strategy: "STANDARD" },
      bmkg: { ...base().bmkg, level: "SIAGA", warnings: [{ event: "Hujan lebat disertai petir dan angin kencang", expires: T + 7 * H, effective: T }] } }), "Pantai Lhoknga")
    expect(r.head[0]).toBe("🔴 ✕ BAHAYA · ANGIN KENCANG")
    expect(r.head[1]).toBe("Sumber: peringatan dini BMKG (resmi) + tanda angin kencang dari 2 nelayan Lhoknga (tanda alam terpercaya)")
    expect(r.head[2]).toBe("Mulai 08.00 · berlaku sampai 15.00 WIB")
  })
})

describe("map popup: waves (7 Dec 2026)", () => {
  it("Ulee Lheue: height with sea area, and BMKG's high-wave warning", () => {
    const r = waveLines({ area: "P.A.04", areaName: "Perairan Sabang Banda Aceh", height: 0.8, category: "Rendah", slotTime: null, issued: null,
      warning: { category: "Sedang", validFrom: Date.UTC(2026, 11, 7, 0), validUntil: Date.UTC(2026, 11, 10, 0), synoptic: null }, warningPeriod: null })
    expect(r.now).toBe("Gelombang ±0.8 m (Rendah) · Perairan Sabang Banda Aceh")
    expect(r.warning).toBe("Peringatan gelombang Sedang s.d. 10 Des 07.00 WIB")
  })
  it("no wave data: no lines", () => expect(waveLines(null)).toEqual({ now: null, warning: null }))
})

describe("map popup: wind at sea (7 Dec 2026)", () => {
  it("uses BMKG Maritim's sea wind in the forecast line when there is one", () => {
    const st = { ...base(), waves: { area: "P.A.05", areaName: "Perairan Aceh Besar - Meulaboh", height: 1.1, category: "Rendah", slotTime: null, issued: null,
      windKt: 4, gustKt: 16, windFrom: "Timur Laut", warning: null, warningPeriod: null } }
    expect(popupLines(st, "Pantai Lhoknga").forecast).toContain("angin laut ±7.4 km/jam dari Timur Laut (hembusan 16 knot)")
  })
})
