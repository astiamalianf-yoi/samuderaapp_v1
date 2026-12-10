import { describe, expect, it, vi } from "vitest"
import { act, renderHook } from "@testing-library/react"
import { useRefreshTick } from "../useRefreshTick"

describe("warnings reload when the app comes back (7 Dec 2026)", () => {
  it("goes up when the page becomes visible, on pageshow and every interval", () => {
    vi.useFakeTimers()
    const { result } = renderHook(() => useRefreshTick(60_000))
    expect(result.current).toBe(0)
    act(() => { document.dispatchEvent(new Event("visibilitychange")) })
    expect(result.current).toBe(1)
    act(() => { window.dispatchEvent(new Event("pageshow")) })
    expect(result.current).toBe(2)
    act(() => { vi.advanceTimersByTime(60_000) })
    expect(result.current).toBe(3)
    vi.useRealTimers()
  })
})
