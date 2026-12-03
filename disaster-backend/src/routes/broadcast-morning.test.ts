import { describe, expect, mock, test } from "bun:test";

const calls: unknown[][] = [];
mock.module("../lib/group-alert", () => ({
	groupMessageFor: async (...a: unknown[]) => { calls.push(a); return `*STATUS LAUT HARI INI*\nLokasi: ${a[0]}`; },
}));
// @ts-expect-error -- the query string only makes Bun load the real file
const M = (await import("./broadcast-morning.ts?real-morning")) as typeof import("./broadcast-morning");

describe("morning message = the current final card of the group's beach (27 Nov 2026)", () => {
	test("greeting, the beach's own card from the warning wording, and sun / moon", async () => {
		const msg = await M.buildMorningFor(["pantai_lhoknga"], { sunrise: "06:31", sunset: "18:29", moonPhase: "Bulan Purnama" });
		expect(msg.startsWith("🌅 *SELAMAT PAGI*")).toBe(true);
		expect(msg).toContain("Lokasi: pantai_lhoknga");
		expect(msg).not.toContain("pantai_lampuuk");
		expect(msg).toContain("Matahari terbit 06:31 WIB");
		expect(msg).toContain("Fase bulan: Bulan Purnama");
	});
	test("it is not counted as a sent warning (no AMAN message follows from it)", async () => {
		calls.length = 0;
		await M.buildMorningFor(["pantai_lampuuk"], null);
		expect(calls[0]).toEqual(["pantai_lampuuk", null, undefined, { mark: false }]);
	});
	test("sun and moon are asked for the beach itself, not Jakarta, and read from one location (3 Dec 2026)", async () => {
		const urls: string[] = [];
		const fake = (async (u: string) => {
			urls.push(String(u));
			if (String(u).includes("open-meteo")) return new Response(JSON.stringify({ daily: { sunrise: ["2026-12-04T06:52"], sunset: ["2026-12-04T18:31"] } }));
			return new Response(JSON.stringify({ astronomy: { astro: { moon_phase: "Full Moon" } } }));
		}) as unknown as typeof fetch;
		const old = process.env.WEATHERAPI_KEY; process.env.WEATHERAPI_KEY = "k";
		const a = await M.fetchAstronomy(5.4487, 95.2144, fake);
		process.env.WEATHERAPI_KEY = old;
		expect(a).toEqual({ sunrise: "06.52", sunset: "18.31", moonPhase: "Bulan Purnama" });
		expect(urls[0]).toContain("latitude=5.4487&longitude=95.2144");
		expect(urls.join(" ")).not.toContain("-6.2,106.8");
		expect(urls[1]).toContain("q=5.4487,95.2144");
	});
	test("no moon-phase key: sun lines only, no 'Tidak diketahui'", async () => {
		const fake = (async () => new Response(JSON.stringify({ daily: { sunrise: ["2026-12-04T06:52"], sunset: ["2026-12-04T18:31"] } }))) as unknown as typeof fetch;
		const old = process.env.WEATHERAPI_KEY; delete process.env.WEATHERAPI_KEY;
		const a = await M.fetchAstronomy(5.4487, 95.2144, fake);
		if (old !== undefined) process.env.WEATHERAPI_KEY = old;
		const msg = await M.buildMorningFor(["pantai_lampuuk"], a);
		expect(msg).toContain("Matahari terbit 06.52 WIB · terbenam 18.31 WIB");
		expect(msg).not.toContain("Fase bulan");
	});
});
