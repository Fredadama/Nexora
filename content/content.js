/**
 * content/content.js
 *
 * Content script injected into every page that matches the host_permissions
 * defined in manifest.json. Runs in the page's context (isolated world by
 * default) and has direct access to the DOM.
 *
 * Responsibilities:
 *  - Mount and unmount the injected sidebar iframe
 *  - Listen for TOGGLE_SIDEBAR messages from the service worker
 *  - Relay page context data back to the sidebar via postMessage
 *  - Apply host-page body shift when the sidebar is open
 */

(function () {
  "use strict";

  // Guard against duplicate injection (e.g., dynamic SPA navigations)
  if (window.__nexoraContentLoaded) return;
  window.__nexoraContentLoaded = true;

  // ─── Constants ─────────────────────────────────────────────────────────────

  const SIDEBAR_WIDTH = "360px";
  const SIDEBAR_ID = "nexora-sidebar-container";
  const SIDEBAR_IFRAME_ID = "nexora-sidebar-iframe";

  // Build the URL of the sidebar HTML page (a web-accessible resource)
  const SIDEBAR_URL = chrome.runtime.getURL("sidebar/sidebar.html");

  // ─── State ─────────────────────────────────────────────────────────────────

  let sidebarVisible = false;

  // ─── Sidebar mount / unmount ────────────────────────────────────────────────

  function createSidebar() {
    if (document.getElementById(SIDEBAR_ID)) return; // already exists

    // Wrapper div — positions the iframe fixed to the right edge
    const container = document.createElement("div");
    container.id = SIDEBAR_ID;
    container.style.cssText = `
      position: fixed;
      top: 0;
      right: 0;
      width: ${SIDEBAR_WIDTH};
      height: 100%;
      z-index: 2147483647;
      box-shadow: -4px 0 16px rgba(0,0,0,0.18);
      transition: transform 0.28s cubic-bezier(0.4,0,0.2,1);
      transform: translateX(100%);
      border: none;
    `;

    // Iframe loads the sidebar HTML page from extension resources
    const iframe = document.createElement("iframe");
    iframe.id = SIDEBAR_IFRAME_ID;
    iframe.src = SIDEBAR_URL;
    iframe.style.cssText = `
      width: 100%;
      height: 100%;
      border: none;
      background: transparent;
    `;
    iframe.allow = "clipboard-read; clipboard-write";

    container.appendChild(iframe);
    document.body.appendChild(container);

    // Listen for messages from the sidebar iframe
    window.addEventListener("message", onSidebarMessage);
  }

  function showSidebar() {
    createSidebar();
    const container = document.getElementById(SIDEBAR_ID);
    if (!container) return;
    container.style.transform = "translateX(0)";
    document.body.style.transition = "margin-right 0.28s cubic-bezier(0.4,0,0.2,1)";
    document.body.style.marginRight = SIDEBAR_WIDTH;
    sidebarVisible = true;
  }

  function hideSidebar() {
    const container = document.getElementById(SIDEBAR_ID);
    if (!container) return;
    container.style.transform = "translateX(100%)";
    document.body.style.marginRight = "0";
    sidebarVisible = false;
  }

  function toggleSidebar() {
    sidebarVisible ? hideSidebar() : showSidebar();
    return { sidebarVisible };
  }

  // ─── Message handling ────────────────────────────────────────────────────────

  /**
   * Receive messages from the background service worker.
   */
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    const { action } = message;

    if (action === "TOGGLE_SIDEBAR") {
      const state = toggleSidebar();
      sendResponse({ ok: true, ...state });
      return true;
    }

    if (action === "GET_SELECTION") {
      const selectedText = window.getSelection()?.toString() ?? "";
      sendResponse({ ok: true, selectedText });
      return true;
    }
  });

  /**
   * Receive postMessage events sent from within the sidebar iframe.
   * The sidebar communicates back to the page through postMessage because
   * cross-origin iframes cannot call chrome.runtime directly without
   * being listed as an extension page.
   */
  function onSidebarMessage(event) {
    // Only trust messages that originate from our extension
    if (!event.data?.source === "nexora-sidebar") return;

    const { type, payload } = event.data;

    switch (type) {
      case "CLOSE_SIDEBAR":
        hideSidebar();
        break;

      case "GET_PAGE_TEXT": {
        // Return the visible text content of the page to the sidebar
        const text = document.body.innerText ?? "";
        const iframe = document.getElementById(SIDEBAR_IFRAME_ID);
        iframe?.contentWindow?.postMessage(
          { source: "nexora-content", type: "PAGE_TEXT", payload: { text } },
          "*"
        );
        break;
      }

      default:
        break;
    }
  }
})();
