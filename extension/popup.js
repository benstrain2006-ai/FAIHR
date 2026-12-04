const list = document.getElementById("list");
const note = document.getElementById("note");

async function api(path, init = {}) {
  const { app, token } = await chrome.storage.local.get(["app", "token"]);
  if (!app || !token) throw new Error("setup");
  const res = await fetch(app + path, { ...init, headers: { ...(init.headers || {}), authorization: "Bearer " + token, "content-type": "application/json" } });
  if (res.status === 401) throw new Error("setup");
  if (!res.ok) throw new Error("FAIHR returned " + res.status);
  return res.json();
}

function el(tag, attrs, text) {
  const e = document.createElement(tag);
  Object.assign(e, attrs || {});
  if (text) e.textContent = text;
  return e;
}

async function fillInActiveTab(text) {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !/^https:\/\/www\.linkedin\.com\//.test(tab.url || "")) return { ok: false, reason: "Switch to the LinkedIn tab first." };
  await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["fill.js"] });
  const [{ result }] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: (t) => globalThis.faihrFill(document, t), args: [text] });
  return result;
}

async function load() {
  try {
    const { drafts } = await api("/api/extension/drafts");
    note.textContent = drafts.length
      ? "1. Open profile  2. Click Message (or Connect → Add a note) on LinkedIn  3. Fill  4. Check it and press Send yourself."
      : "No LinkedIn messages waiting. New ones arrive after FAIHR's morning search.";
    for (const d of drafts) {
      const item = el("div", { className: "item" });
      item.append(el("div", { className: "who" }, d.fullName), el("div", { className: "meta" }, `${d.title || ""} · ${d.company} · ${d.role}`), el("div", { className: "text" }, d.text));
      const row = el("div", { className: "row" });
      const open = el("button", {}, "Open profile");
      open.onclick = () => chrome.tabs.update({ url: d.linkedinUrl });
      const fill = el("button", {}, "Fill");
      fill.onclick = async () => {
        const r = await fillInActiveTab(d.text);
        fill.textContent = r && r.ok ? "Filled ✓" : "Fill";
        if (!r || !r.ok) note.textContent = (r && r.reason) || "Couldn't find the message box.";
      };
      const done = el("button", {}, "Sent it");
      done.onclick = async () => { await api("/api/extension/done", { method: "POST", body: JSON.stringify({ matchId: d.matchId, contactId: d.contactId }) }); item.remove(); };
      row.append(open, fill, done);
      item.append(row);
      list.append(item);
    }
  } catch (e) {
    if (e.message === "setup") {
      note.textContent = "Set up the extension first: ";
      const a = el("a", { href: "#" }, "open settings");
      a.onclick = () => chrome.runtime.openOptionsPage();
      note.append(a);
    } else note.textContent = "Couldn't load messages: " + e.message;
  }
}
load();
