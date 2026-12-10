import { afterEach, describe, expect, it, vi } from "vitest"
import { render, screen } from "@testing-library/react"
import { MemoryRouter } from "react-router-dom"
import { WhyPanel } from "../WhyPanel"
import type { ActiveWarningEvent, PersonalWarningResponse } from "../../types/api"

const strat = (cls: 0 | 1, code: string, label: string, source = "beach_profile") => ({
  code, label_id: label, label_en: label, message_id: "", trust_tier: "High", behavioral_class: cls,
  behavioral_label: cls ? "Actionable" : "Inaction", behavioral_source: source,
}) as never
const event = {
  ml: {
    signs: [{ code: "Wn-2", trust_tier: "High", ranked: true }],
    warning_strategy: strat(1, "STANDARD", "Peringatan Standar"),
    explanation: {
      summary_id: "Bahaya karena durasi penggunaan (62%)",
      contributions: [{ factor: "usage_duration", label_id: "Durasi Penggunaan", category: "community", weight: 0.62 }],
      community_profile: { beach: "pantai_lampuuk", overall: "Safe", factors: [{ key: "x", label_id: "Durasi Penggunaan", status: "Unsafe" }] },
    },
  },
  reassurance: { agreed: false, shapRisk: "SIAGA", bmkgRisk: "LOW", finalLevel: "SIAGA" },
} as unknown as ActiveWarningEvent
afterEach(() => vi.restoreAllMocks())

describe("Mengapa ada peringatan ini?", () => {
  it("beach warning: explains the community decision", () => {
    render(<MemoryRouter><WhyPanel event={event} /></MemoryRouter>)
    expect(screen.getByText(/komunitas pantai ini/)).toBeTruthy()
    expect(screen.getByText("Peringatan standar")).toBeTruthy()
    expect(screen.getByText("Faktor paling berpengaruh")).toBeTruthy()
    expect(screen.getByText("AMAN")).toBeTruthy() // BMKG "LOW" shown as AMAN
    expect(screen.queryByText("LOW")).toBeNull()
  })
  it("personal warning: explains HIS strategy and profile, not the beach's", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({
      ok: true, fisherman: { id: "f", phoneLast4: "9373", homeBeach: "pantai_lampuuk", profile: null }, activity: {},
      profile_view: { overall: "inaction", basis: "random_forest", top: [{ key: "disaster_interaction", push: "down" }], answers: [{ key: "disaster_interaction", value: 0 }] },
    })))
    const personal = { ok: true, active: true, warning_strategy: strat(0, "EXTRA_WARNING", "Peringatan Ekstra + Panduan Aksi", "random_forest") } as PersonalWarningResponse
    render(<MemoryRouter><WhyPanel event={event} personal={personal} token={"t".repeat(43)} /></MemoryRouter>)
    expect(screen.getByText(/Untuk tanda ini, profil Anda/)).toBeTruthy()
    expect(screen.getByText("perlu perhatian")).toBeTruthy()
    expect(screen.getByText("Peringatan ekstra + panduan aksi")).toBeTruthy()
    expect(screen.queryByText("Peringatan standar")).toBeNull()
    expect(screen.queryByText("Faktor paling berpengaruh")).toBeNull()
    expect(screen.queryByText(/Kebiasaan nelayan/)).toBeNull()
    expect(screen.queryByText("Menghadapi kejadian angin kencang di laut")).toBeNull() // factors are on Profil only
    expect(screen.getByText("Lihat profil Anda")).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/actionable|inaction/i)
  })
  it("several signs: names the sign with his highest probability (30 Nov 2026)", () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ ok: true, fisherman: { id: "f" }, activity: {} })))
    const two = { ...event, ml: { ...event.ml, signs: [{ code: "Wn-1", trust_tier: "High", ranked: true }, { code: "Wn-2", trust_tier: "High", ranked: true }] } } as unknown as ActiveWarningEvent
    const st = { ...(strat(1, "STANDARD", "Peringatan Standar", "random_forest") as object), deciding_sign: "Wn-1", deciding_probability: 0.67 }
    const personal = { ok: true, active: true, warning_strategy: st } as unknown as PersonalWarningResponse
    render(<MemoryRouter><WhyPanel event={two} personal={personal} token={"t".repeat(43)} /></MemoryRouter>)
    expect(screen.getByText(/Untuk tanda Awan turun, peluang Anda dalam merespon peringatan 67% \(tertinggi dari tanda yang dilaporkan\), profil Anda/)).toBeTruthy()
    expect(screen.getByText("mendukung")).toBeTruthy()
  })
  it("one sign: probability sentence; Integrasi dengan BMKG shows the LIK level, not Actionable (2 Dec 2026)", () => {
    const one = { ...event, ml: { ...event.ml, lik_risk_level: "WASPADA", signs: [{ code: "Wn-4", trust_tier: "Low", ranked: true }] },
      reassurance: { agreed: false, shapRisk: "ACTIONABLE", bmkgRisk: "LOW", finalLevel: "WASPADA" } } as unknown as ActiveWarningEvent
    const st = { ...(strat(1, "ENHANCED_MONITORING", "Pantau Tanda Alam Lebih Lanjut", "random_forest") as object), trust_tier: "Low", deciding_sign: "Wn-4", deciding_probability: 0.66 }
    render(<MemoryRouter><WhyPanel event={one} personal={{ ok: true, active: true, warning_strategy: st } as unknown as PersonalWarningResponse} /></MemoryRouter>)
    expect(screen.getByText(/Untuk tanda ini, peluang Anda dalam merespon peringatan 66%, profil Anda/)).toBeTruthy()
    expect(screen.getByText("Pantau tanda alam lebih lanjut")).toBeTruthy()
    expect(screen.getByText("Integrasi dengan BMKG")).toBeTruthy()
    expect(screen.getByText("Tanda alam dan BMKG berbeda")).toBeTruthy()
    expect(screen.queryByText("ACTIONABLE")).toBeNull()
    expect(screen.getAllByText("WASPADA").length).toBe(2) // Tanda alam and Hasil
  })
  it("BMKG warning after the fishermen's report: follows the card, not the check stored with the report (UAT G-08, 3 Dec 2026)", () => {
    render(<MemoryRouter><WhyPanel event={event} now={{ bmkg: "SIAGA", final: "EKSTREM" }} /></MemoryRouter>)
    expect(screen.getByText(/level dinaikkan menjadi BAHAYA/)).toBeTruthy()
    expect(screen.queryByText("Tanda alam dan BMKG berbeda")).toBeNull()
    expect(screen.queryByText("AMAN")).toBeNull()
    expect(screen.getByText("BAHAYA")).toBeTruthy()
  })
  it("BMKG warning ended: no longer BAHAYA in the panel either", () => {
    const fused = { ...event, reassurance: { agreed: true, shapRisk: "SIAGA", bmkgRisk: "HIGH", finalLevel: "EKSTREM" } } as unknown as ActiveWarningEvent
    render(<MemoryRouter><WhyPanel event={fused} now={{ bmkg: "NORMAL", final: "SIAGA" }} /></MemoryRouter>)
    expect(screen.getByText("Tanda alam dan BMKG berbeda")).toBeTruthy()
    expect(screen.queryByText("BAHAYA")).toBeNull()
  })
})
