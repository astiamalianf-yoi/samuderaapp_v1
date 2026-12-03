import { API_BASE_URL } from "../config"
import type { ProfileAnswers } from "../lib/profile"
import type { BeachLocation } from "../types/api"

export interface PublicFisherman {
  id: string
  phoneLast4: string
  homeBeach: BeachLocation
  profile: ProfileAnswers | null
}

/** Sent unless the server has PROFILE_CLASS_VISIBLE=false: the five tipping points, colours only. */
export interface ProfileView {
  overall: "actionable" | "inaction" | null
  /** "no_location_model": his home beach has no local model yet, so he is treated as Inaction */
  basis?: "random_forest" | "no_location_model" | null
  /** up to five answers that moved his result most (per-fisherman SHAP); up = towards "mendukung" */
  top: { key: string; push: "up" | "down"; contribution?: number }[]
  /** how the colour was decided: P(mendukung) per sign vs the threshold, majority of signs */
  summary?: { base: number | null; answersTotal?: number | null; contributions?: Record<string, number>; mean: number | null; signsUp: number; signsTotal: number; threshold: number; perSign?: { code: string; p: number }[] } | null
  /** all his answers (registration answers raised by his activity) */
  answers: { key: string; value: number; min?: number; max?: number }[]
}

export interface Activity {
  reports_30d: number
  reports_min_3m: number
  signs_12m: string[]
  incidents_total: number
  interaction_incidents: number
  incident_hazards: string[]
  /** Messages logged in the last 30 days per channel (repeats within 5 minutes included). */
  channels_30d?: { app: number; whatsapp: number }
}

/** The two Beranda questions after his own sign report of the last 24 h (app or WhatsApp). */
export interface PendingFollowup {
  reportId: number
  beach: BeachLocation
  signs: string[]
  channel: string
  reportedAt: string
  until: string
  needResponse: boolean
  needHazard: boolean
}

/** Asked to the other fishermen of his home beach after someone else's sign report (neutral: no sign named). */
export interface CrossCheck {
  beach: BeachLocation
  reportId: number
  since: string
  until: string
  reporters: number
}

/** Codebook No. 29 options, in the order of the question. */
export const RESPONSE_OPTIONS: { key: string; label: string }[] = [
  { key: "none", label: "Tidak melakukan apa-apa" },
  { key: "careful", label: "Berhati-hati (amati tanda lain)" },
  { key: "secure_gear", label: "Amankan alat tangkap" },
  { key: "adjust_time", label: "Sesuaikan jadwal melaut" },
  { key: "repair_boat", label: "Perbaiki perahu" },
]

/** The four codebook hazards at sea, plus "masalah_kapal" (boat / gear problem: help only, not a hazard). */
export type IncidentType = "angin_kencang" | "gelombang_ekstrem" | "badai" | "arus_kuat" | "masalah_kapal"

export class RegistrationError extends Error {
  code: string
  constructor(code: string, message: string) {
    super(message)
    this.code = code
  }
}

async function json<T>(res: Response): Promise<T> {
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new RegistrationError(body.error ?? `http_${res.status}`, body.message ?? body.error ?? "Gagal")
  return body as T
}

export const fishermenService = {
  async register(input: { phone: string; homeBeach: BeachLocation; profile: ProfileAnswers; consent: true }) {
    const res = await fetch(`${API_BASE_URL}/api/fishermen/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    })
    return json<{ ok: true; fisherman: PublicFisherman; token: string; created: boolean }>(res)
  },

  /** "Masuk" (30 Nov 2026): a registered number logs in on this phone; his other phones stay logged in. */
  async login(phone: string) {
    const res = await fetch(`${API_BASE_URL}/api/fishermen/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ phone }),
    })
    return json<{ ok: true; fisherman: PublicFisherman; token: string }>(res)
  },

  async update(token: string, patch: { homeBeach?: BeachLocation; profile?: ProfileAnswers }) {
    const res = await fetch(`${API_BASE_URL}/api/fishermen/me`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", "X-Fisherman-Token": token },
      body: JSON.stringify(patch),
    })
    return json<{ ok: true; fisherman: PublicFisherman }>(res)
  },

  /** "Hapus data saya": identity, answers and class history deleted; reports stay anonymous. */
  async deleteMe(token: string) {
    const res = await fetch(`${API_BASE_URL}/api/fishermen/me`, { method: "DELETE", headers: { "X-Fisherman-Token": token } })
    return json<{ ok: true; deleted: true }>(res)
  },

  async me(token: string) {
    const res = await fetch(`${API_BASE_URL}/api/fishermen/me`, { headers: { "X-Fisherman-Token": token } })
    return json<{ ok: true; fisherman: PublicFisherman; activity: Activity; profile_view?: ProfileView }>(res)
  },

  async followup(token: string) {
    const res = await fetch(`${API_BASE_URL}/api/fishermen/me/followup`, { headers: { "X-Fisherman-Token": token } })
    return json<{ ok: true; pending: PendingFollowup | null; all?: PendingFollowup[]; crosscheck?: CrossCheck | null }>(res)
  },

  async answerFollowup(token: string, body: { reportId: number; kind: "response" | "hazard" | "crosscheck"; value: string }) {
    const res = await fetch(`${API_BASE_URL}/api/fishermen/me/followup`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Fisherman-Token": token },
      body: JSON.stringify(body),
    })
    return json<{ ok: true; pending: PendingFollowup | null; all?: PendingFollowup[]; crosscheck?: CrossCheck | null }>(res)
  },

  async reportIncident(token: string, body: {
    beach: BeachLocation; type: IncidentType; needHelp: boolean; lat?: number; lon?: number; contactPhone?: string
    locationStatus?: "not_shared" | "denied" | "unavailable"
  }) {
    const res = await fetch(`${API_BASE_URL}/api/incidents`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Fisherman-Token": token },
      body: JSON.stringify(body),
    })
    return json<{ ok: true; incidentId: string; helpSent: boolean; helpReason: string | null }>(res)
  },
}
