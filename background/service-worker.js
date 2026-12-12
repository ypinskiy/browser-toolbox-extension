// Browser Toolbox — service worker.
// Responsibilities: open the side panel on action click, drive the auto-refresh
// timer via chrome.alarms (for intervals >= 30s), and stop the timer when its
// target tab is closed. No state is kept in global variables — everything
// lives in chrome.storage.local.

"use strict";

const TIMER_ALARM = "auto-refresh";
const TIMER_STATE_KEY = "autoRefreshTimer";

// Open the side panel when the user clicks the action icon.
// Explicit onClicked handling (instead of setPanelBehavior's
// openPanelOnActionClick) is deterministic across Chrome versions and lets
// us fall back to a full tab if the panel refuses to open.
chrome.action.onClicked.addListener(async (tab) => {
  try {
    await chrome.sidePanel.open({ windowId: tab.windowId });
  } catch (err) {
    console.error("Could not open side panel, falling back to a tab:", err);
    await chrome.tabs.create({
      url: chrome.runtime.getURL("sidepanel/sidepanel.html"),
    });
  }
});

async function loadTimerState() {
  const data = await chrome.storage.local.get(TIMER_STATE_KEY);
  return data[TIMER_STATE_KEY] || null;
}

async function clearTimerState() {
  await chrome.alarms.clear(TIMER_ALARM);
  await chrome.storage.local.set({ [TIMER_STATE_KEY]: null });
}

// Alarm-driven auto-refresh (interval >= 30s; the panel drives shorter ones).
chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== TIMER_ALARM) return;
  const state = await loadTimerState();
  if (!state) return;
  try {
    await chrome.tabs.reload(state.tabId, { bypassCache: false });
  } catch {
    // Tab is gone — stop the timer.
    await clearTimerState();
  }
});

// Stop the timer automatically when its target tab is closed.
chrome.tabs.onRemoved.addListener(async (tabId) => {
  const state = await loadTimerState();
  if (state && state.tabId === tabId) {
    await clearTimerState();
  }
});

// If the extension updates/reloads, make sure a stale alarm doesn't fire
// against a dead tab without state.
chrome.runtime.onInstalled.addListener(async () => {
  const state = await loadTimerState();
  if (!state) {
    await chrome.alarms.clear(TIMER_ALARM);
  }
});