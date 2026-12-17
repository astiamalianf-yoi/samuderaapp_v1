import { redis } from "../lib/redis";
import { getSimWeather, simulatedBmkgData } from "./bmkg-sim";
import { BMKG_CACHE_TTL_SECONDS } from "../config";

export type BmkgData = {
	beach: string;
	weather: string;
	windSpeed: number;
	windDirection: string;
	temperature: number;
	humidity: number;
	weatherCode: number;
	weatherIcon: string;
	description: string;
	isSafe: boolean;
	fetchedAt: number;
	/** Start of the forecast slot these values are for (ms), so the card can say "Prakiraan 16.00 WIB". */
	slotTime?: number | null;
	/** When the current slot is unsafe: the window of consecutive unsafe forecast slots (ms). */
	periodStart?: number | null;
	periodEnd?: number | null;
};

const WIND_UNSAFE_THRESHOLD = 30;

const BMKG_WEATHER_UNSAFE_CODES = new Set([
	60, 61, 63, 65, 66, 67,
	71, 73, 75, 77,
	80, 81, 82, 83, 84, 85, 86,
	95, 96, 99,
]);

// BMKG village (adm4) per beach; keep equal to frontend/src/constants/observationData.ts.
const BEACH_ADM4_CODES: Record<string, string> = {
	pantai_lampuuk: "11.06.02.2023", // Meunasah Mesjid Lampuuk, Lhoknga (was Weuraya)
	pantai_lhoknga: "11.06.02.2001",
	pantai_ulee_lheue: "11.71.03.2002",
	pantai_kuala_gigieng: "11.06.20.2010", // Pantai Kuala Gigieng (added 17 Dec 2026)
	pantai_lamnga: "11.06.09.2013", // Pantai Lamnga (added 17 Dec 2026)
	pantai_peukan_bada: "11.06.08.2009", // Pantai Peukan Bada (added 17 Dec 2026)
	pantai_lampulo: "11.71.02.2010", // Pantai Lampulo (added 17 Dec 2026)
	pantai_leupung: "11.06.22.2004", // Meunasah Mesjid, Leupung (added 17 Dec 2026)
	pantai_depok: "34.02.03.2002",
	pantai_samas: "34.02.02.2003", // Srigading, Sanden (was a village in Kretek)
	pantai_pangandaran: "32.18.09.2004", // Desa Pangandaran, Kec. Pangandaran
	pantai_batu_karas: "32.18.02.2001", // Desa Batukaras, Kec. Cijulang
	pantai_bojongsalawe: "32.18.01.2007", // Desa Karangjaladri, Kec. Parigi
};

const ALLOWED_BEACHES = Object.keys(BEACH_ADM4_CODES) as (keyof typeof BEACH_ADM4_CODES)[];

async function fetchJson<T>(url: string): Promise<T | null> {
	try {
		const res = await fetch(url, {
			headers: { "Accept": "application/json", "User-Agent": "DisasterWarningApp/1.0" },
			signal: AbortSignal.timeout(15000),
		});
		if (!res.ok) return null;
		return (await res.json()) as T;
	} catch {
		return null;
	}
}

export interface BmkgCuacaItem {
	datetime: string;
	t: number;
	weather: number;
	weather_desc: string;
	weather_desc_en: string;
	wd: string;
	ws: number;
	hu: number;
	image: string;
	local_datetime: string;
}

interface BmkgResponse {
	lokasi: {
		provinsi: string;
		kotkab: string;
		kecamatan: string;
		desa: string;
		lon: number;
		lat: number;
	};
	data: Array<{
		lokasi: { desa: string; lon: number; lat: number; type: string };
		cuaca: BmkgCuacaItem[][];
	}>;
}

const SLOT_MS = 3 * 3600_000;
const slotUnsafe = (s: BmkgCuacaItem) => BMKG_WEATHER_UNSAFE_CODES.has(s.weather) || (s.ws ?? 0) >= WIND_UNSAFE_THRESHOLD;
const slotTime = (s: BmkgCuacaItem) => {
	const t = Date.parse(/Z$|[+-]\d\d:?\d\d$/.test(s.datetime) ? s.datetime : `${s.datetime.replace(" ", "T")}Z`);
	return Number.isFinite(t) ? t : null;
};

/**
 * The forecast window shown as "Prakiraan 08.00–15.00 WIB": from the current slot up to the end of the
 * last consecutive unsafe slot (wind >= 30 km/jam or bad weather). Null when the current slot is safe.
 */
export function unsafeWindow(slots: BmkgCuacaItem[]): { start: number; end: number } | null {
	const first = slots[0];
	if (!first || !slotUnsafe(first)) return null;
	const start = slotTime(first);
	if (start == null) return null;
	let i = 0;
	while (slots[i + 1] && slotUnsafe(slots[i + 1]!)) i++;
	const next = slots[i + 1] ? slotTime(slots[i + 1]!) : null;
	const last = slotTime(slots[i]!) ?? start;
	return { start, end: next ?? last + SLOT_MS };
}

function isBeachValid(beach: string): beach is keyof typeof BEACH_ADM4_CODES {
	return beach in BEACH_ADM4_CODES;
}

/**
 * One copy of BMKG's village forecast per beach (7 Dec 2026): the Beranda card and the "Per jam" page
 * both read it, so they always come from the same BMKG update (before, each kept its own copy and
 * they could differ, e.g. humidity 87% on the card and 85% on the page).
 */
async function fetchBmkgRaw(beach: keyof typeof BEACH_ADM4_CODES): Promise<BmkgResponse | null> {
	const cacheKey = `bmkg:raw:${beach}`;
	const cached = await redis.get(cacheKey).catch(() => null);
	if (cached) {
		try {
			return JSON.parse(cached) as BmkgResponse;
		} catch {
			await redis.del(cacheKey).catch(() => undefined);
		}
	}
	const data = await fetchJson<BmkgResponse>(`https://api.bmkg.go.id/publik/prakiraan-cuaca?adm4=${BEACH_ADM4_CODES[beach]}`);
	if (!data?.data?.length) return null;
	await redis.set(cacheKey, JSON.stringify(data), { EX: BMKG_CACHE_TTL_SECONDS }).catch(() => undefined);
	return data;
}

async function fetchFreshBmkgData(beach: string): Promise<BmkgData | null> {
	if (!isBeachValid(beach)) return null;

	const data = await fetchBmkgRaw(beach);
	if (!data?.data?.length) return null;

	const latestPeriod = data.data[0];
	if (!latestPeriod) return null;
	const cuacaSlots = latestPeriod.cuaca.flat();
	const current = cuacaSlots[0];
	if (!current) return null;
	const period = unsafeWindow(cuacaSlots);

	return {
		beach,
		weather: current.weather_desc ?? "Tidak tersedia",
		windSpeed: current.ws ?? 0,
		windDirection: current.wd ?? "Tidak tersedia",
		temperature: current.t ?? 27,
		humidity: current.hu ?? 0,
		weatherCode: current.weather ?? 0,
		weatherIcon: current.image ?? "",
		description: `${data.lokasi.kecamatan}, ${data.lokasi.kotkab}, ${data.lokasi.provinsi}`,
		isSafe: !BMKG_WEATHER_UNSAFE_CODES.has(current.weather) && (current.ws ?? 0) < WIND_UNSAFE_THRESHOLD,
		fetchedAt: Date.now(),
		slotTime: slotTime(current),
		periodStart: period?.start ?? null,
		periodEnd: period?.end ?? null,
	};
}

export async function getBmkgData(beach: string): Promise<BmkgData | null> {
	if (!isBeachValid(beach)) return null;

	// UAT test switch: a simulated forecast replaces BMKG's for up to one hour.
	const sim = await getSimWeather(beach);
	if (sim) return sim.unavailable ? null : (simulatedBmkgData(beach, sim) as BmkgData);

	// Worked out from the shared copy of BMKG's forecast each time (cheap), so it never differs from "Per jam".
	return fetchFreshBmkgData(beach);
}

export async function getAllBmkgData(): Promise<BmkgData[]> {
	const results = await Promise.all(
		ALLOWED_BEACHES.map((beach) => getBmkgData(beach)),
	);
	return results.filter((r): r is BmkgData => r !== null);
}

export { ALLOWED_BEACHES, isBeachValid };

/**
 * BMKG's full forecast (every time slot) for a beach's village, for the "Per jam" page. The phone
 * cannot call api.bmkg.go.id itself (no CORS for browsers), so it comes through the backend,
 * cached like the current-slot data.
 */
export async function getBmkgForecastSlots(beach: string): Promise<unknown[][] | null> {
	if (!isBeachValid(beach)) return null;
	const json = await fetchBmkgRaw(beach);
	const cuaca = (json?.data?.[0] as { cuaca?: unknown[][] } | undefined)?.cuaca;
	return Array.isArray(cuaca) ? cuaca : null;
}

/**
 * End of the BMKG forecast window with fairly strong wind or bad weather (WASPADA or SIAGA by
 * forecast: wind >= 30 km/h or an unsafe forecast), or 0 when the forecast is calm or unknown.
 * A fishermen's warning lasts at least until then (Warning Strategy Matrix rows 6/9/11/14 and
 * 16–19, agreed 24 Nov 2026).
 */
export async function forecastEndFor(beach: string, now = Date.now()): Promise<number> {
	const fc = await getBmkgData(beach).catch(() => null);
	if (!fc) return 0;
	const raised = (fc.windSpeed ?? 0) >= 30 || fc.isSafe === false;
	return raised && fc.periodEnd && fc.periodEnd > now ? fc.periodEnd : 0;
}
