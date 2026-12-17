import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { MemoryRouter } from "react-router-dom"

vi.mock("../../components/layout/AppShell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}))

import { ReportPage } from "../ReportPage"
import { ProfilePage } from "../ProfilePage"
import { loadRegistration, normalizePhone, REGISTRATION_KEY } from "../../lib/registration"
import { HOME_BEACH_KEY } from "../../lib/beachDefault"

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
})
afterEach(() => vi.restoreAllMocks())

describe("normalizePhone (app)", () => {
  it("accepts Indonesian formats", () => {
    expect(normalizePhone("0812 3456 7890")).toBe("6281234567890")
    expect(normalizePhone("+62-812-3456-7890")).toBe("6281234567890")
    expect(normalizePhone("123")).toBeNull()
  })
})

describe("Lapor without registration", () => {
  it("shows 'Daftar dulu untuk melapor' instead of the sign tiles", () => {
    render(<MemoryRouter><ReportPage /></MemoryRouter>)
    expect(screen.getByText("Daftar dulu untuk melapor")).toBeTruthy()
    expect(screen.getByRole("link", { name: "Daftar sekarang" }).getAttribute("href")).toBe("/profil")
  })

  it("shows the sign tiles once registered", () => {
    localStorage.setItem(REGISTRATION_KEY, JSON.stringify({
      token: "x".repeat(43), fishermanId: "f1", phoneLast4: "7890", homeBeach: "pantai_lampuuk",
    }))
    render(<MemoryRouter><ReportPage /></MemoryRouter>)
    expect(screen.queryByText("Daftar dulu untuk melapor")).toBeNull()
  })
})

describe("Daftar (Profil page)", () => {
  it("needs number, home beach and consent before sending", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch")
    render(<MemoryRouter><ProfilePage /></MemoryRouter>)
    fireEvent.click(screen.getByRole("button", { name: "Daftar" }))
    expect(screen.getByText(/Nomor belum benar/)).toBeTruthy()
    expect(screen.getByText("Pilih lokasi asal Anda untuk mendaftar.")).toBeTruthy()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("Lokasi asal is a dropdown grouped by region; choosing saves it", () => {
    render(<MemoryRouter><ProfilePage /></MemoryRouter>)
    const select = screen.getByLabelText("Lokasi asal") as HTMLSelectElement
    expect(select.tagName).toBe("SELECT")
    expect([...select.querySelectorAll("optgroup")].map((g) => g.label)).toContain("Aceh")
    expect([...select.options].map((o) => o.text)).toContain("Leupung")
    fireEvent.change(select, { target: { value: "pantai_leupung" } })
    expect(localStorage.getItem(HOME_BEACH_KEY)).toContain("pantai_leupung")
    expect(screen.queryByText("Pilih lokasi asal Anda untuk mendaftar.")).toBeNull()
  })

  it("registers with year answers; the full number stays on this phone only (for help requests)", async () => {
    localStorage.setItem(HOME_BEACH_KEY, "pantai_lampuuk")
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({
      ok: true, token: "t".repeat(43), created: true,
      fisherman: { id: "f1", phoneLast4: "7890", homeBeach: "pantai_lampuuk", profile: null },
    }), { status: 201 }))
    render(<MemoryRouter><ProfilePage /></MemoryRouter>)
    fireEvent.change(screen.getByLabelText(/Nomor WhatsApp Anda/), { target: { value: "0812 3456 7890" } })
    fireEvent.click(screen.getByRole("button", { name: "Pemilik perahu" }))
    fireEvent.click(screen.getByRole("button", { name: "Tidak" }))
    fireEvent.click(screen.getByRole("button", { name: "Kurang dari 1 hari" }))
    fireEvent.click(screen.getByRole("checkbox"))
    fireEvent.click(screen.getByRole("button", { name: "Daftar" }))
    await waitFor(() => expect(screen.getByText("Anda sudah terdaftar")).toBeTruthy())

    const [url, init] = fetchMock.mock.calls[0]
    expect(String(url)).toContain("/api/fishermen/register")
    const sent = JSON.parse(String((init as RequestInit).body))
    expect(sent).toMatchObject({ phone: "0812 3456 7890", homeBeach: "pantai_lampuuk", consent: true })
    expect(sent.profile).toMatchObject({ birth_year: expect.any(Number), fishing_start_year: expect.any(Number), lik_start_year: expect.any(Number) })
    expect(sent.profile.age).toBeUndefined()

    const reg = loadRegistration()!
    expect(reg.phoneLast4).toBe("7890")
    expect(reg.phone).toBe("6281234567890")
  })
})

describe("Impossible years are refused, not changed (UAT 8.15, 8 Dec 2026)", () => {
  it("a start year before the birth year stays as typed, is marked red and is not sent", async () => {
    localStorage.setItem(HOME_BEACH_KEY, "pantai_lampuuk")
    const fetchMock = vi.spyOn(globalThis, "fetch")
    render(<MemoryRouter><ProfilePage /></MemoryRouter>)
    fireEvent.change(screen.getByLabelText(/Nomor WhatsApp Anda/), { target: { value: "0812 3456 7890" } })
    const birth = screen.getByLabelText("1. Tahun berapa Anda lahir?")
    const start = screen.getByLabelText("2. Sejak tahun berapa Anda menjadi nelayan?")
    fireEvent.change(birth, { target: { value: "1971" } })
    fireEvent.blur(birth)
    fireEvent.change(start, { target: { value: "1960" } })
    fireEvent.blur(start)
    expect((start as HTMLInputElement).value).toBe("1960")
    fireEvent.click(screen.getByRole("button", { name: "Pemilik perahu" }))
    fireEvent.click(screen.getByRole("button", { name: "Tidak" }))
    fireEvent.click(screen.getByRole("button", { name: "Kurang dari 1 hari" }))
    fireEvent.click(screen.getByRole("checkbox"))
    fireEvent.click(screen.getByRole("button", { name: "Daftar" }))
    expect(screen.getByText(/ditandai merah/)).toBeTruthy()
    expect(document.getElementById("q-fishing_start_year")!.className).toContain("ring-red-500")
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe("Masuk on another phone (30 Nov 2026)", () => {
  it("a registered number logs in with his saved beach and answers, without the form", async () => {
    const profile = { birth_year: 1980, fishing_start_year: 1998, lik_start_year: 1998, fishing_role: 1, head_of_community: 0, fishing_duration: 1,
      hazards: ["angin_kencang"], disaster_interaction: 3, lik_combination_count: 3, usage_frequency_min: 4, usage_frequency_max: 8 }
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({
      ok: true, token: "d".repeat(43), fisherman: { id: "f9", phoneLast4: "7890", homeBeach: "pantai_lhoknga", profile },
    }), { status: 200 }))
    render(<MemoryRouter><ProfilePage /></MemoryRouter>)
    fireEvent.click(screen.getByRole("button", { name: /Sudah pernah daftar di HP lain/ }))
    fireEvent.change(screen.getByLabelText("Masuk dengan nomor WhatsApp Anda"), { target: { value: "0812 3456 7890" } })
    fireEvent.click(screen.getByRole("button", { name: "Masuk" }))
    await waitFor(() => expect(screen.getByText("Anda sudah masuk")).toBeTruthy())
    expect(String(fetchMock.mock.calls[0][0])).toMatch(/\/api\/fishermen\/login$/)
    expect(loadRegistration()).toMatchObject({ token: "d".repeat(43), fishermanId: "f9", homeBeach: "pantai_lhoknga", phone: "6281234567890" })
    expect(localStorage.getItem(HOME_BEACH_KEY)).toBe("pantai_lhoknga")
  })

  it("a number that is not registered is told to use the form below", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ ok: false, error: "not_registered" }), { status: 404 }))
    render(<MemoryRouter><ProfilePage /></MemoryRouter>)
    fireEvent.click(screen.getByRole("button", { name: /Sudah pernah daftar di HP lain/ }))
    fireEvent.change(screen.getByLabelText("Masuk dengan nomor WhatsApp Anda"), { target: { value: "0899 0000 0000" } })
    fireEvent.click(screen.getByRole("button", { name: "Masuk" }))
    await waitFor(() => expect(screen.getByText(/Nomor ini belum terdaftar/)).toBeTruthy())
    expect(loadRegistration()).toBeNull()
  })
})
