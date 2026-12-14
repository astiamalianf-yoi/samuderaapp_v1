/**
 * Warning message wording, agreed 23 Nov 2026 (Development/Warning Strategy Matrix.docx, table 3,
 * "Proposed wording" columns, rows 1–15; based on the literature review on warning messages).
 *
 * One builder for the app card and the WhatsApp group message, so both say the same thing.
 * The SAME FILE is kept in disaster-backend/src/lib/warning-message.ts: change both together.
 *
 * Layout: three blocks (status/source/time; what is happening, impact, actions; closing lines).
 * Lines may hold **bold** parts; the WhatsApp text has them removed (no *bold* markup).
 *
 * Rules (Warning Strategy Matrix Update, BMKG input table and "Final-card wording when hazards meet",
 * H1–H19, agreed 8 Dec 2026):
 * - Three hazards: angin kencang (fishermen's sign, BMKG village wind, BMKG Maritim sea wind, a BMKG
 *   warning naming angin), gelombang tinggi (BMKG high-wave warning, BMKG Maritim wave forecast) and
 *   hujan lebat & petir (BMKG warning, bad-weather forecast). Each hazard takes its highest source.
 * - Heading: only the hazards at the final level, angin -> gelombang -> hujan & petir, at most two;
 *   the others go in a "Juga: …" line. One BMKG warning naming several hazards counts once.
 * - Heading words: LIK sign only -> "TANDA ANGIN KENCANG"; LIK + official BMKG warning -> "ANGIN KENCANG";
 *   with a BMKG forecast of strong wind -> "ANGIN KENCANG (±N km/jam)"; sea wind "… DI LAUT (±N km/jam,
 *   hembusan N knot)"; waves "GELOMBANG TINGGI (2,5–4 m)" (warning) or "GELOMBANG TINGGI (±2,8 m)" (forecast).
 * - Source: "tanda angin kencang dari N nelayan Lampuuk" (8 Dec 2026: fishermen always report strong-wind signs);
 *   "(tanda alam terpercaya)" only for a high-trust sign; nothing for a low-trust sign.
 * - Actions by level: WASPADA = adjust; SIAGA = delay the trip / go back; BAHAYA = do not go out,
 *   plus the Kejadian (help + GPS) line. Inaction strategies get the same actions as a ✅ checklist
 *   with a "why" line.
 * - Fishermen's sign first: "Peringatan/Prakiraan BMKG sejalan dengan tanda alam nelayan."
 */
export type MsgLevel = "NORMAL" | "WASPADA" | "SIAGA" | "EKSTREM";

export interface WarningMessageInput {
	/** Display name, e.g. "Pantai Lampuuk". */
	beach: string;
	/** Final level shown on the card (LIK fused with BMKG). */
	final: MsgLevel;
	/** Fishermen's warning, when one is active. */
	lik?: {
		/** The level of the strategy message (personal or community). */
		level: MsgLevel;
		/** Signs in the codebook wording, joined with "; ". */
		signs: string;
		reporters: number;
		highTrust: boolean;
		inaction: boolean;
		startedAt: number;
		endsAt?: number | null;
	} | null;
	bmkg: {
		/** Official BMKG warning (nowcast/CAP) that covers the beach. */
		official?: { event: string; expires?: number | null; effective?: number | null; sent?: number | null } | null;
		/** BMKG level from the forecast alone (wind / weather), without the official warning. */
		forecastLevel: MsgLevel;
		windKmh?: number | null;
		weather?: string | null;
		/** Forecast time window with bad weather (BMKG 3-hourly slots), e.g. 08.00–15.00. */
		period?: { start: number; end: number } | null;
		/** BMKG Maritim for the beach's sea area: sea wind, waves, and the high-wave warning when it is in force. */
		marine?: MarineInput | null;
	};
	channel: "app" | "wa";
	/** Registered fisherman with his own strategy (app card only): "Untuk Anda". */
	personal?: boolean;
	/** Kept for callers; the message itself has no update time (the card footer shows it). */
	now?: number;
	/** WhatsApp report link (wa.me/…?text=%21lapor) and the Kejadian page URL. */
	reportUrl?: string | null;
	kejadianUrl?: string | null;
	/** WhatsApp help link (wa.me/…?text=%21tolong); by default the report link with !tolong. */
	tolongUrl?: string | null;
}

/** BMKG Maritim values for the final card (perairan/{code}.json and wave-warning.json). */
export interface MarineInput {
	areaName: string;
	windKt?: number | null;
	gustKt?: number | null;
	waveHeight?: number | null;
	waveCategory?: string | null;
	/** BMKG's high-wave warning for the sea area, only while it is in force. */
	warning?: { category: string; validUntil?: number | null } | null;
}

// ---------- BMKG Maritim levels (BMKG input table, agreed 8 Dec 2026): 0 AMAN, 1 WASPADA, 2 SIAGA
/** Sea wind: 16–24 knot or gusts 25–33 -> WASPADA; >= 25 knot or gusts >= 34 -> SIAGA (same as 30/46 km/jam on land). */
export function seaWindLevel(kt?: number | null, gust?: number | null): number {
	const k = kt ?? 0;
	const g = gust ?? 0;
	if (k >= 25 || g >= 34) return 2;
	if (k >= 16 || g >= 25) return 1;
	return 0;
}
/** Wave forecast: 1.25–2.5 m (Sedang) -> WASPADA; >= 2.5 m (Tinggi and above) -> SIAGA. */
export const waveForecastLevel = (h?: number | null) => (h == null ? 0 : h >= 2.5 ? 2 : h >= 1.25 ? 1 : 0);
/** High-wave warning: Sedang -> WASPADA; Tinggi, Sangat Tinggi, Ekstrem -> SIAGA. */
export function waveWarningLevel(category?: string | null): number {
	const c = (category ?? "").toLowerCase();
	if (!c) return 0;
	return c === "sedang" ? 1 : 2;
}
/** BMKG Maritim level for the beach, and whether it comes from a high-wave warning at SIAGA (counts as an official warning for BAHAYA). */
export function marineLevel(m?: MarineInput | null): { level: number; officialWarning: boolean } {
	if (!m) return { level: 0, officialWarning: false };
	const ww = waveWarningLevel(m.warning?.category);
	return { level: Math.max(seaWindLevel(m.windKt, m.gustKt), waveForecastLevel(m.waveHeight), ww), officialWarning: ww >= 2 };
}
/** Is BMKG's high-wave warning in force now? (BMKG lists it for 3 days: valid_from … valid_until.) */
export const waveWarningActive = (w: { validFrom?: number | null; validUntil?: number | null } | null | undefined, now = Date.now()) =>
	!!w && (w.validUntil == null || w.validUntil > now) && (w.validFrom == null || w.validFrom <= now);

export const WAVE_RANGE: Record<string, string> = {
	Sedang: "1,25–2,5 m", Tinggi: "2,5–4 m", "Sangat Tinggi": "4–6 m", Ekstrem: "lebih dari 6 m", "Sangat Ekstrem": "lebih dari 9 m",
};

const RANK: Record<MsgLevel, number> = { NORMAL: 0, WASPADA: 1, SIAGA: 2, EKSTREM: 3 };
const HEAD: Record<MsgLevel, { emoji: string; label: string }> = {
	NORMAL: { emoji: "🟢", label: "AMAN" },
	WASPADA: { emoji: "🟡", label: "WASPADA" },
	SIAGA: { emoji: "🟠", label: "SIAGA" },
	EKSTREM: { emoji: "🔴", label: "BAHAYA" },
};

export const levelLabel = (l: MsgLevel) => HEAD[l].label;

export const timeWib = (ms?: number | null) =>
	ms ? new Date(ms).toLocaleTimeString("id-ID", { timeZone: "Asia/Jakarta", hour: "2-digit", minute: "2-digit", hour12: false }).replace(":", ".") : "";

/** "10 Des 07.00" (BMKG's high-wave warning lasts up to 3 days). */
export const dateTimeWib = (ms?: number | null) =>
	ms ? `${new Date(ms).toLocaleDateString("id-ID", { timeZone: "Asia/Jakarta", day: "numeric", month: "short" }).replace(".", "")} ${timeWib(ms)}` : "";

/** 1.4 -> "1,4" (Indonesian decimal comma). */
const metres = (h: number) => String(Math.round(h * 10) / 10).replace(".", ",");
const kmh = (kt: number) => Math.round(kt * 1.852);

const shortBeach = (b: string) => b.replace(/^pantai\s+/i, "");
/** Signs inside a sentence (joined with "; "): "Langit mendung namun …; Hujan atau …" -> "langit mendung namun …; hujan atau …". */
const lowerFirst = (s: string) => s.split("; ").map((x) => x.charAt(0).toLowerCase() + x.slice(1)).join("; ");

/** Removes the **bold** markers (WhatsApp text has no bold markup). */
export const plain = (line: string) => line.replace(/\*\*/g, "");

type Src = "nowcast" | "land" | "weather" | "sea" | "wwarn" | "wfc" | "lik";
/** One hazard source on the final card (matrix "Final-card wording when hazards meet"). */
interface Item {
	src: Src;
	/** 0 angin, 1 gelombang, 2 hujan & petir. */
	hazard: 0 | 1 | 2;
	level: number;
	/** Sumber wording. */
	source: string;
	/** Heading alone / heading with another hazard. */
	long: string;
	short: string;
	/** "BMKG …" sentence for Apa yang terjadi (without the full stop). */
	phrase: string;
	/** Short wording for the "Juga: …" line. */
	juga: string;
	/** Impact wording for this hazard (SIAGA/WASPADA lines). */
	impact: string | null;
	/** End of a BMKG warning. */
	end?: number | null;
}

export function buildWarningMessage(p: WarningMessageInput): string[][] {
	const wa = p.channel === "wa";
	// Report in the channel the person is reading: WhatsApp -> wa.me link to the bot; app (registered or not) -> Lapor button.
	const viaWa = wa && !!p.reportUrl;
	const personal = !wa && !!p.personal;
	const lik = p.lik ?? null;
	const official = p.bmkg.official ?? null;
	const marine = p.bmkg.marine ?? null;
	const wind = p.bmkg.windKmh != null ? Math.round(p.bmkg.windKmh) : null;
	const final = p.final;
	const H = HEAD[final];
	const clock = wa ? "🕒 " : "";
	const petir = official ? /petir|kilat/i.test(official.event) : false;
	const short = shortBeach(p.beach);
	const fcWin = p.bmkg.period?.start && p.bmkg.period?.end ? ` pada ${timeWib(p.bmkg.period.start)}–${timeWib(p.bmkg.period.end)} WIB` : "";

	// ---------- AMAN (row 1)
	if (final === "NORMAL" && !lik) {
		const parts = [
			wind != null ? `angin ±${wind} km/jam` : null,
			marine?.waveHeight != null ? `gelombang ±${metres(marine.waveHeight)} m` : null,
		].filter(Boolean);
		const fc = parts.length ? `Prakiraan BMKG: ${parts.join(", ")}.` : "Prakiraan BMKG: tidak ada cuaca buruk.";
		return [
			["**STATUS LAUT HARI INI**", `Lokasi: ${p.beach}`, `${H.emoji} **${H.label}**`, "Tidak ada peringatan dari nelayan maupun BMKG saat ini.", fc],
			[`${personal ? "**Untuk Anda:** boleh" : "Boleh"} melaut. Cuaca bisa berubah, cek kembali sebelum berangkat, bawa pelampung dan amati tanda alam.`],
			[viaWa ? `Lihat tanda bahaya? Lapor lewat WhatsApp: ${p.reportUrl}` : "Lihat tanda bahaya? Tekan **Lapor**.",
				...(!wa && !personal ? ["Daftar agar dapat peringatan khusus untuk Anda."] : [])],
		];
	}

	// ---------- Hazard sources (BMKG input table)
	const items: Item[] = [];
	if (official) {
		const angin = /angin/i.test(official.event);
		items.push({
			src: "nowcast", hazard: angin ? 0 : 2, level: 2, source: "peringatan dini BMKG (resmi)",
			long: angin ? "ANGIN KENCANG" : official.event.toUpperCase(), short: angin ? "ANGIN KENCANG" : official.event.toUpperCase(),
			phrase: `BMKG memperingatkan ${official.event.toLowerCase()} di wilayah ${p.beach}`, juga: official.event.toLowerCase(),
			impact: null, end: official.expires ?? null,
		});
	}
	const fcLevel = RANK[p.bmkg.forecastLevel] >= RANK.SIAGA ? 2 : p.bmkg.forecastLevel === "WASPADA" ? 1 : 0;
	if (fcLevel) {
		if (fcLevel === 2 || (wind != null && wind >= 30)) {
			const s = fcLevel === 2;
			const w = wind != null ? ` (±${wind} km/jam)` : "";
			items.push({
				src: "land", hazard: 0, level: fcLevel, source: "prakiraan BMKG",
				long: `${s ? "ANGIN KENCANG" : "ANGIN CUKUP KENCANG"}${w}`, short: s ? "ANGIN KENCANG" : "ANGIN CUKUP KENCANG",
				phrase: `BMKG memperkirakan angin${wind != null ? ` ±${wind} km/jam` : " kencang"} di ${short}${fcWin}`,
				juga: `angin ${s ? "kencang" : "cukup kencang"}${w}`, // no level word (10 Dec 2026)
				impact: `angin${wind != null ? ` ±${wind} km/jam` : " kencang"}`,
			});
		} else {
			items.push({
				src: "weather", hazard: 2, level: 1, source: "prakiraan BMKG", long: "CUACA KURANG BAIK", short: "CUACA KURANG BAIK",
				phrase: `BMKG memperkirakan ${(p.bmkg.weather ?? "cuaca kurang baik").toLowerCase()} di ${short}${fcWin}`, juga: "cuaca kurang baik", impact: null,
			});
		}
	}
	if (marine) {
		const sw = seaWindLevel(marine.windKt, marine.gustKt);
		if (sw) {
			const s = sw === 2;
			const km = marine.windKt != null ? kmh(marine.windKt) : null;
			const gust = marine.gustKt != null ? `hembusan ${Math.round(marine.gustKt)} knot` : "";
			const inner = [km != null ? `±${km} km/jam` : "", gust].filter(Boolean).join(", ");
			items.push({
				src: "sea", hazard: 0, level: sw, source: "prakiraan BMKG Maritim",
				long: `${s ? "ANGIN KENCANG" : "ANGIN CUKUP KENCANG"} DI LAUT${inner ? ` (${inner})` : ""}`, short: `${s ? "ANGIN KENCANG" : "ANGIN CUKUP KENCANG"} DI LAUT`,
				phrase: `BMKG Maritim memperkirakan angin${km != null ? ` ±${km} km/jam` : " kencang"}${gust ? ` (${gust})` : ""} di ${marine.areaName}${fcWin}`,
				juga: `angin ${s ? "kencang" : "cukup kencang"} di laut${km != null ? ` (±${km} km/jam)` : ""}`,
				impact: `angin${km != null ? ` ±${km} km/jam` : " kencang"}`,
			});
		}
		const ww = waveWarningLevel(marine.warning?.category);
		if (ww && marine.warning) {
			const cat = marine.warning.category;
			const range = WAVE_RANGE[cat] ?? cat.toLowerCase();
			const until = marine.warning.validUntil ? ` sampai ${dateTimeWib(marine.warning.validUntil)} WIB` : "";
			items.push({
				src: "wwarn", hazard: 1, level: ww, source: "peringatan gelombang tinggi BMKG",
				long: `GELOMBANG ${cat.toUpperCase()} (${range})`, short: `GELOMBANG ${cat.toUpperCase()}`,
				phrase: `BMKG memperingatkan gelombang ${range} di ${marine.areaName}${until}`,
				juga: `gelombang ${cat.toLowerCase()} (${range})`, // no level word (10 Dec 2026)
				impact: `gelombang ${range}`, end: marine.warning.validUntil ?? null,
			});
		}
		const wf = waveForecastLevel(marine.waveHeight);
		if (wf && marine.waveHeight != null) {
			const big = ["Sangat Tinggi", "Ekstrem", "Sangat Ekstrem"].includes(marine.waveCategory ?? "");
			const name = wf === 2 ? (big ? marine.waveCategory! : "Tinggi") : "Sedang";
			const h = `±${metres(marine.waveHeight)} m`;
			items.push({
				src: "wfc", hazard: 1, level: wf, source: "prakiraan BMKG Maritim",
				long: `GELOMBANG ${name.toUpperCase()} (${h})`, short: `GELOMBANG ${name.toUpperCase()}`,
				phrase: `BMKG Maritim memperkirakan gelombang ${h} di ${marine.areaName}${fcWin}`,
				juga: `gelombang ${name.toLowerCase()} (${h})`, impact: `gelombang ${h}`,
			});
		}
	}

	// The highest BMKG source of each hazard (a warning before a forecast at the same level; the village
	// forecast before the sea forecast, as the card has always shown).
	const ORDER: Src[] = ["nowcast", "wwarn", "land", "weather", "sea", "wfc"];
	const top = (hz: number): Item | null => items.filter((i) => i.hazard === hz).sort((a, b) => b.level - a.level || ORDER.indexOf(a.src) - ORDER.indexOf(b.src))[0] ?? null;
	let bmkgAngin = top(0);
	let hujan = top(2);
	// With fishermen's signs, a WASPADA village forecast (wind or bad weather) goes with their sign
	// (cards 16–19: "Prakiraan BMKG sejalan dengan tanda alam nelayan: …").
	const landW = lik ? items.find((i) => (i.src === "land" || i.src === "weather") && i.level === 1) ?? null : null;
	if (landW && landW.src === "weather" && hujan === landW) hujan = null;
	if (landW && (!bmkgAngin || bmkgAngin.level < 1 || (bmkgAngin.level === 1 && bmkgAngin.src !== "land"))) bmkgAngin = bmkgAngin && bmkgAngin.level > 1 ? bmkgAngin : landW;

	const likLevel = lik ? Math.min(2, Math.max(1, RANK[lik.level])) : 0;
	const likItem: Item | null = lik ? {
		src: "lik", hazard: 0, level: likLevel, source: "", long: "TANDA ANGIN KENCANG", short: "ANGIN KENCANG",
		phrase: "", juga: `nelayan melihat ${lowerFirst(lik.signs)} (tanda angin kencang)`, impact: null,
	} : null;
	// Angin: BMKG leads unless the fishermen's sign is at least as high and BMKG has only a WASPADA forecast.
	const anginLead = bmkgAngin && (!likItem || bmkgAngin.level === 2 || bmkgAngin.level > likItem.level) ? bmkgAngin : likItem;
	const anginLevel = Math.max(bmkgAngin?.level ?? 0, likItem?.level ?? 0);
	/** Fishermen's sign and BMKG on the same hazard (angin). */
	const sejalan = !!likItem && !!bmkgAngin && bmkgAngin.level > 0;
	const hazards = [
		anginLead ? { lead: anginLead, level: anginLevel } : null,
		top(1) ? { lead: top(1)!, level: top(1)!.level } : null,
		hujan ? { lead: hujan, level: hujan.level } : null,
	].filter((h): h is { lead: Item; level: number } => !!h && h.level > 0);

	const headLevel = final === "EKSTREM" ? 2 : RANK[final];
	let head = hazards.filter((h) => h.level === headLevel);
	if (!head.length) head = hazards.filter((h) => h.level === Math.max(0, ...hazards.map((x) => x.level)));
	const shown = head.slice(0, 2);
	const rest = hazards.filter((h) => !shown.includes(h));
	const leads = shown.map((h) => h.lead);
	const likLeads = !!likItem && leads.includes(likItem);

	// ---------- Heading, source, time
	let hazard: string;
	if (shown.length === 1) hazard = shown[0]!.lead.long;
	else if (shown.length === 2) hazard = `${shown[0]!.lead.short}${shown[1]!.lead.short.includes(" DAN ") ? ", " : " DAN "}${shown[1]!.lead.short}`;
	else hazard = "CUACA KURANG BAIK";

	const nel = lik ? `tanda angin kencang dari ${lik.reporters} nelayan ${short}${lik.highTrust ? " (tanda alam terpercaya)" : ""}` : "";
	// BMKG sources of the hazards in the heading (and a BMKG source on the fishermen's hazard) come first,
	// then the fishermen, then BMKG sources of the hazards in "Juga" (H14–H19).
	const pre: string[] = [];
	for (const h of shown) {
		if (h.lead !== likItem) pre.push(h.lead.source);
		else if (bmkgAngin && bmkgAngin.level > 0) pre.push(bmkgAngin.source);
	}
	const post = rest.map((h) => (h.lead === likItem ? (bmkgAngin && bmkgAngin.level > 0 ? bmkgAngin.source : "") : h.lead.source)).filter(Boolean);
	const uniq = (xs: string[]) => xs.filter((x, i) => xs.indexOf(x) === i);
	const sources = uniq([...pre, ...(nel ? [nel] : []), ...post]);
	let source = sources.join(" + ");
	if (!lik && sources.length === 1 && sources[0] === "prakiraan BMKG") source = "prakiraan BMKG (belum ada laporan dari nelayan)";

	// End of the warning. BMKG warnings at SIAGA (nowcast, high wave Tinggi+) set it while they are active,
	// as before for the nowcast (agreed 24 Nov 2026); with a BMKG forecast and fishermen's signs, the end of
	// the forecast window (cards 6/9/11/14 and 16–19).
	const warnItems = items.filter((i) => (i.src === "nowcast" || i.src === "wwarn") && i.level === 2 && i.end);
	const officialEnd = Math.max(0, ...warnItems.map((i) => i.end ?? 0));
	// Without fishermen's signs a forecast card lasts to the end of the forecast window (card 20: "tunda melaut sampai 15.00 WIB").
	// With a BMKG warning in force, only a forecast at SIAGA may set a later end: a WASPADA forecast (light rain
	// 20.00–02.00) must not stretch "tunda melaut" past the warning's own "berlaku sampai" (14 Dec 2026, Ulee Lheue 19.55).
	const fcItems = items.filter((i) => i.src === "land" || i.src === "weather" || i.src === "sea" || i.src === "wfc");
	const fcSetsEnd = fcItems.length > 0 && ((!official && warnItems.length === 0) || fcItems.some((i) => i.level === 2));
	const fcEnd = fcSetsEnd ? p.bmkg.period?.end ?? 0 : 0;
	const end = (officialEnd && lik ? officialEnd : Math.max(lik?.endsAt ?? 0, official?.expires ?? 0, officialEnd, fcEnd)) || null;
	const endIsWave = !!end && warnItems.some((i) => i.src === "wwarn" && i.end === end) && !(official?.expires === end);
	const endText = end ? (endIsWave ? dateTimeWib(end) : timeWib(end)) : "";
	const wwarnItem = items.find((i) => i.src === "wwarn") ?? null;

	let time: string;
	if (lik) time = `Mulai ${timeWib(lik.startedAt)}${end ? ` · berlaku sampai ${endText} WIB` : ""}`;
	else if (official) {
		// BMKG's own issue time (CAP <sent>), not the start time: BMKG often lists a warning 25–45 minutes
		// after issuing it (7 Dec 2026: issued 12.35, start 12.45, listed 13.20), so "Mulai 12.45" read as
		// if it had just started. Without a sent time (older stored warnings), the start time is shown.
		const from = official.sent ? `Dikeluarkan BMKG ${timeWib(official.sent)}` : official.effective ? `Mulai ${timeWib(official.effective)}` : "";
		time = `${from ? `${from} · b` : "B"}erlaku sampai ${timeWib(official.expires)} WIB`;
	} else if (wwarnItem && leads.includes(wwarnItem) && wwarnItem.end) time = `Berlaku sampai ${dateTimeWib(wwarnItem.end)} WIB`;
	else {
		const pr = p.bmkg.period;
		time = pr?.start && pr?.end ? `Prakiraan ${timeWib(pr.start)}–${timeWib(pr.end)} WIB` : "Prakiraan BMKG saat ini";
	}

	const block1 = ["**STATUS LAUT HARI INI**", `Lokasi: ${p.beach}`, `${H.emoji} **${H.label} · ${hazard}**`, `Sumber: ${source}`, `${clock}${time}`];

	// ---------- What is happening
	/** "BMKG memperkirakan A … dan memperingatkan B …" for two BMKG sentences (H9, H11, H12). */
	const joinBmkg = (ps: string[]) => ps.reduce((acc, x) => {
		if (!acc) return x;
		const verb = (t: string) => /^BMKG (memperkirakan|memperingatkan) /.exec(t)?.[0] ?? null;
		const v = verb(x);
		if (!v || !verb(acc)) return `${acc}. ${x}`;
		return acc.startsWith(v) ? `${acc} dan ${x.slice(v.length)}` : `${acc} dan ${x.slice(5)}`;
	}, "");
	const block2: string[] = [];
	const bmkgHead = leads.filter((l) => l !== likItem).map((l) => l.phrase);
	const juga = rest.map((h) => h.lead.juga);
	const jugaLine = juga.length ? ` Juga: ${juga.join("; ")}.` : "";
	if (!likLeads && bmkgHead.length) {
		const word = bmkgAngin && (bmkgAngin.src === "nowcast") ? "Peringatan" : "Prakiraan";
		const withLik = lik && sejalan && anginLead !== likItem && leads.includes(anginLead!);
		block2.push(`**Apa yang terjadi:** ${joinBmkg(bmkgHead)}.${withLik ? ` ${word} BMKG sejalan dengan tanda alam nelayan.` : ""}${jugaLine}`);
		if (withLik) block2.push(`Nelayan juga melihat ${lowerFirst(lik!.signs)}.`);
	} else if (lik) {
		const others = bmkgHead.length ? ` ${joinBmkg(bmkgHead)}.` : "";
		block2.push(`**Apa yang terjadi:** nelayan melihat ${lowerFirst(lik.signs)}, tanda alam yang biasanya muncul sebelum angin kencang.${others}`);
		if (bmkgAngin && bmkgAngin.level > 0 && anginLead === likItem) {
			// cards 16–19: the BMKG forecast and the fishermen's signs together
			let what: string;
			if (bmkgAngin.src === "land") what = `angin ±${wind} km/jam${fcWin}`;
			else if (bmkgAngin.src === "weather") what = `${(p.bmkg.weather ?? "cuaca kurang baik").toLowerCase()}${fcWin}`;
			else what = bmkgAngin.phrase.replace(/^BMKG Maritim memperkirakan /, "");
			block2.push(`Prakiraan BMKG${bmkgAngin.src === "sea" ? " Maritim" : ""} sejalan dengan tanda alam nelayan: ${what}.${jugaLine}`);
		} else if (!items.length) block2.push("BMKG: tidak ada peringatan.");
		else if (jugaLine) block2.push(jugaLine.trim());
	}

	// ---------- Impact
	const anginHead = shown.find((h) => h.lead.hazard === 0)?.lead ?? null;
	const waveHead = shown.find((h) => h.lead.hazard === 1)?.lead ?? null;
	const nowcastHead = leads.some((l) => l.src === "nowcast");
	let impact: string;
	if (final === "EKSTREM") impact = `angin kencang dan ombak tinggi sangat berbahaya untuk perahu kecil${petir ? "; petir berbahaya di laut terbuka" : ""}.`;
	else if (final === "SIAGA") {
		if (waveHead) {
			const a = anginHead ? (anginHead.impact ?? "angin kencang") : null;
			impact = `${[a, waveHead.impact].filter(Boolean).join(" dan ")} berbahaya untuk perahu kecil${petir && nowcastHead ? "; petir berbahaya di laut terbuka" : ""}.`;
		} else if (nowcastHead) impact = `angin kencang dan ombak tinggi berbahaya untuk perahu kecil${petir ? "; petir berbahaya di laut terbuka" : ""}.`; else if (anginHead && anginHead.impact) impact = `${anginHead.impact} dan ombak tinggi berbahaya untuk perahu kecil.`;
		else impact = "angin kencang diperkirakan datang, berbahaya untuk perahu kecil.";
	} else if (likLeads && waveHead) {
		// H20 (8 Dec 2026): fishermen WASPADA + BMKG waves Sedang (1,25–2,5 m), Asti's wording.
		impact = "angin kencang diperkirakan datang dan kapal nelayan serta kapal tongkang perlu waspada terhadap gelombang sedang.";
	} else if (likLeads) {
		impact = bmkgAngin && bmkgAngin.level === 1 && landW ? "angin kencang diperkirakan datang; ombak lebih tinggi dari biasa, perahu kecil bisa sulit dikendalikan." : "angin kencang diperkirakan datang.";
	} else if (waveHead) {
		const a = anginHead?.impact ?? null;
		impact = `${[a, waveHead.impact].filter(Boolean).join(" dan ")} berisiko untuk perahu kecil, perahu bisa sulit dikendalikan.`;
	} else impact = "ombak lebih tinggi dari biasa, perahu kecil bisa sulit dikendalikan.";
	block2.push(`**Dampak untuk perahu:** ${impact}`);

	// ---------- Actions
	const inaction = !!lik?.inaction;
	const until = end ? `sampai ${endText} WIB` : `selama prakiraan ${waveHead && !anginHead ? "gelombang tinggi" : "angin kencang"} masih berlaku`;
	const tolong = p.tolongUrl ?? (p.reportUrl ? p.reportUrl.replace(/%21lapor\b/i, "%21tolong") : null);
	const kej = wa
		? `Dalam bahaya di laut? Ketik !tolong, lalu kirim lokasi Anda${tolong ? `: ${tolong}` : "."}`
		: `Dalam bahaya di laut? Tekan **Minta bantuan**, lokasi GPS Anda ikut terkirim.`;
	if (final === "WASPADA") {
		const prep = `cek kapal dan mesin, sesuaikan alat tangkap, bawa pelampung${lik ? ", dan amati tanda alam lain" : ", dan amati tanda alam"}.`;
		const sea = "tetap waspada dan amati tanda alam. Bila angin bertambah kencang atau cuaca semakin buruk, segera tarik alat tangkap.";
		if (!inaction) {
			block2.push(personal ? `**Untuk Anda:** sebelum berangkat, ${prep}` : `**Sebelum berangkat:** ${prep}`, `**Di laut:** ${sea}`);
		} else {
			block2.push(
				personal ? "**Untuk Anda – lakukan sekarang, jangan hanya berhati-hati:**" : "**Lakukan sekarang, jangan hanya berhati-hati:**",
				"✅ Sebelum berangkat: cek kapal dan mesin, sesuaikan alat tangkap, bawa pelampung.",
				"✅ Amati tanda alam lain sebelum dan selama melaut.",
				"✅ Di laut: bila angin bertambah kencang atau cuaca semakin buruk, segera tarik alat tangkap.",
				"Persiapan sekarang memudahkan Anda kembali dengan cepat bila angin kencang datang.",
			);
		}
	} else if (final === "SIAGA") {
		if (!inaction) {
			block2.push(`${personal ? "**Untuk Anda:**" : "**Di darat:**"} tunda melaut ${until}. Ikat perahu dan amankan alat tangkap.`,
				"**Di laut:** tarik alat tangkap, segera kembali ke darat.");
		} else {
			block2.push(
				personal ? "**Untuk Anda – lakukan sekarang, jangan hanya berhati-hati:**" : "**Lakukan sekarang, jangan hanya berhati-hati:**",
				`✅ Tunda melaut ${until}. Ikat perahu dan amankan alat tangkap.`,
				"✅ Di laut: tarik alat tangkap, segera kembali ke darat.",
				"Kembali sekarang lebih aman daripada menunggu angin kencang datang di laut.",
			);
		}
	} else {
		if (!inaction) {
			block2.push(`${personal ? "**Untuk Anda:**" : "**Di darat:**"} jangan melaut ${until}. Ikat perahu dengan kuat dan amankan alat tangkap.`,
				"**Di laut:** kembali ke darat SEKARANG. Bila tidak bisa, kabari posisi Anda kepada rekan lainnya.", kej);
		} else {
			block2.push(
				personal ? "**Untuk Anda – Jangan Melaut**" : "**Jangan Melaut**",
				`✅ Jangan melaut ${until}. Ikat perahu dengan kuat dan amankan alat tangkap.`,
				"✅ Di laut: kembali ke darat SEKARANG. Bila tidak bisa, kabari posisi Anda kepada rekan lainnya.",
				`✅ ${kej}`,
				"Di laut terbuka, perahu kecil sulit bertahan saat angin kencang dan ombak tinggi.",
			);
		}
	}

	// ---------- Closing
	const block3: string[] = [];
	if (lik && final === "EKSTREM") block3.push("ℹ️ BAHAYA karena nelayan dan BMKG sama-sama memberi peringatan.");
	else if (lik && RANK[final] > RANK[lik.level]) {
		const why: Record<Src, string> = {
			nowcast: "peringatan resmi BMKG", wwarn: "peringatan gelombang tinggi BMKG", land: "prakiraan angin kencang BMKG",
			weather: "prakiraan BMKG", sea: "prakiraan angin kencang BMKG Maritim", wfc: "prakiraan gelombang tinggi BMKG Maritim", lik: "",
		};
		const by = leads.find((l) => l !== likItem);
		if (by) block3.push(`ℹ️ Level ${H.label} karena ${why[by.src]}.`);
	}
	// "Laporan Anda membantu memastikan tanda ini" only while no BMKG source is at SIAGA.
	const confirm = !!lik && !items.some((i) => i.level >= 2);
	const ask = lik ? "Lihat tanda alam yang sama atau tanda lain?" : "Lihat tanda bahaya?";
	if (viaWa) {
		block3.push(`${ask} Lapor lewat WhatsApp: ${p.reportUrl}`);
		if (confirm) block3.push("Laporan Anda membantu memastikan tanda ini.");
	} else {
		block3.push(`${ask} Tekan **Lapor**.${confirm ? " Laporan Anda membantu memastikan tanda ini." : ""}`);
	}
	// Sent warnings: the fishermen's, the BMKG nowcast and a high-wave warning Tinggi or higher.
	if (lik || official || warnItems.length) block3.push("Pesan AMAN dikirim bila peringatan berakhir.");
	if (wa) block3.push("📱 Detail di aplikasi SAMUDRA.");
	else if (!personal) block3.push("Daftar agar dapat peringatan khusus untuk Anda.");

	return [block1, block2, block3];
}

/** WhatsApp text: blocks separated by an empty line, **bold** as WhatsApp *bold*. */
export const toWhatsAppText = (blocks: string[][]) => blocks.map((b) => b.map(waBold).join("\n")).join("\n\n");

/** **bold** -> WhatsApp *bold*. */
export const waBold = (line: string) => line.replace(/\*\*([^*]+)\*\*/g, "*$1*");

/** One-time WhatsApp message when a WASPADA/SIAGA/BAHAYA warning has ended (row 1); hazard: what was warned. */
export function formatAllClear(beach: string, ended: MsgLevel, endedAt: number, hazard = "angin kencang"): string {
	return [
		"*STATUS LAUT HARI INI*",
		`Lokasi: ${beach}`,
		`🟢 *AMAN - Peringatan ${levelLabel(ended)} ${hazard} sudah berakhir*`,
		"Sumber: SAMUDRA (tidak ada laporan baru) + BMKG",
		`🕒 Berakhir ${timeWib(endedAt)} WIB`,
		"Boleh melaut. Cuaca bisa berubah, tetap amati tanda alam dan laporkan bila melihat tanda bahaya.",
	].join("\n");
}

/** Strategy code -> trust and behaviour (paper matrix). */
export const strategyTraits = (code?: string | null) => ({
	highTrust: code === "STANDARD" || code === "EXTRA_WARNING",
	inaction: code === "EXTRA_WARNING" || code === "MAXIMUM_ALERT",
});
