"use client";

export interface AutoSendControlsProps {
  gmailEmail: string | null;
  templateApproved: boolean;
  autosendEnabled: boolean;
  paused: boolean;
  onToggleAutosend: (on: boolean) => void;
  onTogglePause: (paused: boolean) => void;
}

export function AutoSendControls(p: AutoSendControlsProps) {
  const blocker = !p.gmailEmail ? "Connect Gmail first." : !p.templateApproved ? "Approve your email style first." : null;
  return (
    <div className="space-y-3">
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={p.autosendEnabled}
          disabled={!!blocker}
          onChange={(e) => p.onToggleAutosend(e.target.checked)}
        />
        Send automatically every day
      </label>
      {blocker && <p className="text-sm text-amber-700">{blocker}</p>}
      {p.autosendEnabled && (
        <button className="rounded border px-3 py-1" onClick={() => p.onTogglePause(!p.paused)}>
          {p.paused ? "Resume sending" : "Pause all sending"}
        </button>
      )}
    </div>
  );
}
