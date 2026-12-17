import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { flush, uxStep } from "../uxLog"

// Step log of the field tasks (17 Dec 2026): batched, numbers masked, kept while offline.
describe("step log", () => {
  let fetchMock: ReturnType<typeof vi.fn>
  beforeEach(() => {
    localStorage.clear()
    fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200 })
    vi.stubGlobal("fetch", fetchMock)
  })
  afterEach(() => vi.unstubAllGlobals())

  const sent = () => fetchMock.mock.calls.map(([url, init]) => ({ url: String(url), body: JSON.parse(String((init as RequestInit).body)) }))

  it("sends the steps together, under the phone's random id and one session, with numbers masked", async () => {
    uxStep("screen", "", "/profil/ubah")
    uxStep("form_error", "daftar: Nomor 081234567890 belum benar")
    await flush()
    const [call] = sent()
    expect(call!.url).toMatch(/\/api\/ux\/steps$/)
    expect(call!.body.deviceId).toMatch(/^[a-z0-9-]{8,40}$/i)
    expect(call!.body.session).toMatch(/^[a-z0-9-]{6,40}$/i)
    expect(call!.body.steps.map((s: { step: string }) => s.step)).toEqual(["screen", "form_error"])
    expect(call!.body.steps[0].screen).toBe("/profil/ubah")
    expect(call!.body.steps[1].detail).toBe("daftar: Nomor # belum benar")
  })

  it("keeps the steps while offline and sends them with the next batch", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("offline"))
    uxStep("tap", "Kirim laporan")
    await flush()
    uxStep("report_ok", "Wn-3")
    await flush()
    const last = sent().at(-1)!
    expect(last.body.steps.map((s: { step: string }) => s.step)).toEqual(["tap", "report_ok"])
  })

  it("a tapped card's title and subtitle are kept apart by a space", async () => {
    const { tapLabel } = await import("../uxLog")
    document.body.innerHTML = '<button id="b"><span>Camar ribut</span><span>Burung camar terbang</span></button><button id="c" aria-label="Tutup">x</button>'
    expect(tapLabel(document.getElementById("b")!)).toBe("Camar ribut Burung camar terbang")
    expect(tapLabel(document.getElementById("c")!)).toBe("Tutup")
  })
})
