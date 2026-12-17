/**
 * Redis keys the field-study reset keeps (17 Dec 2026): the record of what the WhatsApp groups
 * already received. Without them, a BMKG warning still active at reset time is sent to the groups
 * a second time on the next check, and the morning status twice on the same day.
 */
const KEEP = [/^bmkg:nowcast:sent:/, /^bmkg:nowcast:last:/, /^wave:sent:/, /^broadcast:morning:last-day$/];

export const keepAfterReset = (key: string): boolean => KEEP.some((re) => re.test(key));
