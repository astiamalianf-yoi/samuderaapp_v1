import { useCallback, useEffect, useState } from "react"
import { ChevronLeft, ChevronRight, ClipboardCheck, Wind } from "lucide-react"
import { getSign } from "../constants/signs"
import { getBeachMeta } from "../constants/observationData"
import { fishermenService, RESPONSE_OPTIONS, type CrossCheck, type PendingFollowup } from "../services/fishermenService"
import type { Registration } from "../lib/registration"
import { uxStep } from "../lib/uxLog"

/** "11.13 WIB" (today) or "24 Nov 11.13 WIB" */
const jam = (iso: string) => {
  const d = new Date(iso)
  const day = (x: Date) => x.toLocaleDateString("id-ID", { timeZone: "Asia/Jakarta" })
  return day(d) === day(new Date())
    ? d.toLocaleTimeString("id-ID", { timeZone: "Asia/Jakarta", hour: "2-digit", minute: "2-digit", hour12: false }).replace(":", ".") + " WIB"
    : waktu(iso)
}

/** "24 Nov 09.04 WIB" */
const waktu = (iso: string) =>
  new Date(iso).toLocaleString("id-ID", { timeZone: "Asia/Jakarta", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false }).replace(":", ".") + " WIB"

/**
 * Beranda: two separate questions after his own sign report (app or WhatsApp), for 24 hours.
 * "Apa yang Anda lakukan?" (codebook No. 29) and "Angin kencang datang?" — one tap each; "Ya" is
 * saved as a strong-wind incident at that beach.
 * Each card disappears as soon as it is answered; both disappear 24 h after the report.
 * The other fishermen of his home beach get one neutral cross-check question (no sign named) after
 * someone else's report there (app or WhatsApp); never in the WhatsApp group.
 */
export function ReportFollowupCards({ registration }: { registration: Registration | null }) {
  // All his reports of the last 24 h with a question open, oldest first; he can page between them.
  const [list, setList] = useState<PendingFollowup[]>([])
  const [cc, setCc] = useState<CrossCheck | null>(null)
  const [busy, setBusy] = useState(false)
  const [thanks, setThanks] = useState<string | null>(null)
  const token = registration?.token

  const load = useCallback(() => {
    if (!token) { setList([]); setCc(null); return }
    fishermenService.followup(token).then((r) => { setList(listOf(r)); setCc(r.crosscheck ?? null) }).catch(() => {})
  }, [token])

  useEffect(() => {
    load()
    const onVisible = () => { if (document.visibilityState === "visible") load() }
    document.addEventListener("visibilitychange", onVisible)
    return () => document.removeEventListener("visibilitychange", onVisible)
  }, [load])

  // Each report's questions are gone 24 h after it, even with the app left open.
  useEffect(() => {
    if (!list.length) return
    const next = Math.min(...list.map((x) => Date.parse(x.until))) - Date.now()
    const drop = () => setList((l) => l.filter((x) => Date.parse(x.until) > Date.now()))
    if (next <= 0) { drop(); return }
    const t = setTimeout(drop, Math.min(next, 2_147_000_000))
    return () => clearTimeout(t)
  }, [list])

  useEffect(() => {
    if (!cc) return
    const ms = Date.parse(cc.until) - Date.now()
    if (ms <= 0) { setCc(null); return }
    const t = setTimeout(() => setCc(null), Math.min(ms, 2_147_000_000))
    return () => clearTimeout(t)
  }, [cc])

  useEffect(() => {
    if (!thanks) return
    const t = setTimeout(() => setThanks(null), 4000)
    return () => clearTimeout(t)
  }, [thanks])

  const answer = async (kind: "response" | "hazard" | "crosscheck", value: string, reportId?: number) => {
    const id = kind === "crosscheck" ? cc?.reportId : reportId
    if (!token || id === undefined || busy) return
    setBusy(true)
    // Hidden at once; the server's answer brings back what is still open.
    if (kind === "crosscheck") setCc(null)
    else setList((l) => l.map((x) => x.reportId !== id ? x : { ...x, ...(kind === "response" ? { needResponse: false } : { needHazard: false }) }))
    try {
      const r = await fishermenService.answerFollowup(token, { reportId: id, kind, value })
      uxStep("followup_ok", `${kind}:${value}`)
      setList(listOf(r))
      setCc(r.crosscheck ?? null)
    } catch {
      uxStep("followup_error", kind)
      load()
    } finally {
      setBusy(false)
    }
    setThanks("Terima kasih, jawaban Anda tercatat.")
  }

  const responses = list.filter((x) => x.needResponse)
  const hazards = list.filter((x) => x.needHazard)
  if (!responses.length && !hazards.length && !cc) {
    return thanks ? <p className="text-base text-emerald-700 font-semibold" role="status">✓ {thanks}</p> : null
  }

  return (
    <div className="space-y-3" data-testid="followup-cards">
      {thanks && <p className="text-base text-emerald-700 font-semibold" role="status">✓ {thanks}</p>}
      {responses.length > 0 && <ResponseCard items={responses} busy={busy} answer={answer} />}
      {hazards.length > 0 && <HazardCard items={hazards} busy={busy} answer={answer} />}
      {cc && (
        <section className="rounded-2xl border-2 border-red-500 bg-white p-4 space-y-2" data-testid="followup-crosscheck">
          <h2 className="flex items-center gap-2 text-lg font-extrabold text-red-800">
            <Wind className="w-6 h-6 shrink-0" aria-hidden />
            Apakah ada angin kencang di {getBeachMeta(cc.beach)?.label ?? cc.beach} sejak {jam(cc.since)}?
          </h2>
          <p className="text-sm text-gray-600">Pertanyaan untuk nelayan pantai ini. Jawaban Anda membantu menilai tanda alam.</p>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" disabled={busy} onClick={() => answer("crosscheck", "came")}
              className="min-h-12 rounded-xl bg-red-600 text-white text-base font-bold px-2">
              Ya, ada
            </button>
            <button type="button" disabled={busy} onClick={() => answer("crosscheck", "not_came")}
              className="min-h-12 rounded-xl border-2 border-gray-300 bg-white text-base font-bold px-2">
              Tidak ada
            </button>
          </div>
          <p className="text-xs text-gray-500">Pertanyaan ini hilang {waktu(cc.until)}.</p>
        </section>
      )}
    </div>
  )
}

/** Older servers send only `pending`; newer ones also `all` (every open report, oldest first). */
function listOf(r: { pending: PendingFollowup | null; all?: PendingFollowup[] }): PendingFollowup[] {
  return r.all ?? (r.pending ? [r.pending] : [])
}

type Answer = (kind: "response" | "hazard", value: string, reportId: number) => void

/** Which report a card is about, with ‹ 1 / 2 › and a swipe when he has more than one (3 Dec 2026). */
function usePager(items: PendingFollowup[]) {
  const [i, setI] = useState(0)
  const idx = Math.min(i, items.length - 1)
  const go = (d: number) => setI((idx + d + items.length) % items.length)
  const [x0, setX0] = useState<number | null>(null)
  const swipe = {
    onTouchStart: (e: React.TouchEvent) => setX0(e.touches[0]?.clientX ?? null),
    onTouchEnd: (e: React.TouchEvent) => {
      const x1 = e.changedTouches[0]?.clientX
      if (x0 !== null && x1 !== undefined && items.length > 1 && Math.abs(x1 - x0) > 50) go(x1 < x0 ? 1 : -1)
      setX0(null)
    },
  }
  return { item: items[idx]!, idx, go, swipe }
}

function Pager({ idx, n, go, tone }: { idx: number; n: number; go: (d: number) => void; tone: string }) {
  if (n < 2) return null
  return (
    <div className="flex items-center justify-between" data-testid="followup-pager">
      <button type="button" onClick={() => go(-1)} aria-label="Laporan sebelumnya"
        className={`min-h-10 min-w-10 rounded-full border bg-white flex items-center justify-center ${tone}`}>
        <ChevronLeft className="w-5 h-5" aria-hidden />
      </button>
      <span className="text-sm font-semibold text-gray-700">Laporan {idx + 1} dari {n}</span>
      <button type="button" onClick={() => go(1)} aria-label="Laporan berikutnya"
        className={`min-h-10 min-w-10 rounded-full border bg-white flex items-center justify-center ${tone}`}>
        <ChevronRight className="w-5 h-5" aria-hidden />
      </button>
    </div>
  )
}

function About({ p }: { p: PendingFollowup }) {
  const signNames = p.signs.map((c) => getSign(c)?.short ?? c).join(", ")
  const beachName = getBeachMeta(p.beach)?.label ?? p.beach
  const via = p.channel === "WHATSAPP" ? " lewat WhatsApp" : ""
  return (
    <p className="text-sm text-gray-600">
      Laporan Anda{via}: <b>{signNames}</b> · {beachName} · {waktu(p.reportedAt)}
    </p>
  )
}

/** "Apa yang Anda lakukan setelah melihat tanda ini?" (codebook No. 29), one report at a time. */
function ResponseCard({ items, busy, answer }: { items: PendingFollowup[]; busy: boolean; answer: Answer }) {
  const { item: p, idx, go, swipe } = usePager(items)
  return (
    <section className="rounded-2xl border-2 border-sky-700 bg-sky-50 p-4 space-y-2" data-testid="followup-response" {...swipe}>
      <h2 className="flex items-center gap-2 text-lg font-extrabold text-sky-950">
        <ClipboardCheck className="w-6 h-6" aria-hidden /> Apa yang Anda lakukan setelah melihat tanda ini?
      </h2>
      <Pager idx={idx} n={items.length} go={go} tone="border-sky-300 text-sky-900" />
      <About p={p} />
      <div className="grid gap-2">
        {RESPONSE_OPTIONS.map((o) => (
          <button key={o.key} type="button" disabled={busy} onClick={() => answer("response", o.key, p.reportId)}
            className="min-h-12 rounded-xl bg-white border border-sky-300 px-3 text-left text-base font-semibold active:bg-sky-100">
            {o.label}
          </button>
        ))}
      </div>
      <p className="text-xs text-gray-500">Pertanyaan ini hilang {waktu(p.until)}.</p>
    </section>
  )
}

/** "Apakah angin kencang datang setelah tanda ini?", one report at a time. */
function HazardCard({ items, busy, answer }: { items: PendingFollowup[]; busy: boolean; answer: Answer }) {
  const { item: p, idx, go, swipe } = usePager(items)
  return (
    <section className="rounded-2xl border-2 border-red-500 bg-white p-4 space-y-2" data-testid="followup-hazard" {...swipe}>
      <h2 className="flex items-center gap-2 text-lg font-extrabold text-red-800">
        <Wind className="w-6 h-6" aria-hidden /> Apakah angin kencang datang setelah tanda ini?
      </h2>
      <Pager idx={idx} n={items.length} go={go} tone="border-red-300 text-red-800" />
      <About p={p} />
      <div className="grid grid-cols-2 gap-2">
        <button type="button" disabled={busy} onClick={() => answer("hazard", "came", p.reportId)}
          className="min-h-12 rounded-xl bg-red-600 text-white text-base font-bold px-2">
          Ya, datang
        </button>
        <button type="button" disabled={busy} onClick={() => answer("hazard", "not_came", p.reportId)}
          className="min-h-12 rounded-xl border-2 border-gray-300 bg-white text-base font-bold px-2">
          Tidak datang
        </button>
      </div>
      <p className="text-xs text-gray-500">Pertanyaan ini hilang {waktu(p.until)}.</p>
    </section>
  )
}
