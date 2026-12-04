// Puts text into the LinkedIn message or connection-note box that is open on the page.
// It never presses Send or any other button: the person does that.
function faihrFill(doc, text) {
  const selectors = [
    "textarea#custom-message", // "Add a note" on a connection request
    "textarea[name='message']",
    ".msg-form__contenteditable[contenteditable='true']", // message box
    "div[role='textbox'][contenteditable='true']",
  ];
  let box = null;
  const active = doc.activeElement;
  if (active && selectors.some((s) => active.matches && active.matches(s))) box = active;
  if (!box) for (const s of selectors) { box = doc.querySelector(s); if (box) break; }
  if (!box) return { ok: false, reason: "Open the Message box (or Add a note) on LinkedIn first, then click Fill." };

  box.focus();
  if (box.tagName === "TEXTAREA") {
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(box), "value").set;
    setter.call(box, text);
  } else {
    // insertText keeps LinkedIn's editor in sync; fall back to setting the text directly.
    const inserted = typeof doc.execCommand === "function" && doc.execCommand("selectAll", false) && doc.execCommand("insertText", false, text);
    if (!inserted) {
      box.textContent = "";
      const p = doc.createElement("p");
      p.textContent = text;
      box.appendChild(p);
    }
  }
  box.dispatchEvent(new Event("input", { bubbles: true }));
  return { ok: true };
}
if (typeof globalThis !== "undefined") globalThis.faihrFill = faihrFill;
