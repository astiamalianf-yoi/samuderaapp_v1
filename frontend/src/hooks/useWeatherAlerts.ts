import { useEffect, useRef, useState } from "react"
import { useRefreshTick } from "./useRefreshTick"
import type { WeatherAlertProps } from "../components/WeatherAlertCard"
import { WEATHER_CONFIG, PROXY_REPLACEMENTS } from "../constants/weatherConfig"
import {
  formatDateToID,
  formatTimeWIB,
  buildRecommendation,
  proxifyBmkgUrl,
  extractLocation,
} from "../utils/weatherUtils"
import type { BeachLocation } from "../types/api"
import { API_BASE_URL } from "../config"
import { capAppliesToBeach } from "../utils/bmkgArea"

const locationKeywords: Record<BeachLocation, string[]> = {
  pantai_lampuuk: ["Aceh Besar", "Aceh"],
  pantai_lhoknga: ["Aceh Besar", "Aceh"],
  pantai_ulee_lheue: ["Banda Aceh", "Aceh"],
  pantai_kuala_gigieng: ["Aceh Besar", "Aceh"],
  pantai_lamnga: ["Aceh Besar", "Aceh"],
  pantai_peukan_bada: ["Aceh Besar", "Aceh"],
  pantai_lampulo: ["Banda Aceh", "Aceh"],
  pantai_leupung: ["Aceh Besar", "Aceh"],
  pantai_depok: ["Bantul", "DI Yogyakarta", "Yogyakarta", "DIY"],
  pantai_samas: ["Bantul", "DI Yogyakarta", "Yogyakarta", "DIY"],
  pantai_pangandaran: ["Pangandaran", "Jawa Barat"],
  pantai_batu_karas: ["Pangandaran", "Jawa Barat"],
  pantai_bojongsalawe: ["Pangandaran", "Jawa Barat"],
}

/**
 * One CAP document -> one alert. `alertKey` is the CAP link, so a detail page can always open the
 * same warning (a list position is not stable: the home list is filtered by beach, the full list is not).
 */
export function mapCapToAlert(
  capText: string,
  item: { title: string; pubDate: string; link: string },
  selectedBeach?: BeachLocation,
): WeatherAlertProps {
  const capXml = new DOMParser().parseFromString(capText, "application/xml")
  const info = capXml.getElementsByTagNameNS("*", "info")[0]
  const tag = (name: string) => info?.getElementsByTagNameNS("*", name)[0]?.textContent ?? ""
  const event = tag("event")
  const effective = tag("effective")
  const expires = tag("expires")
  const headline = tag("headline")
  const description = tag("description")

  const polygons = Array.from(info?.getElementsByTagNameNS("*", "polygon") ?? []).map((n) => n.textContent ?? "")
  const areaDescs = Array.from(info?.getElementsByTagNameNS("*", "areaDesc") ?? []).map((n) => n.textContent ?? "")
  const expiresAt = expires ? Date.parse(expires) : NaN
  const effectiveAt = effective ? Date.parse(effective) : NaN
  const sentText = capXml.getElementsByTagNameNS("*", "sent")[0]?.textContent ?? ""
  const sentAt = Date.parse(sentText || item.pubDate)
  const appliesToBeach = selectedBeach
    ? capAppliesToBeach(selectedBeach, { polygons, areaDescs, description, headline })
    : true
  return {
    alertKey: item.link,
    location: extractLocation(headline, item.title),
    date: formatDateToID(effective || item.pubDate),
    start: formatTimeWIB(effective),
    end: formatTimeWIB(expires),
    condition: event || "Peringatan Cuaca",
    forecast: description || "Peringatan dini cuaca dari BMKG.",
    recommendation: buildRecommendation(event, description),
    appliesToBeach,
    expiresAt: Number.isFinite(expiresAt) ? expiresAt : undefined,
    effectiveAt: Number.isFinite(effectiveAt) ? effectiveAt : undefined,
    sentAt: Number.isFinite(sentAt) ? sentAt : undefined,
  }
}

const MONTHS: Record<string, number> = {
  january: 0, januari: 0, february: 1, februari: 1, march: 2, maret: 2, april: 3, may: 4, mei: 4, june: 5, juni: 5,
  july: 6, juli: 6, august: 7, agustus: 7, september: 8, october: 9, oktober: 9, november: 10, december: 11, desember: 11,
}
const ZONE: Record<string, number> = { WIB: 7, WITA: 8, WIT: 9 }

/** "… pada 03 December 2026, 16:52 WIB …" -> ISO time, after the given words. */
function textTime(text: string, after: string): string | null {
  const m = new RegExp(`${after}\\s*(\\d{1,2})\\s+([A-Za-z]+)\\s+(\\d{4}),?\\s*(\\d{1,2})[:.](\\d{2})\\s*(WIB|WITA|WIT)`, "i").exec(text)
  if (!m) return null
  const month = MONTHS[m[2]!.toLowerCase()]
  if (month === undefined) return null
  return new Date(Date.UTC(Number(m[3]), month, Number(m[1]), Number(m[4]) - ZONE[m[6]!.toUpperCase()]!, Number(m[5]))).toISOString()
}

/**
 * BMKG lists a new warning before its CAP file is online (3 Dec 2026: the Aceh warning of 16.42 for
 * Lhoknga was still 404 two hours later). The list's own text says when it starts and ends and which
 * kecamatan it covers, so until the file can be read the warning is taken from the list.
 */
export function mapRssToAlert(
  item: { title: string; pubDate: string; link: string; description: string },
  selectedBeach?: BeachLocation,
): WeatherAlertProps | null {
  const description = item.description.trim()
  if (!description) return null
  const pub = Date.parse(item.pubDate)
  const effective = textTime(description, "terjadi pada") ?? (Number.isFinite(pub) ? new Date(pub).toISOString() : "")
  const expires = textTime(description, "hingga") ?? (effective ? new Date(Date.parse(effective) + 3 * 3600_000).toISOString() : "")
  const event = item.title.replace(/\s+di\s+[^,]+$/i, "").trim() || "Peringatan Cuaca"
  const appliesToBeach = selectedBeach
    ? capAppliesToBeach(selectedBeach, { polygons: [], areaDescs: [], description, headline: item.title })
    : true
  const expiresAt = expires ? Date.parse(expires) : NaN
  const effectiveAt = effective ? Date.parse(effective) : NaN
  const sentAt = pub
  return {
    alertKey: item.link,
    location: extractLocation(item.title, item.title),
    date: formatDateToID(effective || item.pubDate),
    start: formatTimeWIB(effective),
    end: formatTimeWIB(expires),
    condition: event,
    forecast: description,
    recommendation: buildRecommendation(event, description),
    appliesToBeach,
    expiresAt: Number.isFinite(expiresAt) ? expiresAt : undefined,
    effectiveAt: Number.isFinite(effectiveAt) ? effectiveAt : undefined,
    sentAt: Number.isFinite(sentAt) ? sentAt : undefined,
  }
}

/** Loads one BMKG warning by its CAP link (used by the detail page when opened directly). */
export function useCapAlert(link: string | null) {
  const [alert, setAlert] = useState<WeatherAlertProps | null>(null)
  const [loading, setLoading] = useState(Boolean(link))

  useEffect(() => {
    if (!link) {
      setLoading(false)
      return
    }
    const controller = new AbortController()
    setLoading(true)
    // The file may not be online yet (3 Dec 2026): then the same warning from BMKG's list.
    const fromList = async () => {
      const res = await fetch(WEATHER_CONFIG.BMKG_RSS_PROXY, { signal: controller.signal })
      if (!res.ok) throw new Error(`RSS status ${res.status}`)
      const items = Array.from(new DOMParser().parseFromString(await res.text(), "application/xml").querySelectorAll("item"))
      const it = items.find((x) => (x.querySelector("link")?.textContent ?? "").trim() === link)
      const a = it && mapRssToAlert({
        title: it.querySelector("title")?.textContent ?? "", pubDate: it.querySelector("pubDate")?.textContent ?? "",
        link, description: it.querySelector("description")?.textContent ?? "",
      })
      if (!a) throw new Error("CAP not online and not in the list")
      return a
    }
    fetch(proxifyBmkgUrl(link, PROXY_REPLACEMENTS), { signal: controller.signal })
      .then(async (res) => (res.ok ? mapCapToAlert(await res.text(), { title: "", pubDate: "", link }) : fromList()))
      .then((a) => setAlert(a))
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === "AbortError") return
        console.error(err)
        setAlert(null)
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [link])

  return { alert, loading }
}

export function useWeatherAlerts(selectedBeach?: BeachLocation, disableFilter: boolean = false, enabled: boolean = true) {
  const [alerts, setAlerts] = useState<WeatherAlertProps[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  // Reloaded every 2 minutes and when the app comes back to the front; the skeleton only shows when
  // the beach changes, not on these quiet refreshes.
  const tick = useRefreshTick()
  const shownKey = useRef<string | null>(null)

  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    const key = `${selectedBeach ?? ""}|${disableFilter}`
    const quiet = shownKey.current === key
    shownKey.current = key

    async function fetchAlerts() {
      try {
        if (!quiet) setLoading(true)
        setError(null)

        const parser = new DOMParser()
        const readItems = async (url: string) => {
          const res = await fetch(url, { signal: controller.signal })
          if (!res.ok) throw new Error(`RSS status ${res.status}`)
          return Array.from(parser.parseFromString(await res.text(), "application/xml").querySelectorAll("item"))
        }
        // UAT test switch: simulated BMKG warnings (only when the switch is on; 404 otherwise).
        const simItems = await readItems(`${API_BASE_URL}/api/bmkg/sim/rss`).catch(() => [] as Element[])
        let bmkgItems: Element[] = []
        try {
          bmkgItems = await readItems(WEATHER_CONFIG.BMKG_RSS_PROXY)
        } catch (err) {
          if (err instanceof DOMException && err.name === "AbortError") throw err
          if (!simItems.length) throw err
        }
        const allItems = [...simItems, ...bmkgItems]

        let filteredItems = allItems;
        if (selectedBeach && !disableFilter) {
          const keywords = locationKeywords[selectedBeach];
          filteredItems = allItems.filter(item => {
            const title = item.querySelector("title")?.textContent?.toLowerCase() || "";
            return keywords.some(kw => title.includes(kw.toLowerCase()));
          });
        }

        const items = filteredItems.slice(0, WEATHER_CONFIG.MAX_ALERTS_TO_FETCH)

        const mappedAlerts: WeatherAlertProps[] = []

        for (const item of items) {
          const title = item.querySelector("title")?.textContent ?? ""
          const link = item.querySelector("link")?.textContent ?? ""
          const pubDate = item.querySelector("pubDate")?.textContent ?? ""
          const description = item.querySelector("description")?.textContent ?? ""

          if (!link) continue

          // One missing warning file must not hide the others (3 Dec 2026): use the list's own text
          // while the file is not online, and skip the warning only when there is no text either.
          const proxiedLink = proxifyBmkgUrl(link, PROXY_REPLACEMENTS)
          const capRes = await fetch(proxiedLink, { signal: controller.signal }).catch((err: unknown) => {
            if (err instanceof DOMException && err.name === "AbortError") throw err
            return null
          })
          const mappedAlert = capRes?.ok
            ? mapCapToAlert(await capRes.text(), { title, pubDate, link }, selectedBeach)
            : mapRssToAlert({ title, pubDate, link, description }, selectedBeach)
          if (!mappedAlert) continue
          const appliesToBeach = mappedAlert.appliesToBeach
          
          mappedAlerts.push(mappedAlert)

          // Notification Logic
          const alertId = `${mappedAlert.location}-${mappedAlert.start}-${mappedAlert.end}`
          const seenStr = localStorage.getItem("notified_weather_alerts") || "[]"
          let seen: string[] = []
          try {
            seen = JSON.parse(seenStr)
          } catch {
            seen = []
          }

          if (appliesToBeach && !seen.includes(alertId)) {
            seen.push(alertId)
            if (seen.length > 20) seen.shift()
            localStorage.setItem("notified_weather_alerts", JSON.stringify(seen))

            if ("serviceWorker" in navigator) {
              if (Notification.permission === "granted") {
                navigator.serviceWorker.ready.then((registration) => {
                  registration.showNotification(`Peringatan BMKG: ${mappedAlert.location}`, {
                    body: `${mappedAlert.condition} akan terjadi pada ${mappedAlert.date}, ${mappedAlert.start}\n\n${mappedAlert.recommendation}`,
                    tag: alertId,
                    data: { url: "/" },
                    icon: "/192x192.png",
                  }).catch(console.error)
                }).catch(console.error)
              }
            }
          }
        }

        mappedAlerts.sort((a, b) => Number(!!b.appliesToBeach) - Number(!!a.appliesToBeach))
        setAlerts(mappedAlerts)
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === "AbortError") return
        console.error(err)
        setError("Gagal memuat data peringatan cuaca.")
      } finally {
        setLoading(false)
      }
    }

    fetchAlerts()
    return () => controller.abort()
  }, [selectedBeach, disableFilter, enabled, tick])

  return { alerts, loading, error }
}
