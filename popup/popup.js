/**
 * popup/popup.js
 *
 * Logic for the browser-action popup UI.
 *
 * Responsibilities:
 *  - Load and display the current tab's title and URL
 *  - Read persisted settings from chrome.storage and populate form controls
 *  - Send a TOGGLE_SIDEBAR message to the service worker when the button
 *    is clicked (the SW forwards it to the content script)
 *  - Persist theme and sidebar-enabled settings back to chrome.storage
 */

(async function () {
  "use strict";

  // ─── DOM refs ─────────────────────────────────────────────────────────────

  const pageTitleEl = document.getElementById("page-title");
  const pageUrlEl = document.getElementById("page-url");
  const toggleBtn = document.getElementById("toggle-sidebar-btn");
  const themeSelect = document.getElementById("theme-select");
  const sidebarToggle = document.getElementById("sidebar-toggle");

  // ─── Load page info ────────────────────────────────────────────────────────

  async function loadPageInfo() {
    try {
      const response = await sendMessage({ action: "GET_PAGE_INFO" });
      if (response?.ok && response.info) {
        pageTitleEl.textContent = response.info.title || "Untitled";
        pageUrlEl.textContent = response.info.url || "";
        pageUrlEl.title = response.info.url || "";
      }
    } catch {
      pageTitleEl.textContent = "Unable to load page info";
    }
  }

  // ─── Load settings ─────────────────────────────────────────────────────────

  async function loadSettings() {
    try {
      const response = await sendMessage({ action: "GET_SETTINGS" });
      if (response?.ok && response.settings) {
        const { sidebarEnabled, theme } = response.settings;
        sidebarToggle.checked = sidebarEnabled !== false; // default true
        themeSelect.value = theme ?? "light";
        updateToggleButtonLabel(sidebarEnabled !== false);
      }
    } catch {
      /* use defaults */
    }
  }

  // ─── Sidebar toggle button ─────────────────────────────────────────────────

  toggleBtn.addEventListener("click", async () => {
    try {
      const response = await sendMessage({ action: "TOGGLE_SIDEBAR" });
      if (response?.ok) {
        updateToggleButtonLabel(response.sidebarVisible);
      }
    } catch (err) {
      console.error("[Nexora Popup] Toggle sidebar failed:", err);
    }
  });

  function updateToggleButtonLabel(isVisible) {
    toggleBtn.textContent = isVisible ? "Close Sidebar" : "Open Sidebar";
  }

  // ─── Theme setting ─────────────────────────────────────────────────────────

  themeSelect.addEventListener("change", () => {
    const theme = themeSelect.value;
    sendMessage({ action: "SET_SETTINGS", payload: { theme } });
  });

  // ─── Sidebar-enabled toggle ────────────────────────────────────────────────

  sidebarToggle.addEventListener("change", () => {
    const sidebarEnabled = sidebarToggle.checked;
    sendMessage({ action: "SET_SETTINGS", payload: { sidebarEnabled } });
  });

  // ─── Utility ──────────────────────────────────────────────────────────────

  /**
   * Promise wrapper around chrome.runtime.sendMessage so we can use
   * async/await throughout this file.
   */
  function sendMessage(message) {
    return new Promise((resolve, reject) => {
      chrome.runtime.sendMessage(message, (response) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
        } else {
          resolve(response);
        }
      });
    });
  }

  // ─── Init ─────────────────────────────────────────────────────────────────

  await Promise.all([loadPageInfo(), loadSettings()]);
})();
