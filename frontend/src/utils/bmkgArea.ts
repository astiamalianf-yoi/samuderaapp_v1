import type { BeachLocation } from "../types/api"

/**
 * Where each beach is, for deciding whether a BMKG nowcast warning (CAP) covers it.
 * A warning covers the beach when one of its CAP polygons contains the beach, or when
 * its text names the beach's kecamatan or kabupaten/kota. A warning that only names the
 * province (e.g. "Aceh") does not count: BMKG lists the affected districts explicitly.
 */
// `province`: a name match also needs the province in the warning text (Parigi also exists in
// Central Sulawesi). Same table as the backend (bmkg-nowcast.ts).
export const BEACH_AREA: Record<BeachLocation, { lat: number; lon: number; names: string[]; province?: string }> = {
  pantai_lampuuk: { lat: 5.4833, lon: 95.2333, names: ["Lhoknga", "Aceh Besar"] },
  pantai_lhoknga: { lat: 5.4667, lon: 95.2333, names: ["Lhoknga", "Aceh Besar"] },
  pantai_ulee_lheue: { lat: 5.5583, lon: 95.3083, names: ["Meuraxa", "Banda Aceh"] },
  // New Aceh beaches (17 Dec 2026): kecamatan only, so a warning for another kecamatan of Aceh Besar or Banda Aceh does not reach them.
  pantai_kuala_gigieng: { lat: 5.6189, lon: 95.4027, names: ["Baitussalam"] },
  pantai_lamnga: { lat: 5.6155, lon: 95.416, names: ["Mesjid Raya", "Masjid Raya"] },
  pantai_peukan_bada: { lat: 5.548, lon: 95.266, names: ["Peukan Bada", "Pekan Bada"] },
  pantai_lampulo: { lat: 5.583, lon: 95.323, names: ["Kuta Alam"] },
  pantai_leupung: { lat: 5.387, lon: 95.256, names: ["Leupung"] },
  pantai_depok: { lat: -8.0167, lon: 110.3167, names: ["Kretek", "Bantul"] },
  pantai_samas: { lat: -8.025, lon: 110.3, names: ["Sanden", "Bantul"] },
  pantai_pangandaran: { lat: -7.6955, lon: 108.653, names: ["Pangandaran"], province: "Jawa Barat" },
  pantai_batu_karas: { lat: -7.7486, lon: 108.4966, names: ["Cijulang", "Pangandaran"], province: "Jawa Barat" },
  pantai_bojongsalawe: { lat: -7.7033, lon: 108.5275, names: ["Parigi", "Pangandaran"], province: "Jawa Barat" },
}

/** CAP polygon text: "lat,lon lat,lon ..." */
export function parseCapPolygon(text: string): [number, number][] {
  return text
    .trim()
    .split(/\s+/)
    .map((pair) => pair.split(",").map(Number) as [number, number])
    .filter((p) => p.length === 2 && p.every(Number.isFinite))
}

/** Ray casting; points are [lat, lon]. */
export function pointInPolygon(lat: number, lon: number, poly: [number, number][]): boolean {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [yi, xi] = poly[i]
    const [yj, xj] = poly[j]
    const crosses = yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-12) + xi
    if (crosses) inside = !inside
  }
  return inside
}

const normalise = (s: string) => s.toLowerCase().replace(/\s+/g, " ")

export function capAppliesToBeach(
  beach: BeachLocation,
  cap: { polygons: string[]; areaDescs: string[]; description: string; headline: string },
): boolean {
  const area = BEACH_AREA[beach]
  for (const p of cap.polygons) {
    const poly = parseCapPolygon(p)
    if (poly.length >= 3 && pointInPolygon(area.lat, area.lon, poly)) return true
  }
  const text = normalise([...cap.areaDescs, cap.description, cap.headline].join(" "))
  if (area.province && !text.includes(normalise(area.province))) return false
  return area.names.some((n) => {
    const name = normalise(n)
    // "Banda Aceh" must not match inside "Aceh Besar" text and vice versa — whole-phrase match.
    return new RegExp(`(^|[^a-z])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z]|$)`).test(text)
  })
}
