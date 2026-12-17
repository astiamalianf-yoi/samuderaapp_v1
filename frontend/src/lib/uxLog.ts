import { useEffect } from "react"
import { useLocation } from "react-router-dom"
import { API_BASE_URL } from "../config"
import { anonDeviceId } from "./engagement"
import { loadRegistration } from "./registration"

/**
 * Step log of the app (17 Dec 2026, Paper 4 RQ3): which screen a fisherman opens, what he taps,
 * when he goes back, leaves the app, or meets an error, each with the phone's time. It shows where
 * he hesitates or gets stuck during the field tasks. Button labels only: no typed text is sent, and
 * numbers of 4 digits or more are masked (also again on the server). Steps are sent in small
 * batches; when the phone is offline they wait (at most 300) and go with the next batch.
 */
type Step = { step: string; screen: string; detail?: string; at: number }

const MAX_QUEUE = 300
const BATCH = 50
const FLUSH_MS = 4000
const queue: Step[] = []
let timer: ReturnType<typeof setTimeout> | null = null
let sending = false

const SESSION = (() => {
  try {
    return typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `s-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
  } catch {
    return `s-${Date.now().toString(36)}`
  }
})()

const mask = (s: string, n: number) => s.replace(/\s+/g, " ").trim().replace(/\d{4,}/g, "#").slice(0, n)

/** Logs one step; screen is the current page unless given. */
export function uxStep(step: string, detail = "", screen?: string): void {
  if (typeof window === "undefined") return
  queue.push({ step, screen: screen ?? window.location.pathname, detail: detail ? mask(detail, 120) : undefined, at: Date.now() })
  if (queue.length > MAX_QUEUE) queue.splice(0, queue.length - MAX_QUEUE)
  if (queue.length >= BATCH) void flush()
  else if (!timer) timer = setTimeout(() => void flush(), FLUSH_MS)
}

export async function flush(): Promise<void> {
  if (timer) { clearTimeout(timer); timer = null }
  if (sending || !queue.length) return
  const deviceId = anonDeviceId()
  if (!deviceId) { queue.length = 0; return }
  const reg = loadRegistration()
  const batch = queue.splice(0, BATCH)
  sending = true
  try {
    const res = await fetch(`${API_BASE_URL}/api/ux/steps`, {
      method: "POST",
      keepalive: true,
      headers: { "Content-Type": "application/json", ...(reg ? { "X-Fisherman-Token": reg.token } : {}) },
      body: JSON.stringify({ deviceId, session: SESSION, steps: batch }),
    })
    // 4xx: the server will not take these (bad data, daily limit): drop them. 5xx: try again later.
    if (res.status >= 500) queue.unshift(...batch)
  } catch {
    queue.unshift(...batch) // offline: keep them for the next batch
  } finally {
    sending = false
    if (queue.length > MAX_QUEUE) queue.splice(0, queue.length - MAX_QUEUE)
    if (queue.length && !timer) timer = setTimeout(() => void flush(), FLUSH_MS * 3)
  }
}

/** The label of what was tapped: data-ux, aria-label, or its visible text (short). */
function labelOf(el: Element): string {
  const own = el.getAttribute("data-ux") || el.getAttribute("aria-label")
  if (own) return own
  if (el instanceof HTMLInputElement) {
    const lab = el.closest("label")?.textContent || (el.id ? document.querySelector(`label[for="${CSS.escape(el.id)}"]`)?.textContent : "")
    return `${el.type}: ${lab || el.name || ""}`
  }
  return textOf(el) || el.tagName.toLowerCase()
}

/** For tests: the label a tap is logged with. */
export const tapLabel = (el: Element): string => labelOf(el)

/** Visible text with a space between its parts, so a title and its subtitle do not run together. */
function textOf(el: Element): string {
  const parts: string[] = []
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const t = n.nodeValue?.trim()
    if (t) parts.push(t)
  }
  return parts.join(" ")
}

/** Answers that are expected, not a problem for him: the BMKG simulator exists only on staging. */
const EXPECTED = (path: string, status: number) => status === 404 && path.startsWith("/api/bmkg/sim/")

let installed = false
const TAPPABLE = "button, a, [role=button], [role=tab], [role=radio], [role=checkbox], summary, input[type=checkbox], input[type=radio], input[type=submit]"

/** Installs the page-wide listeners once: taps, back, leaving and returning to the app, failed requests. */
function install(): void {
  if (installed || typeof window === "undefined") return
  installed = true
  // Opened from the home-screen icon or in the browser (Persiapan HP: "Pasang SAMUDRA di layar utama").
  const standalone = window.matchMedia?.("(display-mode: standalone)")?.matches || (navigator as Navigator & { standalone?: boolean }).standalone === true
  uxStep("app_open", standalone ? "installed" : "browser")
  document.addEventListener("click", (e) => {
    const el = (e.target as Element | null)?.closest?.(TAPPABLE)
    if (!el) return
    const href = el instanceof HTMLAnchorElement ? el.getAttribute("href") ?? "" : ""
    uxStep("tap", `${mask(labelOf(el), 60)}${href && !/^https?:/i.test(href) ? ` → ${href}` : href ? " → link" : ""}`)
  }, { capture: true, passive: true })
  window.addEventListener("popstate", () => uxStep("back"))
  document.addEventListener("visibilitychange", () => {
    uxStep(document.visibilityState === "hidden" ? "app_hidden" : "app_visible")
    if (document.visibilityState === "hidden") void flush()
  })
  window.addEventListener("pagehide", () => void flush())
  // Requests to SAMUDRA's own API that fail: which call and its status, never its contents.
  const origFetch = window.fetch.bind(window)
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url
    const ours = url.startsWith(API_BASE_URL) && !url.includes("/api/ux/steps")
    const path = ours ? url.slice(API_BASE_URL.length).split("?")[0]!.replace(/\/[0-9a-f-]{8,}(?=\/|$)/gi, "/:id") : ""
    try {
      const res = await origFetch(input, init)
      if (ours && res.status >= 400 && !EXPECTED(path, res.status)) uxStep("api_error", `${(init?.method ?? "GET").toUpperCase()} ${path} ${res.status}`)
      return res
    } catch (err) {
      if (ours) uxStep("api_offline", `${(init?.method ?? "GET").toUpperCase()} ${path}`)
      throw err
    }
  }
}

/** Mount once inside the router: logs every screen opened, and installs the page-wide listeners. */
export function useUxLog(): void {
  const loc = useLocation()
  useEffect(() => { install() }, [])
  useEffect(() => { uxStep("screen", "", loc.pathname) }, [loc.pathname])
}

/** Logs a message shown to him on a form (validation or failure), each time it appears. */
export function useUxError(where: string, message: string | null | undefined): void {
  useEffect(() => {
    if (message) uxStep("form_error", `${where}: ${message}`)
  }, [where, message])
}
