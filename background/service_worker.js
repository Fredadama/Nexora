/**
 * background/service_worker.js
 *
 * The Manifest V3 background service worker. Replaces the persistent
 * background page from MV2. Runs only when needed and is terminated
 * by the browser when idle.
 *
 * Responsibilities:
 *  - Listen for extension lifecycle events (install, update)
 *  - Handle cross-tab messaging between popup and content scripts
 *  - Manage chrome.storage reads/writes on behalf of other contexts
 *  - React to browser action clicks and tab events
 */

// ─── Install / Update lifecycle ─────────────────────────────────────────────

chrome.runtime.onInstalled.addListener(({ reason }) => {
  if (reason === chrome.runtime.OnInstalledReason.INSTALL) {
    console.log("[Nexora] Extension installed.");
    // Set default settings on first install
    chrome.storage.local.set({ sidebarEnabled: true, theme: "light" });
  } else if (reason === chrome.runtime.OnInstalledReason.UPDATE) {
    console.log("[Nexora] Extension updated.");
  }
});

// ─── Message Router ──────────────────────────────────────────────────────────

/**
 * Central message handler. All messages from popup.js and content.js
 * arrive here. Use `action` to route to the appropriate handler.
 *
 * Supported actions:
 *  - "TOGGLE_SIDEBAR"  → tell the active tab's content script to show/hide sidebar
 *  - "GET_SETTINGS"    → return current settings from storage
 *  - "SET_SETTINGS"    → persist updated settings to storage
 *  - "GET_PAGE_INFO"   → query the active tab for page metadata
 */
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const { action, payload } = message;

  switch (action) {
    case "TOGGLE_SIDEBAR":
      toggleSidebarOnActiveTab(sendResponse);
      return true; // keep channel open for async response

    case "GET_SETTINGS":
      chrome.storage.local.get(["sidebarEnabled", "theme"], (settings) => {
        sendResponse({ ok: true, settings });
      });
      return true;

    case "SET_SETTINGS":
      chrome.storage.local.set(payload, () => {
        sendResponse({ ok: true });
      });
      return true;

    case "GET_PAGE_INFO":
      getActiveTabInfo(sendResponse);
      return true;

    default:
      console.warn("[Nexora SW] Unknown action:", action);
      sendResponse({ ok: false, error: "Unknown action" });
  }
});

// ─── Helpers ─────────────────────────────────────────────────────────────────

/**
 * Send a TOGGLE_SIDEBAR message to the content script running in the
 * currently active tab. Falls back gracefully if no tab is found.
 */
async function toggleSidebarOnActiveTab(sendResponse) {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) {
      sendResponse({ ok: false, error: "No active tab found" });
      return;
    }

    const response = await chrome.tabs.sendMessage(tab.id, {
      action: "TOGGLE_SIDEBAR",
    });
    sendResponse({ ok: true, ...response });
  } catch (err) {
    console.error("[Nexora SW] toggleSidebarOnActiveTab error:", err);
    sendResponse({ ok: false, error: err.message });
  }
}

/**
 * Retrieve basic metadata about the currently active tab and return
 * it to whoever requested GET_PAGE_INFO.
 */
async function getActiveTabInfo(sendResponse) {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab) {
      sendResponse({ ok: false, error: "No active tab" });
      return;
    }
    sendResponse({
      ok: true,
      info: { id: tab.id, url: tab.url, title: tab.title },
    });
  } catch (err) {
    console.error("[Nexora SW] getActiveTabInfo error:", err);
    sendResponse({ ok: false, error: err.message });
  }
}

// ─── Tab event listeners ─────────────────────────────────────────────────────

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status === "complete" && tab.url?.startsWith("http")) {
    // Could be used to re-inject scripts or notify content about updates
    console.log("[Nexora SW] Tab fully loaded:", tab.url);
  }
});
