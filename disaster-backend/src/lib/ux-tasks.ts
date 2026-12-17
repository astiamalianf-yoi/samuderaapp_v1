/**
 * Taps per field task (Paper 4, T0 on 18 Dec 2026): for each fisherman, how many taps, backs and
 * errors it took to finish each of the eight user-manual tasks, and how long.
 *
 * A task is finished at its own record:
 *   FT1 Mendaftar            register_ok           (step log)
 *   FT2 Melapor di aplikasi  report_ok             (step log)
 *   FT-S Dua pertanyaan      followup_ok, both the response and the hazard question (step log)
 *   FT3 !lapor               first wa_command "lapor" of the day        (app_events)
 *   FT4 Membaca peringatan   why_open              (step log)
 *   FT5 !peringatan          first wa_command "peringatan" of the day   (app_events)
 *   FT6 Minta bantuan        help_ok               (step log)
 *   FT7 !tolong              first wa_command "tolong" of the day       (app_events)
 * The taps of a task are those after the previous finished task (in time, so a task done out of
 * order still gets its own taps) up to its own finish. FT2 starts at the first opening of the Lapor
 * page after FT1, so the phone setup in between (home screen, notifications, WhatsApp) is not
 * counted as FT2. A task with no finish record is reported as not finished, without counts.
 * WhatsApp typing is not in the step log: for FT3, FT5 and FT7 the taps are those in the app
 * before he left for WhatsApp.
 */
export type Step = { deviceId: string; fishermanId: string | null; step: string; screen: string; detail: string; atMs: number };
export type WaCommand = { fishermanId: string; ref: string; atMs: number };

export const TASKS = ["FT1", "FT2", "FT-S", "FT3", "FT4", "FT5", "FT6", "FT7"] as const;
export type Task = (typeof TASKS)[number];

export type TaskRow = {
	fishermanId: string; devices: number; task: Task; finished: boolean; startMs: number | null; doneMs: number | null;
	seconds: number | null; taps: number; backs: number; errors: number; screens: number;
};

const ERROR_STEPS = new Set(["form_error", "api_error", "api_offline", "register_invalid", "profile_invalid", "report_empty", "report_error", "report_offline", "followup_error"]);

/** Who each phone belongs to: a phone's steps before registration count for the fisherman it registered. */
export function devicesByFisherman(steps: Step[]): Map<string, Set<string>> {
	const out = new Map<string, Set<string>>();
	for (const s of steps) {
		if (!s.fishermanId) continue;
		(out.get(s.fishermanId) ?? out.set(s.fishermanId, new Set()).get(s.fishermanId)!).add(s.deviceId);
	}
	return out;
}

function finishTimes(own: Step[], wa: WaCommand[]): Map<Task, number> {
	const done = new Map<Task, number>();
	const first = (t: Task, ms: number | undefined) => { if (ms !== undefined && !done.has(t)) done.set(t, ms); };
	first("FT1", own.find((s) => s.step === "register_ok")?.atMs);
	first("FT2", own.find((s) => s.step === "report_ok")?.atMs);
	const resp = own.find((s) => s.step === "followup_ok" && s.detail.startsWith("response:"))?.atMs;
	const haz = own.find((s) => s.step === "followup_ok" && s.detail.startsWith("hazard:"))?.atMs;
	if (resp !== undefined && haz !== undefined) first("FT-S", Math.max(resp, haz));
	first("FT4", own.find((s) => s.step === "why_open")?.atMs);
	first("FT6", own.find((s) => s.step === "help_ok")?.atMs);
	const cmd = (ref: string) => wa.filter((w) => w.ref === ref).map((w) => w.atMs).sort((a, b) => a - b)[0];
	first("FT3", cmd("lapor"));
	first("FT5", cmd("peringatan"));
	first("FT7", cmd("tolong"));
	return done;
}

export function taskRows(steps: Step[], wa: WaCommand[]): TaskRow[] {
	const rows: TaskRow[] = [];
	for (const [fishermanId, devices] of devicesByFisherman(steps)) {
		const own = steps.filter((s) => devices.has(s.deviceId)).sort((a, b) => a.atMs - b.atMs);
		const done = finishTimes(own, wa.filter((w) => w.fishermanId === fishermanId));
		const order = [...done.entries()].sort((a, b) => a[1] - b[1]);
		const dayStart = own[0]?.atMs ?? null;
		for (const task of TASKS) {
			const doneMs = done.get(task) ?? null;
			if (doneMs === null) {
				rows.push({ fishermanId, devices: devices.size, task, finished: false, startMs: null, doneMs: null, seconds: null, taps: 0, backs: 0, errors: 0, screens: 0 });
				continue;
			}
			const before = order.filter(([, ms]) => ms < doneMs).at(-1)?.[1] ?? dayStart ?? doneMs;
			let startMs = before;
			if (task === "FT2") {
				const lapor = own.find((s) => s.step === "screen" && s.screen.startsWith("/lapor") && s.atMs > before && s.atMs <= doneMs);
				if (lapor) startMs = lapor.atMs;
			}
			const inTask = own.filter((s) => (task === "FT2" ? s.atMs >= startMs : s.atMs > startMs) && s.atMs <= doneMs);
			rows.push({
				fishermanId, devices: devices.size, task, finished: true, startMs, doneMs,
				seconds: Math.round((doneMs - startMs) / 1000),
				taps: inTask.filter((s) => s.step === "tap").length,
				backs: inTask.filter((s) => s.step === "back").length,
				errors: inTask.filter((s) => ERROR_STEPS.has(s.step)).length,
				screens: new Set(inTask.filter((s) => s.step === "screen").map((s) => s.screen)).size,
			});
		}
	}
	return rows;
}

const median = (xs: number[]) => {
	if (!xs.length) return null;
	const s = [...xs].sort((a, b) => a - b);
	const m = Math.floor(s.length / 2);
	return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};

/** Per task: how many finished, and the median and range of taps and seconds among those who did. */
export function taskSummary(rows: TaskRow[]) {
	return TASKS.map((task) => {
		const all = rows.filter((r) => r.task === task);
		const ok = all.filter((r) => r.finished);
		const taps = ok.map((r) => r.taps);
		const secs = ok.map((r) => r.seconds ?? 0);
		return {
			task, fishermen: all.length, finished: ok.length,
			taps_median: median(taps), taps_min: taps.length ? Math.min(...taps) : null, taps_max: taps.length ? Math.max(...taps) : null,
			seconds_median: median(secs), backs_total: ok.reduce((a, r) => a + r.backs, 0), errors_total: ok.reduce((a, r) => a + r.errors, 0),
		};
	});
}
