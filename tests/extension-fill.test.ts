// @vitest-environment jsdom
import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

type Fill = (doc: Document, text: string) => { ok: boolean; reason?: string };
let faihrFill: Fill;
beforeAll(() => {
  new Function(readFileSync(path.join(__dirname, "../extension/fill.js"), "utf8"))();
  faihrFill = (globalThis as unknown as { faihrFill: Fill }).faihrFill;
});

describe("extension fill", () => {
  it("fills LinkedIn's message box and never clicks Send", () => {
    document.body.innerHTML = `<div class="msg-form__contenteditable" contenteditable="true"></div><button class="msg-form__send-button">Send</button>`;
    let clicked = false;
    document.querySelector("button")!.addEventListener("click", () => (clicked = true));
    let input = false;
    document.querySelector("div")!.addEventListener("input", () => (input = true));
    expect(faihrFill(document, "Hi Maya, Ben here.").ok).toBe(true);
    expect(document.querySelector("div")!.textContent).toBe("Hi Maya, Ben here.");
    expect(input).toBe(true);
    expect(clicked).toBe(false);
  });

  it("fills a connection-request note", () => {
    document.body.innerHTML = `<textarea id="custom-message"></textarea>`;
    expect(faihrFill(document, "Hi").ok).toBe(true);
    expect((document.querySelector("textarea") as HTMLTextAreaElement).value).toBe("Hi");
  });

  it("explains what to do when no box is open", () => {
    document.body.innerHTML = `<main>profile</main>`;
    const r = faihrFill(document, "Hi");
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/Open the Message box/);
  });
});
