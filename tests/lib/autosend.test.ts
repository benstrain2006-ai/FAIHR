import { describe, it, expect } from "vitest";
import { nextAutosendFields } from "@/lib/autosend";

const now = new Date("2026-12-07T12:00:00Z");
const ago = (d: number) => new Date(now.getTime() - d * 86_400_000).toISOString();

describe("nextAutosendFields", () => {
  it("starts the warm-up the first time", () => {
    expect(nextAutosendFields({ autosend_enabled: false, autosend_enabled_at: null, autosend_disabled_at: null }, true, now)).toEqual({ autosend_enabled: true, autosend_enabled_at: now.toISOString() });
  });
  it("keeps the warm-up after a short break", () => {
    expect(nextAutosendFields({ autosend_enabled: false, autosend_enabled_at: ago(30), autosend_disabled_at: ago(3) }, true, now)).toEqual({ autosend_enabled: true });
  });
  it("restarts the warm-up after a long break", () => {
    expect(nextAutosendFields({ autosend_enabled: false, autosend_enabled_at: ago(90), autosend_disabled_at: ago(30) }, true, now)).toEqual({ autosend_enabled: true, autosend_enabled_at: now.toISOString() });
  });
  it("records when it was turned off", () => {
    expect(nextAutosendFields({ autosend_enabled: true, autosend_enabled_at: ago(30), autosend_disabled_at: null }, false, now)).toEqual({ autosend_enabled: false, autosend_disabled_at: now.toISOString() });
  });
});
