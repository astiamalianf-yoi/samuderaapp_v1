import { useEffect, useRef, useState } from "react"
import { MapContainer, Marker, Popup, TileLayer } from "react-leaflet"
import L from "leaflet"
import "leaflet/dist/leaflet.css"
import { LocateFixed } from "lucide-react"
import { AppShell } from "../components/layout/AppShell"
import { BEACH_LOCATIONS } from "../constants/observationData"
import { reportService, type BeachStatus, type WaveInfo } from "../services/reportService"
import { dayTime, ktToKmh } from "../components/WaveWarningCard"
import { LEVELS } from "../lib/warning"
import { getSign, warningSignText } from "../constants/signs"
import { useSelectedBeach } from "../hooks/useAppState"
import { useNavigate } from "react-router-dom"
import { buildWarningMessage, plain, strategyTraits } from "../lib/warningMessage"
import type { BeachLocation, RiskLevel } from "../types/api"

/**
 * On the beach itself (checked 14 Nov 2026 against public map coordinates); the earlier values for
 * the Aceh and Bantul beaches lay 2-10 km out at sea.
 */
const BEACH_COORDS: Record<BeachLocation, [number, number]> = {
  pantai_lampuuk: [5.4906, 95.2275],
  pantai_lhoknga: [5.4794, 95.2316],
  pantai_ulee_lheue: [5.5598, 95.2853],
  pantai_kuala_gigieng: [5.6189, 95.4027],
  pantai_lamnga: [5.6155, 95.416],
  pantai_peukan_bada: [5.548, 95.266],
  pantai_lampulo: [5.583, 95.323],
  pantai_leupung: [5.387, 95.256],
  pantai_depok: [-8.0140, 110.2924],
  pantai_samas: [-8.0030, 110.2620],
  pantai_pangandaran: [-7.6961, 108.6536],
  pantai_batu_karas: [-7.7486, 108.4966],
  pantai_bojongsalawe: [-7.7033, 108.5275],
}

const REGIONS = [
  { label: "Yogyakarta", center: [-8.01, 110.28] as [number, number], zoom: 12 },
  // Centre moved east (17 Dec 2026) so Kuala Gigieng and Lamnga (95.40–95.42 E) are in view with Lampuuk.
  { label: "Aceh", center: [5.55, 95.31] as [number, number], zoom: 11 },
  { label: "Jawa Barat", center: [-7.72, 108.57] as [number, number], zoom: 11 },
]

const COLOR: Record<RiskLevel, string> = { NORMAL: "#059669", WASPADA: "#f59e0b", SIAGA: "#ea580c", EKSTREM: "#b91c1c" }

function icon(level: RiskLevel) {
  return L.divIcon({
    html: `<div style="width:40px;height:40px;border-radius:50%;background:${COLOR[level]};border:3px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,.35);display:flex;align-items:center;justify-content:center;color:#fff;font-size:20px;font-weight:900">${level === "NORMAL" ? "✓" : "!"}</div>`,
    iconSize: [40, 40],
    iconAnchor: [20, 20],
    className: "",
  })
}

/**
 * The popup says what the Beranda card says (same builder, community wording): the level with the
 * danger, Sumber and the time line ("Mulai … · berlaku sampai …" or "Prakiraan HH.MM–HH.MM WIB"),
 * then the BMKG forecast as a forecast (not as a warning).
 */
export function popupLines(st: BeachStatus | undefined, label: string): { head: string[]; forecast: string | null } {
  const lik = st?.lik
    ? {
        level: st.lik.level,
        signs: st.lik.codes.map(warningSignText).join("; "),
        reporters: st.lik.reporters ?? 1,
        highTrust: strategyTraits(st.lik.strategy).highTrust,
        inaction: strategyTraits(st.lik.strategy).inaction,
        startedAt: st.lik.triggeredAt,
        endsAt: st.lik.endsAt ?? null,
      }
    : null
  const w = st?.bmkg.warnings[0]
  const blocks = buildWarningMessage({
    beach: label,
    final: st?.level ?? "NORMAL",
    lik,
    bmkg: {
      official: w ? { event: w.event, expires: w.expires, effective: w.effective ?? null, sent: w.sent ?? null } : null,
      forecastLevel: st?.bmkg.forecastLevel ?? (w ? "NORMAL" : st?.bmkg.level ?? "NORMAL"),
      windKmh: st?.bmkg.windSpeed ?? null,
      weather: st?.bmkg.weather ?? null,
      period: st?.bmkg.periodStart && st?.bmkg.periodEnd ? { start: st.bmkg.periodStart, end: st.bmkg.periodEnd } : null,
      marine: st?.bmkg.marine ?? null,
    },
    channel: "app",
  })
  // block 1 without "STATUS LAUT HARI INI" and "Lokasi" (the popup title is the beach)
  const head = blocks[0].slice(2).map(plain).filter((l) => !l.startsWith("Prakiraan BMKG:"))
  const b = st?.bmkg
  // Wind at sea from BMKG Maritim when available (display only, 7 Dec 2026), else the village forecast.
  const sw = st?.waves
  const wind = sw?.windKt != null
    ? `angin laut ±${ktToKmh(sw.windKt)} km/jam${sw.windFrom ? ` dari ${sw.windFrom}` : ""}${sw.gustKt != null ? ` (hembusan ${sw.gustKt} knot)` : ""}`
    : b?.windSpeed != null ? `angin ±${Math.round(b.windSpeed)} km/jam${b.windDirection ? ` dari ${b.windDirection}` : ""}` : null
  const forecast = b && (b.weather || wind)
    ? `Prakiraan BMKG: ${[b.weather, wind, b.temperature != null ? `${b.temperature}°C` : null].filter(Boolean).join(" · ")}`
    : null
  return { head, forecast }
}

/**
 * Wave lines for the popup (7 Dec 2026): height now with its sea area, and BMKG's high-wave warning
 * for that sea area when there is one. Display only.
 */
export function waveLines(w: WaveInfo | null | undefined): { now: string | null; warning: string | null } {
  if (!w) return { now: null, warning: null }
  const now = w.height != null
    ? `Gelombang ±${w.height} m${w.category ? ` (${w.category})` : ""} · ${w.areaName}`
    : null
  const warning = w.warning
    ? `Peringatan gelombang ${w.warning.category}${w.warning.validUntil ? ` s.d. ${dayTime(w.warning.validUntil)}` : ""}`
    : null
  return { now, warning }
}

export function MapPage() {
  const [beach, setBeach] = useSelectedBeach()
  const navigate = useNavigate()
  const [status, setStatus] = useState<BeachStatus[]>([])
  const [me, setMe] = useState<[number, number] | null>(null)
  const mapRef = useRef<L.Map | null>(null)
  const startRegion = BEACH_COORDS[beach][0] > 0 ? REGIONS[1] : REGIONS[0]

  // Same rule as the Beranda card: fishermen's warning and BMKG together (both SIAGA = BAHAYA).
  useEffect(() => {
    const load = () => reportService.getMapStatus().then(setStatus).catch(() => undefined)
    load()
    const id = setInterval(load, 60_000)
    return () => clearInterval(id)
  }, [])

  const locate = () => {
    navigator.geolocation?.getCurrentPosition(
      (p) => {
        const pos: [number, number] = [p.coords.latitude, p.coords.longitude]
        setMe(pos)
        mapRef.current?.flyTo(pos, 13, { duration: 1 })
      },
      () => undefined,
      { enableHighAccuracy: true, timeout: 10000 },
    )
  }

  return (
    <AppShell title="Peta" bleed showWhatsApp={false}>
      <div className="relative" style={{ height: "calc(100dvh - 3.5rem - 4rem - var(--safe-area-inset-bottom) - var(--safe-area-inset-top))" }}>
        <div className="absolute top-3 left-16 right-3 z-[500] flex gap-2">
          {REGIONS.map((r) => (
            <button key={r.label} onClick={() => mapRef.current?.flyTo(r.center, r.zoom, { duration: 1 })}
              className="min-h-11 px-4 rounded-full bg-white shadow font-bold text-base">{r.label}</button>
          ))}
          <button onClick={locate} aria-label="Lokasi saya" className="ml-auto w-11 h-11 rounded-full bg-white shadow flex items-center justify-center">
            <LocateFixed className="w-6 h-6 text-sky-800" />
          </button>
        </div>
        <div className="absolute bottom-3 left-3 z-[500] rounded-xl bg-white/95 shadow p-2 text-sm space-y-1">
          {(Object.keys(COLOR) as RiskLevel[]).map((l) => (
            <p key={l} className="flex items-center gap-2"><span className="w-4 h-4 rounded-full" style={{ background: COLOR[l] }} />{LEVELS[l].label}</p>
          ))}
        </div>
        <MapContainer center={startRegion.center} zoom={startRegion.zoom} ref={mapRef} style={{ height: "100%", width: "100%" }}>
          {/* OpenStreetMap's own tiles: no API key. CARTO's basemaps began to require one (Nov 2026)
              and showed "API KEY REQUIRED" instead of the map. */}
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
            url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
            maxZoom={19}
            // Fewer requests on a slow connection: load tiles when panning stops, keep a ring of
            // tiles around the view, and fade them in only once.
            updateWhenIdle
            keepBuffer={3}
            // CORS requests, so the service worker can keep real (not opaque) copies of the tiles.
            crossOrigin
          />
          {BEACH_LOCATIONS.map((b) => {
            const st = status.find((x) => x.beach === b.value)
            const lvl: RiskLevel = st?.level ?? "NORMAL"
            const { head, forecast } = popupLines(st, b.label)
            const wave = waveLines(st?.waves)
            return (
              <Marker key={b.value} position={BEACH_COORDS[b.value]} icon={icon(lvl)}>
                {/* Room for the region buttons at the top and the legend at the bottom, so the popup title is not hidden (UAT 7.6, 8 Dec 2026). */}
                <Popup autoPanPaddingTopLeft={[12, 76]} autoPanPaddingBottomRight={[12, 24]}>
                  <div className="text-base space-y-1 min-w-[220px]" data-testid="map-popup">
                    <p className="font-bold text-lg">{b.label}</p>
                    <p className="font-extrabold">{head[0]}</p>
                    {head.slice(1).map((l) => <p key={l} className="text-sm">{l}</p>)}
                    {st?.lik && (
                      <p className="text-sm">Tanda alam: {st.lik.codes.map((c) => getSign(c)?.short ?? c).join(", ")}</p>
                    )}
                    {forecast && <p className="text-sm text-gray-700">{forecast}</p>}
                    {wave.now && <p className="text-sm text-gray-700">{wave.now}</p>}
                    {wave.warning && <p className="text-sm font-bold text-orange-700">⚠ {wave.warning}</p>}
                    <button type="button" onClick={() => { setBeach(b.value); navigate("/") }}
                      className="mt-1 text-sm font-bold text-sky-800 underline">Lihat di Beranda</button>
                  </div>
                </Popup>
              </Marker>
            )
          })}
          {me && (
            <Marker position={me} icon={L.divIcon({
              html: '<div style="width:20px;height:20px;border-radius:50%;background:#0ea5e9;border:3px solid #fff;box-shadow:0 0 8px rgba(14,165,233,.6)"></div>',
              iconSize: [20, 20], iconAnchor: [10, 10], className: "" })}>
              <Popup>Lokasi Anda</Popup>
            </Marker>
          )}
        </MapContainer>
      </div>
    </AppShell>
  )
}
