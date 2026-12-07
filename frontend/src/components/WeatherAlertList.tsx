import { useEffect, useState } from "react"
import { ChevronLeft, ChevronRight } from "lucide-react"
import WeatherAlertCard from "./WeatherAlertCard"
import WeatherAlertSkeleton from "./WeatherAlertSkeleton"
import { NoWarningBlock } from "./NoWarningBlock"
import { useWeatherAlerts } from "../hooks/useWeatherAlerts"
import type { BeachLocation } from "../types/api"

interface WeatherAlertListProps {
  selectedBeach?: BeachLocation;
  disableFilter?: boolean;
  /** Pass results from a parent's useWeatherAlerts to avoid fetching twice. */
  state?: ReturnType<typeof useWeatherAlerts>;
  /**
   * Only BMKG warnings that cover this beach and have not ended (Beranda): warnings for other
   * districts of the province are left out, so this list never competes with the status card.
   */
  onlyThisBeach?: boolean;
  beachLabel?: string;
}

export function WeatherAlertList({ selectedBeach, disableFilter = false, state, onlyThisBeach = false, beachLabel }: WeatherAlertListProps) {
  const own = useWeatherAlerts(selectedBeach, disableFilter, !state)
  const { alerts: all, loading, error } = state ?? own
  const now = Date.now()
  const alerts = onlyThisBeach
    ? all.filter((a) => a.appliesToBeach && (a.expiresAt === undefined || a.expiresAt > now))
    : all
  const [activeIndex, setActiveIndex] = useState(0)

  useEffect(() => {
    if (alerts.length === 0) {
      setActiveIndex(0)
      return
    }

    if (activeIndex > alerts.length - 1) {
      setActiveIndex(alerts.length - 1)
    }
  }, [alerts.length, activeIndex])

  if (loading) {
    return (
      <div className="space-y-3">
        <WeatherAlertSkeleton />
        <div className="flex items-center justify-between">
          <div className="w-9 h-9 rounded-full bg-gray-200" />
          <div className="h-4 w-16 rounded bg-gray-200" />
          <div className="w-9 h-9 rounded-full bg-gray-200" />
        </div>
      </div>
    )
  }

  if (error) {
    return <p className="text-sm text-red-600">{error}</p>
  }

  if (alerts.length === 0) {
    return (
      <NoWarningBlock text={onlyThisBeach && beachLabel
        ? `Tidak ada peringatan cuaca dari BMKG untuk ${beachLabel} saat ini.`
        : "Tidak ada peringatan cuaca aktif dari BMKG saat ini."} />
    )
  }

  const handlePrev = () => {
    setActiveIndex((prev) => Math.max(0, prev - 1))
  }

  const handleNext = () => {
    setActiveIndex((prev) => Math.min(alerts.length - 1, prev + 1))
  }

  // One warning: just the card. Several: arrows and "1 / N" under the card, so they never cover its
  // text (7 Dec 2026; before, greyed-out arrows sat on the card even for a single warning).
  if (alerts.length === 1) return <WeatherAlertCard {...alerts[0]} id={0} />

  return (
    <div className="space-y-3">
      <WeatherAlertCard {...alerts[activeIndex]} id={activeIndex} />

      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={handlePrev}
          disabled={activeIndex === 0}
          aria-label="Peringatan cuaca sebelumnya"
          className="w-11 h-11 rounded-full border border-gray-300 bg-white shadow-sm flex items-center justify-center text-gray-700 disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <ChevronLeft className="w-5 h-5" aria-hidden />
        </button>
        <p className="text-sm text-gray-600">
          Peringatan {activeIndex + 1} dari {alerts.length}
        </p>
        <button
          type="button"
          onClick={handleNext}
          disabled={activeIndex === alerts.length - 1}
          aria-label="Peringatan cuaca berikutnya"
          className="w-11 h-11 rounded-full border border-gray-300 bg-white shadow-sm flex items-center justify-center text-gray-700 disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <ChevronRight className="w-5 h-5" aria-hidden />
        </button>
      </div>
    </div>
  )
}

export default WeatherAlertList