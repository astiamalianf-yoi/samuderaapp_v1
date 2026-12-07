import { Link } from "react-router-dom"
import { ArrowRight, Droplets, Thermometer, Waves, Wind } from "lucide-react"
import type { BmkgData, WaveInfo } from "../services/reportService"
import { translateWindDirection } from "../utils/weatherUtils"
import { assessBmkg, kmhToKnots } from "../lib/warning"
import type { WeatherAlertProps } from "./WeatherAlertCard"
import { WAVE_RANGE, dayTime, ktToKmh, seaWindSub, waveAt } from "./WaveWarningCard"
import { weatherIcon, weatherTone, windTone, type Tone } from "../lib/weatherTone"

const TONE_BOX: Record<Tone, string> = {
  normal: "bg-slate-50 border-transparent",
  waspada: "bg-orange-100 border-orange-500",
  siaga: "bg-red-100 border-red-600",
}
const TONE_ICON: Record<Tone, string> = {
  normal: "text-sky-800",
  waspada: "text-orange-700",
  siaga: "text-red-700",
}

function PerJamLink() {
  return (
    <Link to="/forecast" className="min-h-11 flex items-center gap-1 text-base font-semibold text-sky-800 shrink-0">
      Per jam <ArrowRight className="w-4 h-4" aria-hidden />
    </Link>
  )
}

/**
 * The one weather card on the home screen: BMKG village forecast for the selected beach, current
 * time slot (backend /api/bmkg/:beach, the same value the warning decision uses). A box turns
 * orange (WASPADA) or red (SIAGA) when its value crosses a limit of the BMKG situation table.
 * "Per jam" opens the following time slots of the same forecast.
 */
export function BmkgMarineCard({ data, alerts = [], beachLabel, waves = null }: {
  data: BmkgData | null; alerts?: WeatherAlertProps[]; beachLabel?: string; waves?: WaveInfo | null
}) {
  const title = `Prakiraan BMKG${beachLabel ? ` · ${beachLabel}` : ""}`
  // An official BMKG warning (peringatan dini) covering this beach and not yet expired is SIAGA in
  // the situation table, whatever the ordinary forecast for this time slot says. Same check as the
  // status card (assessBmkg), so the two cards always agree.
  const official = assessBmkg(data, alerts).warnings[0]
  // Wave height comes from BMKG's maritime API (sea-area forecast + high-wave warning), 7 Dec 2026.
  // It colours this card only; the final status card is not changed by it (agreed 7 Dec).
  // Sea wind and waves for the same time slot as the village forecast (7 Dec 2026: the card mixed the
  // village 16.00 slot with the sea slot in force now, so it did not tally with "Per jam").
  const seaSlot = data?.slotTime != null ? waveAt(waves?.slots, data.slotTime) : null
  const seaNow: WaveInfo | null = waves && seaSlot
    ? { ...waves, height: seaSlot.height, category: seaSlot.category, windKt: seaSlot.windKt ?? null, gustKt: seaSlot.gustKt ?? null, windFrom: seaSlot.windFrom ?? null }
    : waves
  // While BMKG's high-wave warning covers the sea area, the Gelombang box shows the warning, as the Cuaca
  // box does for the weather warning (7 Dec 2026): the routine sea forecast is older and can contradict it
  // (0.8 m Rendah under a Sedang warning). Display only; the final status does not change.
  const waveWarn = waves?.warning ?? null
  const gTone: Tone = waveWarn ? (rank(waveWarn.category) >= rank("Tinggi") ? "siaga" : "waspada") : waveTone(seaNow)
  if (!data) {
    return (
      <section className="rounded-2xl border-2 p-4 bg-white border-gray-200">
        <div className="flex items-center justify-between gap-2">
          <p className="font-bold text-lg">{title}</p>
          <PerJamLink />
        </div>
        {official && <OfficialBadge />}
        <p className="mt-1 text-base text-gray-600">Data BMKG sedang dimuat atau belum tersedia.</p>
      </section>
    )
  }

  const wTone = official ? "siaga" : weatherTone(data)
  // Wind at sea from BMKG Maritim for the beach's sea area when available (display only, option A,
  // 7 Dec 2026); otherwise the village forecast. The final status still uses the village forecast.
  const sea = seaWindSub(seaNow)
  const windKmh = sea && seaNow?.windKt != null ? ktToKmh(seaNow.windKt) : data.windSpeed
  const aTone = windTone(windKmh)
  const siaga = wTone === "siaga" || aTone === "siaga" || gTone === "siaga"
  const unusual = wTone !== "normal" || aTone !== "normal" || gTone !== "normal"
  const knots = kmhToKnots(data.windSpeed)
  const direction = data.windDirection ? translateWindDirection(data.windDirection) : ""

  return (
    <section className={`rounded-2xl border-2 p-4 bg-white ${siaga ? "border-red-500" : unusual ? "border-orange-400" : "border-gray-200"}`}>
      <div className="flex items-center justify-between gap-2">
        <p className="font-bold text-lg">{title}</p>
        <PerJamLink />
      </div>
      {official || waveWarn ? (
        <OfficialBadge tone={official ? "siaga" : gTone} />
      ) : (
        <span className={`inline-block text-sm font-bold rounded-full px-3 py-1 ${
          siaga ? "bg-red-600 text-white" : unusual ? "bg-orange-500 text-black" : "bg-emerald-600 text-white"}`}>
          {siaga ? "Bahaya" : unusual ? "Perlu waspada" : "Cuaca normal"}
        </span>
      )}

      {data.slotTime != null && (
        <p className="mt-2 text-sm text-gray-600">Prakiraan untuk {dayTime(data.slotTime)}</p>
      )}
      {/* Rows (7 Dec 2026): Cuaca across; then what matters at sea, Angin di laut and Gelombang; then Suhu and Lembap. */}
      <div className="mt-3 grid grid-cols-2 gap-2">
        <div className="col-span-2">
          {official ? (
            // While an official warning covers the beach, show only the warning: the routine forecast was made
            // earlier and can contradict it (e.g. "Hujan Ringan" under a heavy-rain warning), 14 Nov 2026.
            <Stat Icon={weatherIcon(official.condition)} label="Cuaca" value={official.condition} tone="siaga"
              note={`Berlaku s.d. ${official.end}`} />
          ) : (
            <Stat Icon={weatherIcon(data.weather)} label="Cuaca" value={data.weather || "-"} tone={wTone}
              note={wTone !== "normal" ? "Cuaca buruk" : undefined} />
          )}
        </div>
        <div className={seaNow ? "" : "col-span-2"}>
          <Stat Icon={Wind} label={sea ? "Angin di laut" : "Angin"} value={`${windKmh} km/jam`} tone={aTone}
            sub={sea ?? `${knots} knot${direction ? ` · Arah: ${direction}` : ""}`}
            note={aTone === "siaga" ? "Sangat kencang" : aTone === "waspada" ? "Kencang" : undefined} />
        </div>
        {seaNow && <WaveStat waves={seaNow} tone={gTone} />}
        <Stat Icon={Thermometer} label="Suhu" value={`${data.temperature}°C`} tone="normal" />
        <Stat Icon={Droplets} label="Lembap" value={data.humidity != null ? `${data.humidity}%` : "-"} tone="normal" />
      </div>
    </section>
  )
}

const WAVE_RANK = ["Tenang", "Rendah", "Sedang", "Tinggi", "Sangat Tinggi", "Ekstrem", "Sangat Ekstrem"]
const rank = (c?: string | null) => (c ? WAVE_RANK.indexOf(c) : -1)

/**
 * Sedang (1,25–2,5 m) is already risky for fishing boats in BMKG's own advice (boats: waves above
 * 1,25 m); Tinggi (2,5 m) and above is dangerous. From the current forecast slot only: BMKG's
 * high-wave warning has its own card below ("Peringatan gelombang tinggi BMKG").
 */
export function waveTone(w: WaveInfo | null): Tone {
  if (!w) return "normal"
  const r = rank(w.category)
  if (r >= rank("Tinggi") || (w.height ?? 0) >= 2.5) return "siaga"
  if (r >= rank("Sedang") || (w.height ?? 0) >= 1.25) return "waspada"
  return "normal"
}

/** Gelombang box, next to Angin di laut: height and category and the sea area. */
function WaveStat({ waves, tone }: { waves: WaveInfo; tone: Tone }) {
  const w = waves.warning
  if (w) {
    return (
      <Stat Icon={Waves} label="Gelombang" value={`${w.category} · ${WAVE_RANGE[w.category] ?? ""}`} sub={waves.areaName}
        note={`Peringatan berlaku s.d. ${w.validUntil ? dayTime(w.validUntil) : "-"}`} tone={tone} />
    )
  }
  const value = waves.height != null ? `${waves.height} m${waves.category ? ` · ${waves.category}` : ""}` : waves.category ?? "-"
  const note = tone === "siaga" ? "Berbahaya untuk perahu nelayan" : tone === "waspada" ? "Berisiko untuk perahu nelayan" : undefined
  return (
    <Stat Icon={Waves} label="Gelombang" value={value} sub={waves.areaName} note={note} tone={tone} />
  )
}

/** Red for an official weather warning (or a wave warning Tinggi and above), orange for a wave warning Sedang. */
function OfficialBadge({ tone = "siaga" }: { tone?: Tone }) {
  return (
    <span className={`inline-block text-sm font-bold rounded-full px-3 py-1 ${tone === "siaga" ? "bg-red-600 text-white" : "bg-orange-500 text-black"}`}>
      Peringatan BMKG aktif
    </span>
  )
}

function Stat({ Icon, label, value, sub, note, tone }: {
  Icon: typeof Wind; label: string; value: string; sub?: string; note?: string; tone: Tone
}) {
  return (
    <div className={`h-full rounded-xl border-2 p-3 ${TONE_BOX[tone]}`} data-tone={tone} aria-label={`${label}: ${value}${note ? `, ${note}` : ""}`}>
      <div className="flex items-center gap-2">
        <Icon className={`w-7 h-7 ${TONE_ICON[tone]}`} aria-hidden />
        <p className="text-base text-gray-700">{label}</p>
      </div>
      <p className="mt-1 text-xl font-extrabold leading-tight">{value}</p>
      {sub && <p className="text-sm text-gray-600">{sub}</p>}
      {note && <p className={`mt-1 text-sm font-bold ${TONE_ICON[tone]}`}>⚠ {note}</p>}
    </div>
  )
}
