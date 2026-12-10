import type { RiskLevel } from "../types/api"

/**
 * The level as a coloured circle with a black symbol inside (10 Dec 2026), so the level can be read
 * without telling the colours apart: ✓ AMAN · ! WASPADA · !! SIAGA · ✕ BAHAYA.
 * Same symbols as LEVEL_SYMBOL in warningMessage.ts (the WhatsApp text puts them after the emoji).
 */
export const LEVEL_FILL: Record<RiskLevel, string> = {
  NORMAL: "#22c55e",
  WASPADA: "#facc15",
  SIAGA: "#f97316",
  EKSTREM: "#ef4444",
}

export const LEVEL_MARK: Record<RiskLevel, string> = { NORMAL: "✓", WASPADA: "!", SIAGA: "!!", EKSTREM: "✕" }

const LABEL: Record<RiskLevel, string> = { NORMAL: "AMAN", WASPADA: "WASPADA", SIAGA: "SIAGA", EKSTREM: "BAHAYA" }

export function LevelBadge({ level, size = 30 }: { level: RiskLevel; size?: number }) {
  return (
    <span
      role="img"
      aria-label={LABEL[level]}
      className="inline-flex items-center justify-center rounded-full font-black text-black align-middle shrink-0"
      style={{ width: size, height: size, background: LEVEL_FILL[level], fontSize: size * 0.62, lineHeight: 1, letterSpacing: "-0.06em", boxShadow: "0 0 0 2px rgba(255,255,255,.9)" }}
    >
      {LEVEL_MARK[level]}
    </span>
  )
}

/** "🟠 !! **SIAGA · …**" → the text after the emoji and the symbol ("**SIAGA · …**"); null when the line has no level prefix. */
export function stripLevelPrefix(line: string): string | null {
  const m = line.match(/^(?:🟢 ✓|🟡 !|🟠 !!|🔴 ✕)\s+/u)
  return m ? line.slice(m[0].length) : null
}
