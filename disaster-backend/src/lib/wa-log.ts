import { initDb as getDb } from "../db";
import { waMessages } from "../db/schema";
import { WA_CHAT_LOG } from "../config";

/** What the bot sent or received on WhatsApp (schema.ts waMessages). Never the text or a number. */
export type WaOutKind = "warning" | "bmkg" | "all_clear" | "morning" | "help" | "reply" | "other";
export type WaInKind = "command" | "chat";

export const waChannel = (chatId: string | undefined | null) => (String(chatId ?? "").endsWith("@g.us") ? "WA_GROUP" : "WA_PRIVATE");

/** Logging must never stop a warning from going out: errors are only printed. */
export function logWaMessage(m: {
	direction: "out" | "in"; kind: WaOutKind | WaInKind; channel: "WA_GROUP" | "WA_PRIVATE";
	beach?: string | null; level?: string | null; who?: string | null;
}): void {
	try {
		getDb().insert(waMessages).values({
			direction: m.direction, kind: m.kind, channel: m.channel,
			beach: m.beach ?? null, level: m.level ?? null, who: m.who ?? null,
		}).run();
	} catch (err) {
		console.warn("[wa-log] not logged:", err);
	}
}

/** Ordinary group messages are counted only when the researcher turns it on (WA_CHAT_LOG=true). */
export const chatLogOn = (flag = WA_CHAT_LOG) => flag;
