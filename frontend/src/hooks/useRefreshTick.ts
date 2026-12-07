import { useEffect, useState } from "react"

/**
 * A number that goes up every `intervalMs` and each time the app comes back to the front (phone
 * unlocked, tab reopened, page restored from the back/forward cache). Hooks that load warnings put it
 * in their effect's dependencies, so an app left open never keeps showing an old warning (7 Dec 2026:
 * on a phone, Beranda kept the old warning until the beach was switched).
 */
export function useRefreshTick(intervalMs = 2 * 60_000): number {
  const [tick, setTick] = useState(0)
  useEffect(() => {
    const bump = () => setTick((t) => t + 1)
    const onVisible = () => {
      if (document.visibilityState === "visible") bump()
    }
    const id = setInterval(onVisible, intervalMs)
    document.addEventListener("visibilitychange", onVisible)
    window.addEventListener("pageshow", bump)
    window.addEventListener("online", bump)
    return () => {
      clearInterval(id)
      document.removeEventListener("visibilitychange", onVisible)
      window.removeEventListener("pageshow", bump)
      window.removeEventListener("online", bump)
    }
  }, [intervalMs])
  return tick
}
