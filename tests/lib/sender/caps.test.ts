import { describe, it, expect } from "vitest";
import { dailyCap } from "@/lib/sender/caps";
import { inSendWindow, tzForLocation } from "@/lib/sender/schedule";

const day = (n: number) => new Date(Date.UTC(2026, 11, 1 + n, 15));
const enabled = new Date(Date.UTC(2026, 11, 1, 14));

describe("dailyCap", () => {
  it("starts at 15", () => expect(dailyCap(enabled, day(0), 50)).toBe(15));
  it("ramps linearly", () => expect(dailyCap(enabled, day(6), 50)).toBe(15 + Math.floor((6 * 35) / 13)));
  it("reaches 50 on day 13", () => expect(dailyCap(enabled, day(13), 50)).toBe(50));
  it("never exceeds 50", () => expect(dailyCap(enabled, day(30), 80)).toBe(50));
  it("respects a lower user max", () => expect(dailyCap(enabled, day(30), 30)).toBe(30));
  it("respects a user max below the ramp", () => expect(dailyCap(enabled, day(0), 5)).toBe(5));
});

describe("inSendWindow", () => {
  it("is open at 09:30 New York time", () => expect(inSendWindow(new Date("2026-12-07T14:30:00Z"), "America/New_York")).toBe(true));
  it("is closed at 11:30 New York time", () => expect(inSendWindow(new Date("2026-12-07T16:30:00Z"), "America/New_York")).toBe(false));
  it("is closed at 08:59", () => expect(inSendWindow(new Date("2026-12-07T13:59:00Z"), "America/New_York")).toBe(false));
  it("falls back when the time zone is invalid", () => expect(inSendWindow(new Date("2026-12-07T14:30:00Z"), "Not/AZone", "America/New_York")).toBe(true));
});

describe("tzForLocation", () => {
  it.each([
    ["san francisco, california, united states", "America/Los_Angeles"],
    ["Austin, TX", "America/Chicago"],
    ["new york, new york, united states", "America/New_York"],
    ["London, England, United Kingdom", "Europe/London"],
    ["Washington, District of Columbia, United States", "America/New_York"],
    ["somewhere", null],
    [null, null],
  ])("%s -> %s", (loc, tz) => expect(tzForLocation(loc)).toBe(tz));
});
