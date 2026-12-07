import { Link } from "react-router-dom"
import { AlertTriangle, ArrowRight, Waves } from "lucide-react"
import { NoWarningBlock } from "./NoWarningBlock"
import type { WaveInfo } from "../services/reportService"

/**
 * "Peringatan gelombang tinggi BMKG · beach" (7 Dec 2026): BMKG's high-wave warning for the beach's sea
 * area (maritime API wave-warning.json), in the style of the weather warning card above it. Display
 * only; it does not change the final status. When the sea area is not on BMKG's list, one line says so.
 * Rekomendasi texts are a first version; Asti adjusts them during UAT.
 */
export const WAVE_RANGE: Record<string, string> = {
  Sedang: "1,25–2,5 m",
  Tinggi: "2,5–4 m",
  "Sangat Tinggi": "4–6 m",
  Ekstrem: "lebih dari 6 m",
}

export const WAVE_ADVICE: Record<string, string> = {
  Sedang: "Gelombang 1,25–2,5 m berisiko bagi perahu nelayan. Periksa kondisi laut dan cuaca sebelum melaut, pakai pelampung, dan jangan melaut sendirian.",
  Tinggi: "Gelombang 2,5–4 m berbahaya bagi perahu nelayan. Tunda melaut sampai peringatan berakhir. Ikat perahu dan amankan alat tangkap.",
  "Sangat Tinggi": "Gelombang sangat tinggi, berbahaya bagi semua perahu kecil. Jangan melaut. Ikat perahu dan jauhi bibir pantai.",
  Ekstrem: "Gelombang ekstrem, berbahaya bagi semua perahu kecil. Jangan melaut. Ikat perahu dan jauhi bibir pantai.",
}

/**
 * Wave slot in force at a time (BMKG's sea-area forecast: hourly on day 1, then every 3 hours).
 * Null before the first slot or after the last one: BMKG's forecast ends there (valid_to), so a later
 * hour gets no wave value (7 Dec 2026: the 07.00 value was shown at 08.00 on the last day).
 */
export function waveAt(slots: WaveInfo["slots"], t: number) {
  let cur: NonNullable<WaveInfo["slots"]>[number] | null = null
  for (const s of slots ?? []) if (s.time <= t) cur = s
  if (!cur) return null
  const last = slots![slots!.length - 1]!
  return t > last.time ? null : cur
}

/** Knots (BMKG Maritim) to km/h with one decimal, as the village forecast shows its wind. */
export const ktToKmh = (kt: number) => Math.round(kt * 1.852 * 10) / 10

/**
 * Sea wind from BMKG Maritim (display only, option A, 7 Dec 2026): "3 knot · hembusan 11 knot · dari Timur".
 * Null when BMKG gives no sea wind for that slot.
 */
export function seaWindSub(w: { windKt?: number | null; gustKt?: number | null; windFrom?: string | null } | null | undefined): string | null {
  if (w?.windKt == null) return null
  return [`${w.windKt} knot`, w.gustKt != null ? `hembusan ${w.gustKt} knot` : null, w.windFrom ? `dari ${w.windFrom}` : null].filter(Boolean).join(" · ")
}

/** Chip colour by BMKG category: Sedang orange, Tinggi and above red (as the Gelombang box). */
export function waveChipClass(category?: string | null, height?: number | null) {
  const h = height ?? 0
  if (["Tinggi", "Sangat Tinggi", "Ekstrem", "Sangat Ekstrem"].includes(category ?? "") || h >= 2.5) return "bg-red-100 text-red-700"
  if (category === "Sedang" || h >= 1.25) return "bg-orange-100 text-orange-700"
  return "bg-sky-50 text-sky-800"
}

export const tz = { timeZone: "Asia/Jakarta" } as const
export const dayTime = (t: number) => {
  const day = new Intl.DateTimeFormat("id-ID", { ...tz, day: "numeric", month: "short" }).format(t)
  const time = new Intl.DateTimeFormat("id-ID", { ...tz, hour: "2-digit", minute: "2-digit", hour12: false }).format(t).replace(":", ".")
  return `${day} ${time} WIB`
}
const longDate = (t: number) => new Intl.DateTimeFormat("id-ID", { ...tz, day: "2-digit", month: "long", year: "numeric" }).format(t)

/** "Lihat Detail" opens SAMUDRA's own detail page (/gelombang/:beach), not BMKG's website (7 Dec 2026). */
export function WaveWarningCard({ waves, beach }: { waves: WaveInfo | null; beach: string }) {
  if (!waves) {
    return <p className="text-base text-gray-600">Data gelombang BMKG sedang dimuat atau belum tersedia.</p>
  }
  const w = waves.warning
  if (!w) {
    const until = waves.warningPeriod?.validUntil
    return (
      <NoWarningBlock text={`Tidak ada peringatan gelombang tinggi dari BMKG untuk ${waves.areaName} saat ini.`}
        note={until ? `Peringatan BMKG berlaku sampai ${dayTime(until)}` : undefined} />
    )
  }
  const synoptic = w.synoptic ?? ""
  return (
    <article className="bg-white rounded-xl shadow-md p-4 ring-2 ring-red-500">
      <div className="flex items-start gap-3">
        <div className="flex-shrink-0">
          <div className="w-9 h-9 rounded-full bg-yellow-100 text-yellow-700 flex items-center justify-center">
            <AlertTriangle className="w-5 h-5" aria-hidden />
          </div>
        </div>
        <div className="flex-1">
          <h3 className="text-sm font-semibold">Peringatan Gelombang {w.category} di {waves.areaName}</h3>
          {w.validFrom && <p className="text-xs text-gray-500">{longDate(w.validFrom)}</p>}
          <p className="mt-1 inline-block rounded-full bg-red-600 text-white text-xs font-bold px-2 py-0.5">Berlaku untuk pantai Anda</p>

          <div className="mt-3 grid grid-cols-2 gap-2">
            <div>
              <p className="text-xs text-gray-500">Mulai</p>
              <p className="font-semibold">{w.validFrom ? dayTime(w.validFrom) : "-"}</p>
              <p className="text-xs text-gray-500 mt-2">Berakhir</p>
              <p className="font-semibold">{w.validUntil ? dayTime(w.validUntil) : "-"}</p>
            </div>
            <div className="flex items-center justify-end">
              <div className="text-center">
                <Waves className="w-12 h-12 text-primary mx-auto" aria-hidden />
                <p className="text-sm text-primary mt-1">{WAVE_RANGE[w.category] ?? ""} ({w.category})</p>
              </div>
            </div>
          </div>
        </div>
      </div>

      {synoptic && (
        <div className="mt-3">
          <p className="text-sm font-semibold">Kondisi Sinoptik</p>
          <div className="mt-2 bg-gray-100 rounded-md p-3 text-sm text-gray-700">
            {synoptic.length > 200 ? `${synoptic.slice(0, 200)}...` : synoptic}
          </div>
        </div>
      )}

      <div className="mt-3">
        <p className="text-sm font-semibold">Rekomendasi</p>
        <div className="mt-2 bg-gray-100 rounded-md p-3 text-sm text-gray-700">{WAVE_ADVICE[w.category] ?? WAVE_ADVICE.Sedang}</div>
      </div>

      <div className="mt-3 text-right">
        <Link to={`/gelombang/${encodeURIComponent(beach)}`}
          className="inline-flex items-center gap-2 font-semibold text-primary min-h-11">
          Lihat Detail <span className="w-6 h-6 rounded-full bg-primary text-white flex items-center justify-center"><ArrowRight className="w-4 h-4" aria-hidden /></span>
        </Link>
      </div>
    </article>
  )
}
