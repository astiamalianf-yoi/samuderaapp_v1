import { describe, expect, it } from "vitest"
import { render, screen } from "@testing-library/react"
import { MemoryRouter } from "react-router-dom"
import { Cloud, CloudLightning, CloudRain, CloudSun, Sun } from "lucide-react"
import { weatherIcon, weatherTone, windTone } from "../weatherTone"
import { kmhToKnots } from "../warning"
import { BmkgMarineCard } from "../../components/BmkgMarineCard"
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
  const lampuuk: WaveInfo = { area: "P.A.05", areaName: "Perairan Aceh Besar - Meulaboh", height: 1.1, category: "Rendah", slotTime: null, issued: null, warning: null }
  const uleeLheue: WaveInfo = { area: "P.A.04", areaName: "Perairan Sabang Banda Aceh", height: 0.9, category: "Rendah", slotTime: null, issued: null,
    warning: { category: "Sedang", validFrom: Date.UTC(2026, 11, 7, 0), validUntil: Date.UTC(2026, 11, 10, 0) } }
  const show = (waves: WaveInfo) => render(<MemoryRouter><BmkgMarineCard data={base} waves={waves} /></MemoryRouter>)

  it("Lampuuk: 1.1 m Rendah with its sea area, card stays normal", () => {
    const { container } = show(lampuuk)
    expect(screen.getByText("1.1 m · Rendah")).toBeTruthy()
    expect(screen.getByText("Perairan Aceh Besar - Meulaboh")).toBeTruthy()
    expect(screen.getByText("Cuaca normal")).toBeTruthy()
    expect(container.querySelectorAll('[data-tone="waspada"], [data-tone="siaga"]').length).toBe(0)
  })
  it("Ulee Lheue: BMKG high-wave warning Sedang turns the box orange, with its end time", () => {
    const { container } = show(uleeLheue)
    const box = container.querySelector('[data-tone="waspada"]')!
    expect(box.textContent).toContain("Gelombang")
    expect(box.textContent).toContain("Peringatan gelombang Sedang s.d. 10 Des 07.00 WIB")
    expect(screen.getByText("Perlu waspada")).toBeTruthy()
  })
  it("Tinggi (2.5 m or more) is red", () => {
    const { container } = show({ ...lampuuk, height: 2.8, category: "Tinggi" })
    expect(container.querySelector('[data-tone="siaga"]')!.textContent).toContain("Berbahaya untuk perahu nelayan")
  })
})
