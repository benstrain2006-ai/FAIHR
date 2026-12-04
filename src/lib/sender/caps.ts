export const HARD_CEILING = 50;
const DAY = 86_400_000;

/** New first-emails allowed today: 15 on the first day, rising to 50 by day 13. */
export function dailyCap(enabledAt: Date, now: Date, userMax: number): number {
  const d = Math.max(0, Math.floor((now.getTime() - enabledAt.getTime()) / DAY));
  return Math.min(userMax, HARD_CEILING, 15 + Math.floor((d * 35) / 13));
}
