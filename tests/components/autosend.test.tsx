// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { AutoSendControls } from "@/components/AutoSendControls";
import { smsLink } from "@/lib/links";

afterEach(cleanup);
const base = { gmailEmail: "ben@gmail.com", templateApproved: true, autosendEnabled: false, paused: false, onToggleAutosend: vi.fn(), onTogglePause: vi.fn() };

describe("AutoSendControls", () => {
  it("disables auto-send until Gmail is connected", () => {
    render(<AutoSendControls {...base} gmailEmail={null} />);
    expect((screen.getByRole("checkbox", { name: /send automatically/i }) as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByText(/connect gmail first/i)).toBeTruthy();
  });

  it("disables auto-send until the template is approved", () => {
    render(<AutoSendControls {...base} templateApproved={false} />);
    expect((screen.getByRole("checkbox", { name: /send automatically/i }) as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByText(/approve your email style first/i)).toBeTruthy();
  });

  it("enables auto-send when both are done", () => {
    const onToggleAutosend = vi.fn();
    render(<AutoSendControls {...base} onToggleAutosend={onToggleAutosend} />);
    fireEvent.click(screen.getByRole("checkbox", { name: /send automatically/i }));
    expect(onToggleAutosend).toHaveBeenCalledWith(true);
  });

  it("Pause all calls back with paused=true", () => {
    const onTogglePause = vi.fn();
    render(<AutoSendControls {...base} autosendEnabled onTogglePause={onTogglePause} />);
    fireEvent.click(screen.getByRole("button", { name: /pause all/i }));
    expect(onTogglePause).toHaveBeenCalledWith(true);
  });

  it("shows Resume when paused", () => {
    const onTogglePause = vi.fn();
    render(<AutoSendControls {...base} autosendEnabled paused onTogglePause={onTogglePause} />);
    fireEvent.click(screen.getByRole("button", { name: /resume/i }));
    expect(onTogglePause).toHaveBeenCalledWith(false);
  });
});

describe("smsLink", () => {
  it("cleans the number and encodes the body", () => {
    expect(smsLink("+1 (555) 123-4567", "Hi Maya & team")).toBe("sms:+15551234567?&body=Hi%20Maya%20%26%20team");
  });
});
