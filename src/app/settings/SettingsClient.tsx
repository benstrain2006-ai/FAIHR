"use client";
import { AutoSendControls } from "@/components/AutoSendControls";
import { setAutosend, setPaused } from "./actions";

export function SettingsClient(props: { gmailEmail: string | null; templateApproved: boolean; autosendEnabled: boolean; paused: boolean }) {
  return <AutoSendControls {...props} onToggleAutosend={(on) => setAutosend(on)} onTogglePause={(p) => setPaused(p)} />;
}
