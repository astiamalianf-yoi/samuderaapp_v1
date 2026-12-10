import { Link, useNavigate, useParams } from "react-router-dom"
import { AlertTriangle, ArrowLeft, Calendar, Clock, MapPin, Waves } from "lucide-react"
import { MainLayout } from "../components/layout/MainLayout"
import { useWaves } from "../hooks/useAppState"
import { isBeach } from "../lib/beachDefault"
import { BEACH_LOCATIONS } from "../constants/observationData"
import type { BeachLocation } from "../types/api"
import { WAVE_ADVICE, WAVE_RANGE, dayTime, tz, waveChipClass } from "../components/WaveWarningCard"

const longDate = (t: number) => new Intl.DateTimeFormat("id-ID", { ...tz, weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(t)
const hour = (t: number) => new Intl.DateTimeFormat("id-ID", { ...tz, hour: "2-digit", minute: "2-digit", hour12: false }).format(t).replace(":", ".")

/**
 * Detail of BMKG's high-wave warning for a beach's sea area, inside SAMUDRA (7 Dec 2026: "Lihat Detail"
 * no longer opens BMKG's website). Same layout as the weather warning detail (AlertDetailPage), plus
 * BMKG's wave forecast for the coming hours of that sea area.
 */
export function WaveDetailPage() {
  const { beach: param } = useParams<{ beach: string }>()
  const navigate = useNavigate()
  const beach = (isBeach(param) ? param : "pantai_lampuuk") as BeachLocation
  const beachLabel = BEACH_LOCATIONS.find((b) => b.value === beach)?.label ?? beach
  const waves = useWaves(beach)

  if (!isBeach(param)) {
    return (
      <MainLayout>
        <div className="text-center py-12">
          <AlertTriangle className="w-16 h-16 text-gray-400 mx-auto mb-4" />
          <h2 className="text-xl font-semibold text-gray-700 mb-2">Pantai tidak dikenal</h2>
          <Link to="/" className="inline-flex items-center gap-2 text-primary font-semibold">
            <ArrowLeft className="w-4 h-4" /> Kembali ke Beranda
          </Link>
        </div>
      </MainLayout>
    )
  }

  if (!waves) {
    return (
      <MainLayout>
        <div className="animate-pulse">
          <div className="h-8 bg-gray-200 rounded w-1/3 mb-6" />
          <div className="bg-white rounded-xl shadow-md p-6 space-y-4">
            <div className="h-6 bg-gray-200 rounded w-1/2" />
            <div className="h-20 bg-gray-200 rounded" />
            <div className="h-32 bg-gray-200 rounded" />
          </div>
        </div>
      </MainLayout>
    )
  }

  const w = waves.warning
  const synoptic = w?.synoptic ?? waves.warningPeriod?.synoptic ?? null
  const now = Date.now()
  // The next 24 hours of BMKG's sea-area forecast (from the slot in force now).
  const slots = (waves.slots ?? []).filter((s, i, all) => s.time + (all[i + 1] ? all[i + 1]!.time - s.time : 3600_000) > now && s.time < now + 24 * 3600_000)

  return (
    <MainLayout>
      <button onClick={() => navigate(-1)} className="inline-flex items-center gap-2 text-gray-600 hover:text-primary mb-4 transition-colors min-h-11">
        <ArrowLeft className="w-4 h-4" />
        <span className="font-medium">Kembali</span>
      </button>

      <div className="bg-white rounded-xl shadow-md overflow-hidden">
        <div className="p-6 border-b bg-blue-50 border-blue-100">
          <div className="flex items-center gap-4">
            <div className="p-3 rounded-full bg-blue-100">
              <Waves className="w-8 h-8 text-primary" aria-hidden />
            </div>
            <span className={`inline-flex items-center gap-2 px-3 py-1 rounded-full text-sm font-semibold shadow-sm border border-gray-200 ${w ? "bg-white text-red-700" : "bg-white text-emerald-700"}`}>
              <AlertTriangle className="w-4 h-4" aria-hidden />
              {w ? `Gelombang ${w.category} · ${WAVE_RANGE[w.category] ?? ""}` : "Tidak ada peringatan"}
            </span>
          </div>
          <h1 className="text-2xl md:text-3xl font-bold text-gray-900 mt-4 mb-3">Peringatan Gelombang Tinggi</h1>
          <div className="flex flex-wrap items-center gap-3 text-sm text-gray-700">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <MapPin className="w-4 h-4 text-primary" aria-hidden />
              {waves.areaName} ({beachLabel})
            </span>
            {(w?.validFrom ?? waves.warningPeriod?.validFrom) && (
              <span className="inline-flex items-center gap-1.5">
                <Calendar className="w-4 h-4 text-gray-500" aria-hidden />
                {longDate((w?.validFrom ?? waves.warningPeriod?.validFrom)!)}
              </span>
            )}
          </div>
        </div>

        <div className="p-6 space-y-6">
          {w ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <TimeBox label="Waktu Mulai" value={w.validFrom ? dayTime(w.validFrom) : "-"} />
              <TimeBox label="Waktu Berakhir" value={w.validUntil ? dayTime(w.validUntil) : "-"} />
            </div>
          ) : (
            <div className="bg-emerald-50 rounded-lg p-4 border border-emerald-200 text-gray-700">
              Tidak ada peringatan gelombang tinggi dari BMKG untuk {waves.areaName} saat ini
              {waves.warningPeriod?.validUntil ? ` (peringatan BMKG berlaku sampai ${dayTime(waves.warningPeriod.validUntil)})` : ""}.
            </div>
          )}

          {synoptic && (
            <section>
              <h2 className="text-lg font-semibold text-gray-800 mb-3 flex items-center gap-2">
                <Waves className="w-5 h-5 text-primary" aria-hidden /> Kondisi Sinoptik
              </h2>
              <div className="bg-blue-50 rounded-lg p-4 border border-blue-100">
                <p className="text-gray-700 leading-relaxed whitespace-pre-line">{synoptic}</p>
              </div>
            </section>
          )}

          {slots.length > 0 && (
            <section>
              <h2 className="text-lg font-semibold text-gray-800 mb-3 flex items-center gap-2">
                <Clock className="w-5 h-5 text-primary" aria-hidden /> Prakiraan tinggi gelombang
              </h2>
              <ul className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {slots.map((s) => (
                  <li key={s.time} className={`rounded-lg px-3 py-2 ${waveChipClass(s.category, s.height)}`}>
                    <p className="text-xs font-medium opacity-80">{hour(s.time)} WIB</p>
                    <p className="font-bold">{s.height != null ? `${s.height} m` : "-"}{s.category ? ` · ${s.category}` : ""}</p>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {w && (
            <section>
              <h2 className="text-lg font-semibold text-gray-800 mb-3 flex items-center gap-2">
                <AlertTriangle className="w-5 h-5 text-yellow-600" aria-hidden /> Rekomendasi
              </h2>
              <div className="bg-yellow-50 rounded-lg p-4 border border-yellow-100">
                <p className="text-gray-700 leading-relaxed">{WAVE_ADVICE[w.category] ?? WAVE_ADVICE.Sedang}</p>
              </div>
            </section>
          )}

          <p className="text-xs text-gray-500">
            Sumber: BMKG Maritim{waves.station ? ` · ${waves.station}` : ""}{waves.issued ? ` · prakiraan dikeluarkan ${dayTime(waves.issued)}` : ""}.
          </p>
        </div>
      </div>
    </MainLayout>
  )
}

function TimeBox({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-gray-50 rounded-lg p-4 border border-gray-200">
      <div className="flex items-center gap-2 text-gray-600 mb-2">
        <Clock className="w-5 h-5" aria-hidden />
        <span className="text-sm font-medium">{label}</span>
      </div>
      <p className="text-lg font-semibold text-gray-800">{value}</p>
    </div>
  )
}
