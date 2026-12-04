const $ = (id) => document.getElementById(id);
chrome.storage.local.get(["app", "token"]).then(({ app, token }) => { $("app").value = app || ""; $("token").value = token || ""; });
$("save").onclick = async () => {
  const app = $("app").value.trim().replace(/\/+$/, "");
  const token = $("token").value.trim();
  let origin;
  try { origin = new URL(app).origin; } catch { $("status").textContent = "That address doesn't look right."; return; }
  const granted = await chrome.permissions.request({ origins: [origin + "/*"] });
  if (!granted) { $("status").textContent = "FAIHR needs permission to reach your app."; return; }
  await chrome.storage.local.set({ app: origin, token });
  $("status").textContent = "Saved.";
};
