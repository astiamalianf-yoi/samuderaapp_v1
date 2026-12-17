import { describe, expect, test } from "bun:test";
import { keepAfterReset } from "./reset-keep";

describe("field-study reset keeps what the groups already received", () => {
	test("sent and last-sent records stay", () => {
		expect(keepAfterReset("bmkg:nowcast:sent:2.49.0.1.360.0.2026.12.17.11.11.007:pantai_lampuuk")).toBe(true);
		expect(keepAfterReset("bmkg:nowcast:last:pantai_leupung")).toBe(true);
		expect(keepAfterReset("wave:sent:pantai_lhoknga")).toBe(true);
		expect(keepAfterReset("broadcast:morning:last-day")).toBe(true);
	});
	test("test data goes", () => {
		expect(keepAfterReset("bmkg:nowcast:active:pantai_lampuuk")).toBe(false);
		expect(keepAfterReset("warning:notified:abc")).toBe(false);
		expect(keepAfterReset("bmkg:sim:warnings")).toBe(false);
		expect(keepAfterReset("push:subscriptions")).toBe(false);
	});
});
