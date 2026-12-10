import { describe, expect, it } from "vitest"
import { render, screen } from "@testing-library/react"
import { MemoryRouter } from "react-router-dom"
import { Cloud, CloudLightning, CloudRain, CloudSun, Sun } from "lucide-react"
import { weatherIcon, weatherTone, windTone } from "../weatherTone"
import { kmhToKnots } from "../warning"
import { BmkgMarineCard } from "../../components/BmkgMarineCard"
import { WAVE_ADVICE, WaveWarningCard, waveAt, waveChipClass } from "../../components/WaveWarningCard"
import type { BmkgData, WaveInfo } from "../../services/reportService"

const base: BmkgData = {
  beach: "pantai_lampuuk", weather: "Berawan", windSpeed: 3, humidity: 89,
  windDirection: "E", temperature: 26, isSafe: true, fetchedAt: 0,
}

describe("weather icon", () => {
  it("matches BMKG descriptions", () => {
    expect(weatherIcon("Berawan")).toBe(Cloud)
    expect(weatherIcon("Cerah Berawan")).toBe(CloudSun)
    expect(weatherIcon("Cerah")).toBe(Sun)
    expect(weatherIcon("Hujan Sedang")).toBe(CloudRain)
    expect(weatherIcon("Hujan Petir")).toBe(CloudLightning)
  })
})

describe("box colours follow the BMKG situation table", () => {
  it("wind: < 30 km/h normal, 30–45 orange (WASPADA), ≥ 46 red (SIAGA)", () => {
    expect(windTone(29.9)).toBe("normal")
    expect(windTone(30)).toBe("waspada")
    expect(windTone(45)).toBe("waspada")
    expect(windTone(46)).toBe("siaga")
    expect(kmhToKnots(30)).toBe(16)
    expect(kmhToKnots(46)).toBe(25)
  })
  it("weather: rain or thunder is orange, cloudy is normal", () => {
    expect(weatherTone(base)).toBe("normal")
    expect(weatherTone({ ...base, weather: "Hujan Ringan", isSafe: false })).toBe("waspada")
    expect(weatherTone({ ...base, weather: "Hujan Petir", isSafe: false })).toBe("waspada")
  })
})

function renderCard(data: BmkgData) {
  return render(<MemoryRouter><BmkgMarineCard data={data} /></MemoryRouter>)
}

describe("BmkgMarineCard", () => {
  it("calm cloudy day: no orange box, Per jam link in the card", () => {
    const { container } = renderCard(base)
    expect(screen.getByText("Cuaca normal")).toBeTruthy()
    expect(screen.getByRole("link", { name: /Per jam/ }).getAttribute("href")).toBe("/forecast")
    expect(container.querySelectorAll('[data-tone="waspada"], [data-tone="siaga"]').length).toBe(0)
    expect(screen.getByText(/Arah: Timur/)).toBeTruthy()
  })
  it("strong wind: only the wind box turns orange, with knots", () => {
    const { container } = renderCard({ ...base, windSpeed: 35 })
    const orange = container.querySelectorAll('[data-tone="waspada"]')
    expect(orange.length).toBe(1)
    expect(orange[0].textContent).toContain("Angin")
    expect(orange[0].textContent).toContain("19 knot")
    expect(screen.getByText("Perlu waspada")).toBeTruthy()
  })
})

describe("BmkgMarineCard agrees with the official BMKG warning card", () => {
  const warning = {
    location: "Hujan Lebat disertai Petir di Aceh", date: "06 November 2026", start: "16.45 WIB", end: "20.06 WIB",
    condition: "Hujan Lebat dan Petir", forecast: "… LHOKNGA …", recommendation: "…",
  }
  const now = Date.now()

  it("active warning for this beach: red badge and red Cuaca box, even if the forecast says Berawan", () => {
    const { container } = render(<MemoryRouter><BmkgMarineCard data={base}
      alerts={[{ ...warning, appliesToBeach: true, expiresAt: now + 3_600_000 }]} /></MemoryRouter>)
    expect(screen.getByText(/Peringatan BMKG aktif/)).toBeTruthy()
    expect(screen.queryByText("Cuaca normal")).toBeNull()
    const red = container.querySelectorAll('[data-tone="siaga"]')
    expect(red.length).toBe(1)
    expect(red[0].textContent).toContain("Hujan Lebat dan Petir")
    expect(red[0].textContent).not.toContain("Prakiraan")  // the routine forecast is hidden under an official warning (14 Nov)
    expect(red[0].textContent).not.toContain("Berawan")
  })

  it("warning for another area or already expired: forecast stays normal", () => {
    render(<MemoryRouter><BmkgMarineCard data={base} alerts={[
      { ...warning, appliesToBeach: false, expiresAt: now + 3_600_000 },
      { ...warning, appliesToBeach: true, expiresAt: now - 60_000 },
    ]} /></MemoryRouter>)
    expect(screen.getByText("Cuaca normal")).toBeTruthy()
  })
})

describe("Gelombang box in the BMKG forecast card (BMKG maritime API, 7 Dec 2026)", () => {
  const lampuuk: WaveInfo = { area: "P.A.05", areaName: "Perairan Aceh Besar - Meulaboh", height: 1.1, category: "Rendah", slotTime: null, issued: null, warning: null,
    warningPeriod: { validFrom: Date.UTC(2026, 11, 7, 0), validUntil: Date.UTC(2026, 11, 10, 0), synoptic: null } }
  const uleeLheue: WaveInfo = { area: "P.A.04", areaName: "Perairan Sabang Banda Aceh", height: 0.9, category: "Rendah", slotTime: null, issued: null,
    warning: { category: "Sedang", validFrom: Date.UTC(2026, 11, 7, 0), validUntil: Date.UTC(2026, 11, 10, 0), synoptic: "Terpantau gelombang Rossby." }, warningPeriod: null }
  const show = (waves: WaveInfo) => render(<MemoryRouter><BmkgMarineCard data={base} waves={waves} /></MemoryRouter>)

  it("Lampuuk: 1.1 m Rendah with its sea area, card stays normal", () => {
    const { container } = show(lampuuk)
    expect(screen.getByText("1.1 m · Rendah")).toBeTruthy()
    expect(screen.getByText("Perairan Aceh Besar - Meulaboh")).toBeTruthy()
    expect(screen.getByText("Cuaca normal")).toBeTruthy()
    expect(container.querySelectorAll('[data-tone="waspada"], [data-tone="siaga"]').length).toBe(0)
  })
  it("Ulee Lheue: BMKG's wave warning takes over the Gelombang box, as the weather warning does for Cuaca", () => {
    const { container } = show(uleeLheue)
    const box = container.querySelector('[data-tone="waspada"]')!
    expect(box.textContent).toContain("Sedang · 1,25–2,5 m")
    expect(box.textContent).toContain("Peringatan berlaku s.d. 10 Des 07.00 WIB")
    expect(container.textContent).not.toContain("0.9 m · Rendah")
    expect(screen.getByText("Peringatan BMKG aktif")).toBeTruthy()
  })
  it("Tinggi (2.5 m or more) is red", () => {
    const { container } = show({ ...lampuuk, height: 2.8, category: "Tinggi" })
    expect(container.querySelector('[data-tone="siaga"]')!.textContent).toContain("Berbahaya untuk perahu nelayan")
  })
})

describe("Peringatan gelombang tinggi BMKG card (7 Dec 2026)", () => {
  const ulee: WaveInfo = { area: "P.A.04", areaName: "Perairan Sabang Banda Aceh", height: 0.8, category: "Rendah", slotTime: null, issued: null,
    warning: { category: "Sedang", validFrom: Date.UTC(2026, 11, 7, 0), validUntil: Date.UTC(2026, 11, 10, 0), synoptic: "Terpantau gelombang Rossby." },
    warningPeriod: { validFrom: Date.UTC(2026, 11, 7, 0), validUntil: Date.UTC(2026, 11, 10, 0), synoptic: "Terpantau gelombang Rossby." } }
  it("Ulee Lheue: warning Sedang with BMKG's period, range, synoptic text, advice and detail link", () => {
    const { container } = render(<MemoryRouter><WaveWarningCard waves={ulee} beach="pantai_ulee_lheue" /></MemoryRouter>)
    expect(screen.getByText("Peringatan Gelombang Sedang di Perairan Sabang Banda Aceh")).toBeTruthy()
    expect(container.textContent).toContain("7 Des 07.00 WIB")
    expect(container.textContent).toContain("10 Des 07.00 WIB")
    expect(container.textContent).toContain("1,25–2,5 m (Sedang)")
    expect(container.textContent).toContain("Terpantau gelombang Rossby.")
    expect(container.textContent).toContain(WAVE_ADVICE.Sedang)
    expect(screen.getByRole("link", { name: /Lihat Detail/ }).getAttribute("href")).toBe("/gelombang/pantai_ulee_lheue")
  })
  it("Lampuuk: not on BMKG's list, one line that says so with the period", () => {
    const { container } = render(<MemoryRouter><WaveWarningCard waves={{ ...ulee, area: "P.A.05", areaName: "Perairan Aceh Besar - Meulaboh", warning: null }} beach="pantai_lampuuk" /></MemoryRouter>)
    expect(container.textContent).toContain("Tidak ada peringatan gelombang tinggi dari BMKG untuk Perairan Aceh Besar - Meulaboh saat ini.")
    expect(container.textContent).toContain("sampai 10 Des 07.00 WIB")
  })
})

describe("Per jam: wave height per forecast slot (7 Dec 2026)", () => {
  const slots = [
    { time: Date.UTC(2026, 11, 7, 6), height: 0.8, category: "Rendah" },
    { time: Date.UTC(2026, 11, 7, 9), height: 1.4, category: "Sedang" },
  ]
  it("takes the BMKG slot in force at that hour", () => {
    expect(waveAt(slots, Date.UTC(2026, 11, 7, 7))?.height).toBe(0.8) // 14.00 WIB
  })
  it("nothing before the first slot or after the last (end of BMKG's forecast)", () => {
    expect(waveAt(slots, Date.UTC(2026, 11, 7, 5))).toBeNull()
    expect(waveAt(slots, Date.UTC(2026, 11, 7, 9))?.height).toBe(1.4) // the last slot itself
    expect(waveAt(slots, Date.UTC(2026, 11, 7, 10))).toBeNull() // one hour later
  })
  it("chip colours: Rendah blue, Sedang orange, Tinggi red", () => {
    expect(waveChipClass("Rendah", 0.8)).toContain("sky")
    expect(waveChipClass("Sedang", 1.4)).toContain("orange")
    expect(waveChipClass("Tinggi", 2.7)).toContain("red")
  })
})

describe("Gelombang detail page inside SAMUDRA (7 Dec 2026)", () => {
  it("shows BMKG's warning for Ulee Lheue without leaving the app", async () => {
    const { WaveDetailPage } = await import("../../pages/WaveDetailPage")
    const { Routes, Route } = await import("react-router-dom")
    const svc = (await import("../../services/reportService")).reportService
    const now = Date.now()
    svc.getWaves = async () => ({ area: "P.A.04", areaName: "Perairan Sabang Banda Aceh", height: 0.8, category: "Rendah", slotTime: null,
      issued: Date.UTC(2026, 11, 5, 12), station: "STASIUN METEOROLOGI KELAS I SULTAN ISKANDAR MUDA BANDA ACEH",
      warning: { category: "Sedang", validFrom: Date.UTC(2026, 11, 7, 0), validUntil: Date.UTC(2026, 11, 10, 0), synoptic: "Terpantau gelombang Rossby." },
      warningPeriod: null, slots: [{ time: now - 600_000, height: 0.8, category: "Rendah" }, { time: now + 3 * 3600_000, height: 1.3, category: "Sedang" }] })
    render(<MemoryRouter initialEntries={["/gelombang/pantai_ulee_lheue"]}><Routes><Route path="/gelombang/:beach" element={<WaveDetailPage />} /></Routes></MemoryRouter>)
    expect(await screen.findByText("Peringatan Gelombang Tinggi")).toBeTruthy()
    expect(screen.getByText(/Gelombang Sedang · 1,25–2,5 m/)).toBeTruthy()
    expect(screen.getByText("10 Des 07.00 WIB")).toBeTruthy()
    expect(screen.getByText("Terpantau gelombang Rossby.")).toBeTruthy()
    expect(screen.getByText(WAVE_ADVICE.Sedang)).toBeTruthy()
    expect(screen.getByText(/SULTAN ISKANDAR MUDA/)).toBeTruthy()
    expect(document.querySelector('a[href^="https://www.bmkg.go.id"]')).toBeNull()
  })
})

describe("Sea wind from BMKG Maritim, display only (7 Dec 2026, option A)", () => {
  const sea: WaveInfo = { area: "P.A.05", areaName: "Perairan Aceh Besar - Meulaboh", height: 1.1, category: "Rendah", slotTime: null, issued: null,
    windKt: 4, gustKt: 16, windFrom: "Timur Laut", warning: null, warningPeriod: null }
  it("Angin box shows wind at sea with gusts", () => {
    render(<MemoryRouter><BmkgMarineCard data={base} waves={sea} /></MemoryRouter>)
    expect(screen.getByText("Angin di laut")).toBeTruthy()
    expect(screen.getByText("7.4 km/jam")).toBeTruthy()
    expect(screen.getByText("4 knot · hembusan 16 knot · dari Timur Laut")).toBeTruthy()
  })
  it("without sea wind the village forecast stays", () => {
    render(<MemoryRouter><BmkgMarineCard data={base} waves={{ ...sea, windKt: null }} /></MemoryRouter>)
    expect(screen.getByText("Angin")).toBeTruthy()
    expect(screen.getByText("3 km/jam")).toBeTruthy()
  })
  it("strong sea wind colours the box, as the village wind did (30 km/h = 16.2 knot)", () => {
    const { container } = render(<MemoryRouter><BmkgMarineCard data={base} waves={{ ...sea, windKt: 17 }} /></MemoryRouter>)
    expect(container.querySelector('[data-tone="waspada"]')!.textContent).toContain("Angin di laut")
  })
})

describe("Prakiraan card tallies with Per jam (7 Dec 2026)", () => {
  it("sea wind and waves for the same slot as the village forecast, with its time", () => {
    const t16 = Date.UTC(2026, 11, 7, 9) // 16.00 WIB, BMKG's first village slot = first Per jam row
    const waves: WaveInfo = { area: "P.A.05", areaName: "Perairan Aceh Besar - Meulaboh", height: 0.9, category: "Rendah", slotTime: null, issued: null,
      windKt: 3, gustKt: 14, windFrom: "Timur Laut", warning: null, warningPeriod: null, // slot in force now (13.00)
      slots: [
        { time: Date.UTC(2026, 11, 7, 6), height: 0.9, category: "Rendah", windKt: 3, gustKt: 14, windFrom: "Timur Laut" },
        { time: t16, height: 0.9, category: "Rendah", windKt: 3, gustKt: 11, windFrom: "Timur Laut" },
      ] }
    render(<MemoryRouter><BmkgMarineCard data={{ ...base, slotTime: t16 }} waves={waves} /></MemoryRouter>)
    expect(screen.getByText("Prakiraan untuk 7 Des 16.00 WIB")).toBeTruthy()
    expect(screen.getByText("3 knot · hembusan 11 knot · dari Timur Laut")).toBeTruthy() // same as the 16.00 row
  })
})

describe("Prakiraan card order (7 Dec 2026)", () => {
  it("Cuaca, then Angin di laut and Gelombang, then Suhu and Lembap", () => {
    const waves: WaveInfo = { area: "P.A.05", areaName: "Perairan Aceh Besar - Meulaboh", height: 0.9, category: "Rendah", slotTime: null, issued: null,
      windKt: 3, gustKt: 11, windFrom: "Timur Laut", warning: null, warningPeriod: null }
    const { container } = render(<MemoryRouter><BmkgMarineCard data={base} waves={waves} /></MemoryRouter>)
    const labels = [...container.querySelectorAll("[data-tone]")].map((e) => e.getAttribute("aria-label")!.split(":")[0])
    expect(labels).toEqual(["Cuaca", "Angin di laut", "Gelombang", "Suhu", "Lembap"])
  })
})
