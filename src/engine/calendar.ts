// Working-day calendar. Dates are ISO strings handled in UTC so results never depend on the
// viewer's time zone.

const DAY = 86_400_000;
export const toMs = (iso: string) => Date.parse(iso + "T00:00:00Z");
export const toIso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
/** 0 = Monday ... 6 = Sunday */
export const weekday = (iso: string) => (new Date(toMs(iso)).getUTCDay() + 6) % 7;

export function workingDays(start: string, horizon: number, holidays: string[], extra: string[]): string[] {
  const hol = new Set(holidays);
  const ext = new Set(extra);
  const out: string[] = [];
  let ms = toMs(start);
  while (out.length < horizon) {
    const iso = toIso(ms);
    if ((weekday(iso) !== 6 || ext.has(iso)) && !hol.has(iso)) out.push(iso);
    ms += DAY;
  }
  return out;
}

/** Index of the last working day on or before `date` (-1 if none). */
export function indexOnOrBefore(days: string[], date: string): number {
  let i = -1;
  for (let k = 0; k < days.length; k++) if (days[k] <= date) i = k;
  return i;
}

export function fmt(iso: string | null): string {
  if (!iso) return "beyond horizon";
  return new Date(toMs(iso)).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
}
export function fmtLong(iso: string | null): string {
  if (!iso) return "beyond horizon";
  return new Date(toMs(iso)).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}
