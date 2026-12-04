export const WINDOW_START_HOUR = 9;
export const WINDOW_END_HOUR = 11;

function validTz(tz: string | null | undefined): tz is string {
  if (!tz) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function localHour(now: Date, tz: string): number {
  return Number(new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", hourCycle: "h23" }).format(now));
}

/** Local calendar date (YYYY-MM-DD) in a time zone. */
export function localDate(now: Date, tz: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: validTz(tz) ? tz : "UTC" }).format(now);
}

export function inSendWindow(now: Date, tz: string | null, fallbackTz = "America/New_York"): boolean {
  const zone = validTz(tz) ? tz : validTz(fallbackTz) ? fallbackTz : "America/New_York";
  const h = localHour(now, zone);
  return h >= WINDOW_START_HOUR && h < WINDOW_END_HOUR;
}

const PACIFIC = ["california", "washington", "oregon", "nevada", "ca", "wa", "or", "nv", "san francisco", "seattle", "los angeles", "portland"];
const MOUNTAIN = ["colorado", "utah", "idaho", "montana", "new mexico", "wyoming", "co", "ut", "denver", "salt lake"];
const ARIZONA = ["arizona", "az", "phoenix"];
const CENTRAL = ["texas", "illinois", "minnesota", "missouri", "wisconsin", "iowa", "louisiana", "oklahoma", "kansas", "tennessee", "alabama", "tx", "il", "mn", "chicago", "austin", "dallas", "houston", "nashville"];
const EASTERN = ["new york", "massachusetts", "florida", "georgia", "pennsylvania", "new jersey", "virginia", "north carolina", "ohio", "michigan", "maryland", "ny", "ma", "fl", "ga", "pa", "nj", "boston", "atlanta", "miami", "washington dc", "district of columbia"];
const COUNTRIES: [string, string][] = [["united kingdom", "Europe/London"], ["ireland", "Europe/Dublin"], ["germany", "Europe/Berlin"], ["france", "Europe/Paris"], ["netherlands", "Europe/Amsterdam"], ["canada", "America/Toronto"], ["india", "Asia/Kolkata"], ["australia", "Australia/Sydney"], ["singapore", "Asia/Singapore"]];

/** Best-effort time zone from a free-text location; null when unsure. */
export function tzForLocation(location: string | null | undefined): string | null {
  if (!location) return null;
  const parts = location.toLowerCase().split(",").map((p) => p.trim());
  const has = (list: string[]) => parts.some((p) => list.includes(p)) || list.some((w) => w.length > 3 && location.toLowerCase().includes(w));
  if (/district of columbia|washington,? d\.?c\.?/i.test(location)) return "America/New_York";
  if (has(PACIFIC)) return "America/Los_Angeles";
  if (has(ARIZONA)) return "America/Phoenix";
  if (has(MOUNTAIN)) return "America/Denver";
  if (has(CENTRAL)) return "America/Chicago";
  if (has(EASTERN)) return "America/New_York";
  const c = COUNTRIES.find(([name]) => location.toLowerCase().includes(name));
  return c ? c[1] : null;
}
