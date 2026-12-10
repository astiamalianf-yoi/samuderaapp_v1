import { describe, expect, it } from "vitest"
import { updatedAtText } from "../WarningStatusCard"

const wib = (d: number, h: number, m: number) => Date.UTC(2026, 11, d, h - 7, m)

describe("card footer: Diperbarui with the clock time (7 Dec 2026)", () => {
  it("today: time only", () => expect(updatedAtText(wib(7, 13, 20), wib(7, 13, 36))).toBe("13.20 WIB"))
  it("another day: with the date", () => expect(updatedAtText(wib(6, 9, 5), wib(7, 13, 36))).toBe("6 Des, 09.05 WIB"))
  it("no update yet: empty", () => expect(updatedAtText(null)).toBe(""))
})
