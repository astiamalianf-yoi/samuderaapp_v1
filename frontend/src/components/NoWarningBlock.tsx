import { CheckCircle2 } from "lucide-react"

/**
 * "No warning" block shared by the BMKG weather and high-wave warning sections on Beranda, so both
 * look the same (green frame, tick, one line, optional note), 7 Dec 2026.
 */
export function NoWarningBlock({ text, note }: { text: string; note?: string }) {
  return (
    <article className="bg-white rounded-xl shadow-md p-4 ring-2 ring-emerald-500" aria-label={text}>
      <div className="flex items-start gap-3">
        <CheckCircle2 className="w-9 h-9 text-emerald-600 shrink-0" aria-hidden />
        <div>
          <p className="font-semibold">{text}</p>
          {note && <p className="text-sm text-gray-600">{note}</p>}
        </div>
      </div>
    </article>
  )
}
