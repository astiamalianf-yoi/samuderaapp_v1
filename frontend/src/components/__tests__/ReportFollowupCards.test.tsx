import { describe, expect, it, vi, beforeEach } from "vitest"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { MemoryRouter } from "react-router-dom"
import { ReportFollowupCards } from "../ReportFollowupCards"

const reg = { token: "tok", fishermanId: "f1", phoneLast4: "0001", homeBeach: "pantai_lampuuk" }
const now = Date.now()
const pending = (o = {}) => ({
  reportId: 7, beach: "pantai_lampuuk", signs: ["WN-3"], channel: "WHATSAPP",
  reportedAt: new Date(now - 3600_000).toISOString(), until: new Date(now + 23 * 3600_000).toISOString(),
  needResponse: true, needHazard: true, ...o,
})
const ok = (body: unknown) => new Response(JSON.stringify({ ok: true, ...(body as object) }))

beforeEach(() => vi.restoreAllMocks())

describe("Beranda: questions after his own sign report", () => {
  it("shows two separate cards for a report (also from WhatsApp)", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(ok({ pending: pending() }))
    render(<MemoryRouter><ReportFollowupCards registration={reg} /></MemoryRouter>)
    await waitFor(() => expect(screen.getByTestId("followup-response")).toBeTruthy())
    expect(screen.getByTestId("followup-hazard")).toBeTruthy()
    expect(screen.getAllByText(/lewat WhatsApp/).length).toBe(2)
    expect(screen.getAllByText("Ada kilat").length).toBe(2)
  })

  it("'Ya, datang' is one tap: saved, card gone, no other page", async () => {
    const f = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(ok({ pending: pending() }))
      .mockResolvedValueOnce(ok({ pending: pending({ needHazard: false }) }))
    render(<MemoryRouter><ReportFollowupCards registration={reg} /></MemoryRouter>)
    await waitFor(() => expect(screen.getByTestId("followup-hazard")).toBeTruthy())
    fireEvent.click(screen.getByText("Ya, datang"))
    expect(screen.queryByTestId("followup-hazard")).toBeNull()
    await waitFor(() => expect(f).toHaveBeenCalledTimes(2))
    expect(JSON.parse(String(f.mock.calls[1][1]?.body))).toEqual({ reportId: 7, kind: "hazard", value: "came" })
    expect(screen.getByTestId("followup-response")).toBeTruthy()
  })

  it("an answered card disappears at once, the other stays", async () => {
    const f = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(ok({ pending: pending() }))
      .mockResolvedValueOnce(ok({ pending: pending({ needResponse: false }) }))
    render(<MemoryRouter><ReportFollowupCards registration={reg} /></MemoryRouter>)
    await waitFor(() => expect(screen.getByTestId("followup-response")).toBeTruthy())
    fireEvent.click(screen.getByText("Amankan alat tangkap"))
    expect(screen.queryByTestId("followup-response")).toBeNull()
    await waitFor(() => expect(f).toHaveBeenCalledTimes(2))
    expect(JSON.parse(String(f.mock.calls[1][1]?.body))).toEqual({ reportId: 7, kind: "response", value: "secure_gear" })
    expect(screen.getByTestId("followup-hazard")).toBeTruthy()
  })

  it("nothing for an unregistered fisherman or after 24 h", async () => {
    const f = vi.spyOn(globalThis, "fetch").mockResolvedValue(ok({ pending: pending({ until: new Date(now - 1000).toISOString() }) }))
    const { unmount } = render(<MemoryRouter><ReportFollowupCards registration={null} /></MemoryRouter>)
    expect(f).not.toHaveBeenCalled()
    unmount()
    render(<MemoryRouter><ReportFollowupCards registration={reg} /></MemoryRouter>)
    await waitFor(() => expect(f).toHaveBeenCalled())
    await new Promise((r) => setTimeout(r, 20))
    expect(screen.queryByTestId("followup-cards")).toBeNull()
  })

  it("the others of the beach get one neutral question; 'Tidak ada' closes it", async () => {
    const cc = { beach: "pantai_lampuuk", reportId: 9, since: new Date(now - 7200_000).toISOString(), until: new Date(now + 22 * 3600_000).toISOString(), reporters: 2 }
    const f = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(ok({ pending: null, crosscheck: cc }))
      .mockResolvedValueOnce(ok({ pending: null, crosscheck: null }))
    render(<MemoryRouter><ReportFollowupCards registration={reg} /></MemoryRouter>)
    await waitFor(() => expect(screen.getByTestId("followup-crosscheck")).toBeTruthy())
    const card = screen.getByTestId("followup-crosscheck").textContent ?? ""
    expect(card).toContain("Apakah ada angin kencang di")
    expect(card).not.toContain("Ada kilat")
    expect(screen.queryByTestId("followup-response")).toBeNull()
    fireEvent.click(screen.getByText("Tidak ada"))
    expect(screen.queryByTestId("followup-crosscheck")).toBeNull()
    await waitFor(() => expect(f).toHaveBeenCalledTimes(2))
    expect(JSON.parse(String(f.mock.calls[1][1]?.body))).toEqual({ reportId: 9, kind: "crosscheck", value: "not_came" })
  })
})

describe("two reports: page between them (3 Dec 2026)", () => {
  it("‹ 1 / 2 › on each card; he answers the second report first", async () => {
    const a = pending({ reportId: 7, beach: "pantai_lampuuk", signs: ["Wn-4"], channel: "PWA" })
    const b = pending({ reportId: 8, beach: "pantai_lhoknga", signs: ["Wn-1", "Wn-2"], channel: "PWA" })
    const f = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(ok({ pending: a, all: [a, b] }))
      .mockResolvedValueOnce(ok({ pending: a, all: [a, { ...b, needResponse: false }] }))
    render(<MemoryRouter><ReportFollowupCards registration={reg} /></MemoryRouter>)
    await waitFor(() => expect(screen.getAllByTestId("followup-pager").length).toBe(2))
    const card = screen.getByTestId("followup-response")
    expect(card.textContent).toContain("Laporan 1 dari 2")
    expect(card.textContent).toContain("Pantai Lampuuk")
    fireEvent.click(card.querySelector('[aria-label="Laporan berikutnya"]')!)
    expect(card.textContent).toContain("Laporan 2 dari 2")
    expect(card.textContent).toContain("Pantai Lhoknga")
    fireEvent.click(screen.getByText("Amankan alat tangkap"))
    await waitFor(() => expect(f).toHaveBeenCalledTimes(2))
    expect(JSON.parse(String(f.mock.calls[1][1]?.body))).toEqual({ reportId: 8, kind: "response", value: "secure_gear" })
    // Lampuuk still asks what he did; the pager is gone from that card (one report left there).
    await waitFor(() => expect(screen.getByTestId("followup-response").textContent).toContain("Pantai Lampuuk"))
    expect(screen.getByTestId("followup-hazard").textContent).toContain("Laporan 1 dari 2")
  })
})
