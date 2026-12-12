// Browser Toolbox — side panel logic.
// The panel is a full extension page, so it calls chrome.* APIs directly.

"use strict";

// ---------- Shared helpers ----------

const $ = (id) => document.getElementById(id);

let statusTimer = null;
function setStatus(message, kind = "") {
  const el = $("status");
  el.textContent = message;
  el.className = "status" + (kind ? " " + kind : "");
  if (statusTimer) clearTimeout(statusTimer);
  if (kind === "ok") {
    statusTimer = setTimeout(() => {
      el.textContent = "";
      el.className = "status";
    }, 5000);
  }
}

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab) throw new Error("No active tab found.");
  return tab;
}

function isRestrictedUrl(url) {
  if (!url) return true;
  return (
    url.startsWith("chrome://") ||
    url.startsWith("chrome-extension://") ||
    url.startsWith("edge://") ||
    url.startsWith("about:") ||
    url.startsWith("chrome-search://") ||
    url.startsWith("devtools://") ||
    url.startsWith("view-source:") ||
    /https?:\/\/chromewebstore\.google\.com\//.test(url)
  );
}

function hostnameOf(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return "tabs";
  }
}

function sanitizeFilename(name, fallback) {
  const cleaned = String(name || "")
    .replace(/[\\/:*?"<>|]+/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
  return cleaned || fallback;
}

function stamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

async function downloadText(text, filename, mime = "text/plain") {
  const dataUrl =
    "data:" + mime + ";charset=utf-8," + encodeURIComponent(text);
  const id = await chrome.downloads.download({
    url: dataUrl,
    filename,
    saveAs: false,
  });
  return id;
}

function wrapErrors(fn) {
  return async (...args) => {
    try {
      await fn(...args);
    } catch (err) {
      console.error(err);
      setStatus(err && err.message ? err.message : String(err), "err");
    }
  };
}

// ---------- Feature 1: Save current window's tabs ----------

async function getCurrentWindowTabs() {
  const tabs = await chrome.tabs.query({ currentWindow: true });
  return tabs.map((t) => ({
    url: t.url || "",
    hostname: t.url ? hostnameOf(t.url) : "",
    title: t.title || "",
    faviconUrl: t.favIconUrl || "",
    index: t.index,
    pinned: !!t.pinned,
    active: !!t.active,
    windowId: t.windowId,
  }));
}

const saveTabsJson = wrapErrors(async () => {
  const tabs = await getCurrentWindowTabs();
  const json = JSON.stringify(tabs, null, 2);
  await downloadText(json, `tabs-${stamp()}.json`, "application/json");
  setStatus(`Saved ${tabs.length} tabs as JSON.`, "ok");
});

const saveTabsTxt = wrapErrors(async () => {
  const tabs = await getCurrentWindowTabs();
  const lines = tabs.map((t) => t.url).filter(Boolean);
  if (lines.length === 0) throw new Error("No tabs with URLs to save.");
  await downloadText(lines.join("\n") + "\n", `tabs-${stamp()}.txt`);
  setStatus(`Saved ${lines.length} URLs as TXT.`, "ok");
});

// ---------- Feature 2: Restore tabs from a file ----------

function parseTabFile(text, filename) {
  const trimmed = text.trim();
  if (!trimmed) return [];
  let urls = [];
  if (filename.toLowerCase().endsWith(".json") || trimmed.startsWith("[")) {
    const data = JSON.parse(trimmed);
    if (!Array.isArray(data)) throw new Error("JSON file must contain an array.");
    urls = data.map((entry) =>
      typeof entry === "string" ? entry : entry && entry.url
    );
  } else {
    urls = trimmed.split(/\r?\n/);
  }
  const valid = [];
  let skipped = 0;
  for (const raw of urls) {
    const url = String(raw || "").trim();
    if (!url || url.startsWith("#")) {
      if (url) skipped++;
      continue;
    }
    try {
      const parsed = new URL(url);
      if (!["http:", "https:", "ftp:", "file:", "chrome:"].includes(parsed.protocol)) {
        skipped++;
        continue;
      }
      valid.push(parsed.href);
    } catch {
      skipped++;
    }
  }
  return { valid, skipped };
}

const restoreTabs = wrapErrors(async () => {
  $("tab-file-input").click();
});

async function handleTabFile(file) {
  const text = await file.text();
  const result = parseTabFile(text, file.name);
  if (result.valid.length === 0) {
    throw new Error("No valid URLs found in " + file.name + ".");
  }
  await chrome.windows.create({ url: result.valid, focused: true });
  const skippedNote = result.skipped
    ? ` — ${result.skipped} invalid skipped`
    : "";
  setStatus(`Opened ${result.valid.length} tabs in a new window${skippedNote}.`, "ok");
}

// ---------- Feature 3: View & delete cookies ----------

async function getCookiesForTab() {
  const tab = await getActiveTab();
  if (isRestrictedUrl(tab.url)) {
    throw new Error("Cookies are not available on this page (" + tab.url + ").");
  }
  const cookies = await chrome.cookies.getAll({ url: tab.url });
  return { tab, cookies };
}

function formatExpiry(cookie) {
  if (!cookie.expirationDate) return "session";
  const d = new Date(cookie.expirationDate * 1000);
  return d.toLocaleString();
}

function renderCookies(cookies) {
  const list = $("cookies-list");
  list.textContent = "";
  if (cookies.length === 0) {
    const p = document.createElement("p");
    p.className = "muted";
    p.textContent = "No cookies for this site.";
    list.appendChild(p);
    return;
  }
  for (const cookie of cookies) {
    const item = document.createElement("div");
    item.className = "cookie-item";

    const meta = document.createElement("div");
    meta.className = "cookie-meta";

    const name = document.createElement("div");
    name.className = "cookie-name";
    name.textContent = cookie.name || "(empty name)";
    meta.appendChild(name);

    const detail = document.createElement("div");
    detail.className = "cookie-detail";
    const value =
      cookie.value.length > 60 ? cookie.value.slice(0, 60) + "…" : cookie.value;
    detail.textContent = `${value || "(no value)"} · ${cookie.domain}${cookie.path} · expires ${formatExpiry(cookie)}`;
    meta.appendChild(detail);

    const flags = document.createElement("div");
    flags.className = "cookie-detail";
    if (cookie.secure) {
      const s = document.createElement("span");
      s.className = "cookie-flags";
      s.textContent = "Secure";
      flags.appendChild(s);
    }
    if (cookie.httpOnly) {
      const h = document.createElement("span");
      h.className = "cookie-flags";
      h.textContent = "HttpOnly";
      flags.appendChild(h);
    }
    if (flags.childElementCount) meta.appendChild(flags);

    const del = document.createElement("button");
    del.className = "cookie-delete";
    del.textContent = "Delete";
    del.addEventListener("click", wrapErrors(async () => {
      await chrome.cookies.remove({
        url: `${cookie.secure ? "https" : "http"}://${cookie.domain.replace(/^\./, "")}${cookie.path}`,
        name: cookie.name,
        storeId: cookie.storeId,
      });
      setStatus(`Deleted cookie "${cookie.name}".`, "ok");
      await refreshCookieList();
    }));

    item.append(meta, del);
    list.appendChild(item);
  }
}

async function refreshCookieList() {
  const { cookies } = await getCookiesForTab();
  renderCookies(cookies);
  return cookies.length;
}

function showCookieListPlaceholder(message) {
  const list = $("cookies-list");
  list.textContent = "";
  const p = document.createElement("p");
  p.className = "muted text-xs";
  p.textContent = message;
  list.appendChild(p);
}

// Populate the cookie list when the panel opens, without surfacing errors
// (restricted pages just get a quiet placeholder instead of a status message).
async function initialCookieCheck() {
  try {
    const { cookies } = await getCookiesForTab();
    renderCookies(cookies);
  } catch {
    showCookieListPlaceholder("Cookies are not available on this page.");
  }
}

const refreshCookies = wrapErrors(async () => {
  const n = await refreshCookieList();
  setStatus(`Loaded ${n} cookie(s) for this site.`, "ok");
});

const deleteAllCookies = wrapErrors(async () => {
  const { tab, cookies } = await getCookiesForTab();
  if (cookies.length === 0) {
    setStatus("No cookies to delete.", "ok");
    return;
  }
  let deleted = 0;
  for (const cookie of cookies) {
    await chrome.cookies.remove({
      url: `${cookie.secure ? "https" : "http"}://${cookie.domain.replace(/^\./, "")}${cookie.path}`,
      name: cookie.name,
      storeId: cookie.storeId,
    });
    deleted++;
  }
  setStatus(`Deleted ${deleted} cookie(s) for ${hostnameOf(tab.url)}.`, "ok");
  renderCookies([]);
});

// ---------- Feature 4: Export cookies (Netscape format) ----------

function toNetscapeCookieLine(cookie) {
  const includeSubdomains = cookie.hostOnly === false ? "TRUE" : "FALSE";
  const secure = cookie.secure ? "TRUE" : "FALSE";
  // Session cookies have no expirationDate; Netscape format uses 0 for them.
  const expiration = cookie.expirationDate
    ? String(Math.floor(cookie.expirationDate))
    : "0";
  return [
    cookie.domain,
    includeSubdomains,
    cookie.path,
    secure,
    expiration,
    cookie.name,
    cookie.value,
  ].join("\t");
}

function buildNetscapeCookieFile(cookies) {
  const header =
    "# Netscape HTTP Cookie File\n" +
    "# Generated by Browser Toolbox on " + new Date().toISOString() + "\n" +
    "# https://curl.se/docs/http-cookies.html\n";
  const body = cookies.map(toNetscapeCookieLine).join("\n");
  return header + (body ? body + "\n" : "");
}

const exportCookiesNetscape = wrapErrors(async () => {
  const { tab, cookies } = await getCookiesForTab();
  const text = buildNetscapeCookieFile(cookies);
  const name = sanitizeFilename(hostnameOf(tab.url), "cookies") + "-cookies.txt";
  await downloadText(text, name);
  setStatus(`Exported ${cookies.length} cookie(s) to ${name}.`, "ok");
});

const copyCookiesNetscape = wrapErrors(async () => {
  const { cookies } = await getCookiesForTab();
  const text = buildNetscapeCookieFile(cookies);
  await navigator.clipboard.writeText(text);
  setStatus(
    `Copied Netscape cookie table (${cookies.length} cookie(s)) to clipboard.`,
    "ok"
  );
});

// ---------- Feature 5: Full-page screenshot & PDF ----------

async function withDebugger(tab, fn) {
  if (isRestrictedUrl(tab.url)) {
    throw new Error("Capture is not available on this page (" + tab.url + ").");
  }
  const target = { tabId: tab.id };
  try {
    await chrome.debugger.attach(target, "1.3");
    await chrome.debugger.sendCommand(target, "Page.enable");
    return await fn(target);
  } finally {
    try {
      await chrome.debugger.detach(target);
    } catch {
      /* already detached */
    }
  }
}

const takeScreenshot = wrapErrors(async () => {
  const tab = await getActiveTab();
  setStatus("Capturing full page…");
  const data = await withDebugger(tab, async (target) => {
    const result = await chrome.debugger.sendCommand(target, "Page.captureScreenshot", {
      format: "png",
      captureBeyondViewport: true,
      fromSurface: true,
    });
    return result.data;
  });
  const name = sanitizeFilename(
    `${hostnameOf(tab.url)}-${tab.title}`,
    "screenshot"
  ) + `-${stamp()}.png`;
  await chrome.downloads.download({
    url: "data:image/png;base64," + data,
    filename: name,
    saveAs: false,
  });
  setStatus("Full-page screenshot saved.", "ok");
});

const savePdf = wrapErrors(async () => {
  const tab = await getActiveTab();
  setStatus("Rendering PDF…");
  const data = await withDebugger(tab, async (target) => {
    const result = await chrome.debugger.sendCommand(target, "Page.printToPDF", {
      printBackground: true,
      preferCSSPageSize: false,
      transferMode: "ReturnAsBase64",
    });
    return result.data;
  });
  const name = sanitizeFilename(
    `${hostnameOf(tab.url)}-${tab.title}`,
    "page"
  ) + `-${stamp()}.pdf`;
  await chrome.downloads.download({
    url: "data:application/pdf;base64," + data,
    filename: name,
    saveAs: false,
  });
  setStatus("PDF saved.", "ok");
});

// ---------- Feature 6: Printer-friendly rendering ----------

let printStylesActive = false;
let injectedPrinterCss = null; // cached so removeCSS gets the exact same string

const PRINTER_CSS_URL = chrome.runtime.getURL("content/printer-friendly.css");

async function loadPrinterCss() {
  if (injectedPrinterCss) return injectedPrinterCss;
  const response = await fetch(PRINTER_CSS_URL);
  if (!response.ok) throw new Error("Could not load printer-friendly.css");
  injectedPrinterCss = "/*browser-toolbox-print*/\n" + (await response.text());
  return injectedPrinterCss;
}

async function injectPrinterStyles(tabId) {
  const css = await loadPrinterCss();
  await chrome.scripting.insertCSS({
    target: { tabId },
    css,
    origin: "USER",
  });
}

async function removePrinterStyles(tabId) {
  const css = await loadPrinterCss();
  await chrome.scripting.removeCSS({
    target: { tabId },
    css,
    origin: "USER",
  });
}

const applyPrinterFriendly = wrapErrors(async () => {
  const tab = await getActiveTab();
  if (isRestrictedUrl(tab.url)) {
    throw new Error("Cannot modify this page (" + tab.url + ").");
  }
  await injectPrinterStyles(tab.id);
  printStylesActive = true;
  setStatus("Printer-friendly mode on. Use “Print…” or your browser menu.", "ok");
});

const openPrintDialog = wrapErrors(async () => {
  const tab = await getActiveTab();
  if (isRestrictedUrl(tab.url)) {
    throw new Error("Cannot print this page (" + tab.url + ").");
  }
  // Apply printer-friendly styles first if the mode isn't active yet.
  if (!printStylesActive) {
    await injectPrinterStyles(tab.id);
    printStylesActive = true;
  }
  await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: () => window.print(),
  });
});

const removePrinterFriendly = wrapErrors(async () => {
  const tab = await getActiveTab();
  if (isRestrictedUrl(tab.url)) {
    throw new Error("Cannot modify this page (" + tab.url + ").");
  }
  await removePrinterStyles(tab.id);
  printStylesActive = false;
  setStatus("Printer-friendly mode off.", "ok");
});

// ---------- Feature 7: Auto-refresh timer ----------

const TIMER_ALARM = "auto-refresh";
const TIMER_STATE_KEY = "autoRefreshTimer";

let panelInterval = null;
let panelCountdown = null;

function totalSeconds(min, sec) {
  return Math.max(0, Math.floor(min)) * 60 + Math.max(0, Math.floor(sec));
}

async function saveTimerState(state) {
  await chrome.storage.local.set({ [TIMER_STATE_KEY]: state });
}

async function loadTimerState() {
  const data = await chrome.storage.local.get(TIMER_STATE_KEY);
  return data[TIMER_STATE_KEY] || null;
}

const startTimer = wrapErrors(async () => {
  const min = parseInt($("timer-min").value, 10) || 0;
  const sec = parseInt($("timer-sec").value, 10) || 0;
  const seconds = totalSeconds(min, sec);
  if (seconds < 1) throw new Error("Set a refresh interval of at least 1 second.");

  const tab = await getActiveTab();
  const state = {
    tabId: tab.id,
    tabUrl: tab.url,
    intervalSeconds: seconds,
    startedAt: Date.now(),
    driver: seconds >= 30 ? "alarm" : "panel",
  };
  await saveTimerState(state);

  await chrome.alarms.clear(TIMER_ALARM);
  if (state.driver === "alarm") {
    // chrome.alarms minimum period is 30 seconds — fine for this branch.
    await chrome.alarms.create(TIMER_ALARM, {
      delayInMinutes: seconds / 60,
      periodInMinutes: seconds / 60,
    });
  } else {
    startPanelInterval(state);
  }
  setStatus(
    `Timer started: refresh every ${min}m ${sec}s on ${hostnameOf(tab.url)}` +
      (state.driver === "panel" ? " (panel-driven)" : ""),
    "ok"
  );
  updateTimerDisplay(state);
});

const stopTimer = wrapErrors(async () => {
  stopPanelInterval();
  await chrome.alarms.clear(TIMER_ALARM);
  await saveTimerState(null);
  updateTimerDisplay(null);
  setStatus("Timer stopped.", "ok");
});

function startPanelInterval(state) {
  stopPanelInterval();
  const periodMs = state.intervalSeconds * 1000;
  // Align the first tick with the original schedule (survives panel reloads).
  const elapsed = Date.now() - state.startedAt;
  const firstDelay = periodMs - (elapsed % periodMs);
  setTimeout(async () => {
    if (!panelInterval) return; // stopped in the meantime
    try {
      await chrome.tabs.reload(state.tabId, { bypassCache: false });
    } catch {
      // Tab may be gone; the onRemoved listener in the SW clears state.
      stopTimerSafe();
      return;
    }
    panelInterval = setInterval(async () => {
      try {
        await chrome.tabs.reload(state.tabId, { bypassCache: false });
      } catch {
        stopTimerSafe();
      }
    }, periodMs);
  }, firstDelay);
  panelCountdown = setInterval(() => updateTimerDisplay(state), 1000);
}

function stopPanelInterval() {
  if (panelInterval) clearInterval(panelInterval);
  if (panelCountdown) clearInterval(panelCountdown);
  panelInterval = null;
  panelCountdown = null;
}

async function stopTimerSafe() {
  stopPanelInterval();
  await chrome.alarms.clear(TIMER_ALARM);
  await saveTimerState(null);
  updateTimerDisplay(null);
}

function formatCountdown(msRemaining) {
  const total = Math.max(0, Math.ceil(msRemaining / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}m ${String(s).padStart(2, "0")}s`;
}

async function updateTimerDisplay(state) {
  const el = $("timer-display");
  if (!state) {
    el.textContent = "No timer running.";
    el.className = "timer-display muted";
    return;
  }
  const elapsed = Date.now() - state.startedAt;
  const next = state.intervalSeconds * 1000 - (elapsed % (state.intervalSeconds * 1000));
  el.textContent = `Next refresh of ${hostnameOf(state.tabUrl)} in ${formatCountdown(next)} (${state.driver === "alarm" ? "background" : "panel"} mode)`;
  el.className = "timer-display running";
}

async function rehydrateTimer() {
  const state = await loadTimerState();
  if (!state) {
    updateTimerDisplay(null);
    return;
  }
  // Verify the tab still exists.
  let tab;
  try {
    tab = await chrome.tabs.get(state.tabId);
  } catch {
    await stopTimerSafe();
    return;
  }
  if (state.driver === "panel") startPanelInterval(state);
  $("timer-min").value = String(Math.floor(state.intervalSeconds / 60));
  $("timer-sec").value = String(state.intervalSeconds % 60);
  updateTimerDisplay(state);
}

// ---------- Feature 8: Forced refresh (clear cache, optional cookies) ----------

const hardRefresh = wrapErrors(async () => {
  const tab = await getActiveTab();
  if (isRestrictedUrl(tab.url)) {
    throw new Error("Cannot refresh/clear data for this page (" + tab.url + ").");
  }
  const url = new URL(tab.url);
  const origin = `${url.protocol}//${url.host}/`;

  const alsoCookies = $("chk-clear-cookies").checked;

  setStatus("Clearing cache…");
  await chrome.browsingData.removeCache({ origins: [origin] });

  if (alsoCookies) {
    const cookies = await chrome.cookies.getAll({ url: tab.url });
    for (const cookie of cookies) {
      await chrome.cookies.remove({
        url: `${cookie.secure ? "https" : "http"}://${cookie.domain.replace(/^\./, "")}${cookie.path}`,
        name: cookie.name,
        storeId: cookie.storeId,
      });
    }
    setStatus(`Cleared cache and ${cookies.length} cookie(s); reloading…`);
  }

  await chrome.tabs.reload(tab.id, { bypassCache: true });
  setStatus(
    alsoCookies ? "Cache and cookies cleared; tab reloaded." : "Cache cleared; tab reloaded.",
    "ok"
  );
});

// ---------- Wiring ----------

function wire() {
  $("btn-save-tabs-json").addEventListener("click", saveTabsJson);
  $("btn-save-tabs-txt").addEventListener("click", saveTabsTxt);
  $("btn-restore-tabs").addEventListener("click", restoreTabs);
  $("tab-file-input").addEventListener("change", wrapErrors(async (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = "";
    if (file) await handleTabFile(file);
  }));

  $("btn-cookies-refresh").addEventListener("click", refreshCookies);
  $("btn-cookies-export").addEventListener("click", exportCookiesNetscape);
  $("btn-cookies-copy").addEventListener("click", copyCookiesNetscape);
  $("btn-cookies-delete-all").addEventListener("click", deleteAllCookies);

  $("btn-screenshot").addEventListener("click", takeScreenshot);
  $("btn-pdf").addEventListener("click", savePdf);

  $("btn-print-friendly").addEventListener("click", applyPrinterFriendly);
  $("btn-print").addEventListener("click", openPrintDialog);
  $("btn-print-reset").addEventListener("click", removePrinterFriendly);

  $("btn-timer-start").addEventListener("click", startTimer);
  $("btn-timer-stop").addEventListener("click", stopTimer);

  $("btn-hard-refresh").addEventListener("click", hardRefresh);
}

document.addEventListener("DOMContentLoaded", () => {
  wire();
  rehydrateTimer();
  initialCookieCheck();
});