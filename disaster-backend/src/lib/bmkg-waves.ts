/**
 * Wave height for a beach from BMKG's public maritime API (maritim.bmkg.go.id/apidoc, 7 Dec 2026):
 * the sea-area forecast (perairan/{code}.json, hourly for day 1, then every 3 hours) and the high-wave
 * warning (wave-warning.json, sea areas at Sedang / Tinggi / Sangat Tinggi / Ekstrem for 3 days).
 * Part of the BMKG level since 8 Dec 2026 (Warning Strategy Matrix Update): sea wind, waves and the
 * high-wave warning (map-status marineInput, warning-message marineLevel); Tinggi+ is sent once (wave-warning-monitor).
 * No key; BMKG updates the files about once a day, so they are kept for 30 minutes.
 */
import { BMKG_MARINE_API_URL } from "../config";
import { getSimMarine, type SimMarine } from "./bmkg-sim";

/** BMKG sea area (perairan) of each beach. */
export const BEACH_SEA_AREA: Record<string, string> = {
	pantai_lampuuk: "P.A.05", // Perairan Aceh Besar - Meulaboh
	pantai_lhoknga: "P.A.05",
	pantai_ulee_lheue: "P.A.04", // Perairan Sabang Banda Aceh
	pantai_kuala_gigieng: "P.A.03", // Perairan Utara Pidie Jaya - Aceh Besar
	pantai_lamnga: "P.A.03", // Perairan Utara Pidie Jaya - Aceh Besar
	pantai_peukan_bada: "P.A.04", // Perairan Sabang Banda Aceh
	pantai_lampulo: "P.A.04", // Perairan Sabang Banda Aceh
	pantai_leupung: "P.A.05", // Perairan Aceh Besar - Meulaboh
	pantai_depok: "P.N.02", // Perairan Bantul
	pantai_samas: "P.N.02",
	pantai_pangandaran: "P.J.12", // Perairan Pangandaran
	pantai_batu_karas: "P.J.12",
	pantai_bojongsalawe: "P.J.12",
};

/** Region of wave-warning.json that covers each sea area prefix. */
const AREA_REGION: Record<string, string> = { "P.A": "Aceh", "P.N": "DI Yogyakarta", "P.J": "DKI & Jawa Barat" };
const regionOf = (area: string) => AREA_REGION[area.split(".").slice(0, 2).join(".")] ?? null;

/** BMKG wave categories, low to high (glosarium: Tenang < 0.5 m … Sangat Ekstrem > 9 m). */
export const WAVE_CATS = ["Tenang", "Rendah", "Sedang", "Tinggi", "Sangat Tinggi", "Ekstrem", "Sangat Ekstrem"] as const;
const WARNING_KEYS: [string, string][] = [["sedang", "Sedang"], ["tinggi", "Tinggi"], ["sangat_tinggi", "Sangat Tinggi"], ["ekstrem", "Ekstrem"]];

export type WaveInfo = {
	area: string; // sea area code, e.g. P.A.05
	areaName: string; // "Perairan Aceh Besar - Meulaboh"
	height: number | null; // metres, for the current forecast slot
	category: string | null; // BMKG wave_cat of that slot
	slotTime: number | null; // ms, start of that slot
	/** Sea wind of that slot (knots): shown in the Angin box, display only (7 Dec 2026, option A). */
	windKt: number | null;
	gustKt: number | null;
	windFrom: string | null;
	issued: number | null; // ms, when BMKG issued the forecast
	station: string | null; // BMKG station that issued it (detail page credit)
	warning: { category: string; validFrom: number | null; validUntil: number | null; synoptic: string | null } | null; // high-wave warning
	/** Every forecast slot (hourly on day 1, then every 3 hours), for the "Per jam" page. */
	slots: { time: number; height: number | null; category: string | null; windKt: number | null; gustKt: number | null; windFrom: string | null }[];
	/** Period of BMKG's high-wave warning for the region, also when this sea area is not on it. */
	warningPeriod: { validFrom: number | null; validUntil: number | null; synoptic: string | null } | null;
};

type Slot = { time: string; wave_height?: number; wave_cat?: string; wind_speed?: number; wind_gust?: number; wind_from?: string };
type Perairan = { code?: string; name?: { id?: string }; issued?: string; [k: string]: unknown };
type Region = { valid_from?: string; valid_until?: string; time_zone?: string; synoptic?: { id?: string }; warning?: Record<string, { code: string }[]> };
type WaveWarning = { regions?: Record<string, Region> };

/** "2026-12-07 03:00 UTC" -> ms. */
export function utcTime(s?: string | null): number | null {
	if (!s) return null;
	const t = Date.parse(s.trim().replace(" UTC", "Z").replace(" ", "T"));
	return Number.isFinite(t) ? t : null;
}

/** "2026-12-07T07:00" in WIB (BMKG's wave warning) -> ms. */
function localTime(s?: string | null, zone = "WIB"): number | null {
	if (!s) return null;
	const off = { WIB: "+07:00", WITA: "+08:00", WIT: "+09:00" }[zone] ?? "+07:00";
	const t = Date.parse(`${s.length === 16 ? `${s}:00` : s}${off}`);
	return Number.isFinite(t) ? t : null;
}

function sortedSlots(p: Perairan) {
	return Object.keys(p).filter((k) => k.startsWith("forecast")).flatMap((k) => (Array.isArray(p[k]) ? (p[k] as Slot[]) : []))
		.map((s) => ({ s, t: utcTime(s.time) })).filter((x): x is { s: Slot; t: number } => x.t !== null).sort((a, b) => a.t - b.t);
}

/** The forecast slot in force now: the latest slot that has started (or the first one, before it starts). */
export function currentSlot(p: Perairan, now = Date.now()): Slot | null {
	const slots = sortedSlots(p);
	if (!slots.length) return null;
	let cur = slots[0]!;
	for (const x of slots) if (x.t <= now) cur = x;
	return cur.s;
}

/** The highest high-wave warning category that names this sea area. */
export function warningFor(ww: WaveWarning | null, area: string): WaveInfo["warning"] {
	let best: WaveInfo["warning"] = null;
	for (const r of Object.values(ww?.regions ?? {})) {
		for (const [key, label] of WARNING_KEYS) {
			if ((r.warning?.[key] ?? []).some((a) => a.code === area)) {
				if (!best || WAVE_CATS.indexOf(label as (typeof WAVE_CATS)[number]) > WAVE_CATS.indexOf(best.category as (typeof WAVE_CATS)[number])) {
					best = { category: label, validFrom: localTime(r.valid_from, r.time_zone), validUntil: localTime(r.valid_until, r.time_zone), synoptic: r.synoptic?.id?.trim() || null };
				}
			}
		}
	}
	return best;
}

/** Validity and synoptic text of the region's high-wave warning (to say "no warning for this area until …"). */
export function periodFor(ww: WaveWarning | null, area: string): WaveInfo["warningPeriod"] {
	const name = regionOf(area);
	const r = name ? ww?.regions?.[name] : undefined;
	if (!r) return null;
	return { validFrom: localTime(r.valid_from, r.time_zone), validUntil: localTime(r.valid_until, r.time_zone), synoptic: r.synoptic?.id?.trim() || null };
}

/**
 * Only a warning in force now is shown (8 Dec 2026): BMKG publishes the next period before it starts
 * (e.g. on 8 Des, 9 Des 07.00 – 12 Des), and the app showed it as current. It stays hidden until it starts.
 */
const started = <T extends { validFrom: number | null; validUntil: number | null } | null>(x: T, now: number): T | null =>
	x && (x.validFrom == null || x.validFrom <= now) && (x.validUntil == null || x.validUntil > now) ? x : null;

export function waveInfo(area: string, p: Perairan | null, ww: WaveWarning | null, now = Date.now()): WaveInfo {
	const slot = p ? currentSlot(p, now) : null;
	return {
		area,
		areaName: p?.name?.id ?? area,
		height: typeof slot?.wave_height === "number" ? slot.wave_height : null,
		category: slot?.wave_cat ?? null,
		slotTime: utcTime(slot?.time),
		windKt: typeof slot?.wind_speed === "number" ? slot.wind_speed : null,
		gustKt: typeof slot?.wind_gust === "number" ? slot.wind_gust : null,
		windFrom: slot?.wind_from ?? null,
		issued: utcTime(p?.issued ?? null),
		station: typeof p?.nama_stasiun === "string" ? p.nama_stasiun : null,
		warning: started(warningFor(ww, area), now),
		slots: p ? sortedSlots(p).map(({ s, t }) => ({
			time: t, height: typeof s.wave_height === "number" ? s.wave_height : null, category: s.wave_cat ?? null,
			windKt: typeof s.wind_speed === "number" ? s.wind_speed : null, gustKt: typeof s.wind_gust === "number" ? s.wind_gust : null, windFrom: s.wind_from ?? null,
		})) : [],
		warningPeriod: started(periodFor(ww, area), now),
	};
}

const cache = new Map<string, { at: number; body: unknown }>();
const TTL_MS = 30 * 60_000;

async function getJson<T>(path: string, now = Date.now()): Promise<T | null> {
	const hit = cache.get(path);
	if (hit && now - hit.at < TTL_MS) return hit.body as T;
	try {
		const res = await fetch(`${BMKG_MARINE_API_URL}/${path}`, { headers: { Accept: "application/json", "User-Agent": "SamudraEWS/1.0" }, signal: AbortSignal.timeout(15000) });
		if (!res.ok) return (hit?.body as T) ?? null;
		const body = (await res.json()) as T;
		cache.set(path, { at: now, body });
		return body;
	} catch {
		return (hit?.body as T) ?? null; // keep the last good copy when BMKG cannot be reached
	}
}

/** Wave height and high-wave warning for a beach (null for a beach without a BMKG sea area). */
export async function getBeachWaves(beach: string, now = Date.now()): Promise<WaveInfo | null> {
	const area = BEACH_SEA_AREA[beach];
	if (!area) return null;
	const [p, ww, sim] = await Promise.all([
		getJson<Perairan>(`perairan/${area}.json`, now), getJson<WaveWarning>("wave-warning.json", now), getSimMarine(beach).catch(() => null),
	]);
	if (!p && !ww && !sim) return null;
	const info = waveInfo(area, p, ww, now);
	return sim ? withSim(info, sim) : info;
}

/** UAT test switch: simulated sea values replace BMKG Maritim's for the current slot (labelled in the station field). */
export function withSim(info: WaveInfo, sim: SimMarine): WaveInfo {
	const out: WaveInfo = { ...info, station: "SIMULASI UAT" };
	if (sim.waveHeight != null) {
		out.height = sim.waveHeight;
		out.category = sim.waveHeight >= 6 ? "Ekstrem" : sim.waveHeight >= 4 ? "Sangat Tinggi" : sim.waveHeight >= 2.5 ? "Tinggi" : sim.waveHeight >= 1.25 ? "Sedang" : sim.waveHeight >= 0.5 ? "Rendah" : "Tenang";
	}
	if (sim.windKt != null) out.windKt = sim.windKt;
	if (sim.gustKt != null) out.gustKt = sim.gustKt;
	if (sim.warning) {
		out.warning = { category: sim.warning, validFrom: sim.startedAt, validUntil: sim.expiresAt, synoptic: "SIMULASI UAT" };
		out.warningPeriod = { validFrom: sim.startedAt, validUntil: sim.expiresAt, synoptic: "SIMULASI UAT" };
	}
	// The current slot of the Per jam list shows the same values.
	if (out.slotTime != null) {
		out.slots = out.slots.map((x) => (x.time === out.slotTime ? { ...x, height: out.height, category: out.category, windKt: out.windKt, gustKt: out.gustKt } : x));
	}
	return out;
}
