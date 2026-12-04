const DAY = 86_400_000;
/** After this long with auto-send off, turning it back on restarts the inbox warm-up. */
export const RAMP_RESET_DAYS = 14;

interface State { autosend_enabled: boolean; autosend_enabled_at: string | null; autosend_disabled_at: string | null }

export function nextAutosendFields(p: State, on: boolean, now: Date): Record<string, unknown> {
  if (!on) return { autosend_enabled: false, autosend_disabled_at: p.autosend_enabled ? now.toISOString() : p.autosend_disabled_at };
  if (p.autosend_enabled) return {};
  const longBreak = !p.autosend_disabled_at || now.getTime() - new Date(p.autosend_disabled_at).getTime() > RAMP_RESET_DAYS * DAY;
  return { autosend_enabled: true, ...(!p.autosend_enabled_at || longBreak ? { autosend_enabled_at: now.toISOString() } : {}) };
}
