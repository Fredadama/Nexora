/**
 * sidebar/sidebar.js
 *
 * Logic for the injected sidebar page (loaded inside an iframe by content.js).
 *
 * Responsibilities:
 *  - Tab switching (Chat / Summary / Tools)
 *  - Chat UI: append messages, auto-resize textarea, send stubs
 *  - Summary UI: request page text from content script via postMessage,
 *    then render a stub summary
 *  - Tools UI: wire up tool card actions
 *  - Relay CLOSE_SIDEBAR to the parent content script via postMessage
 */

(function () {
  "use strict";

  // ─── Helpers ─────────────────────────────────────────────────────────────

  /**
   * Post a message to the parent content script (the host page).
   * The content script listens for `source: "nexora-sidebar"`.
   */
  function postToContent(type, payload = {}) {
    window.parent.postMessage({ source: "nexora-sidebar", type, payload }, "*");
  }

  // ─── Tab switching ────────────────────────────────────────────────────────

  const tabBtns = document.querySelectorAll(".tab-btn");
  const panels = document.querySelectorAll(".panel");

  tabBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = btn.dataset.tab;

      tabBtns.forEach((b) => b.classList.remove("active"));
      panels.forEach((p) => p.classList.remove("active"));

      btn.classList.add("active");
      document.getElementById(`panel-${target}`)?.classList.add("active");
    });
  });

  // ─── Close button ─────────────────────────────────────────────────────────

  document.getElementById("close-btn").addEventListener("click", () => {
    postToContent("CLOSE_SIDEBAR");
  });

  // ─── Chat panel ───────────────────────────────────────────────────────────

  const messageList = document.getElementById("message-list");
  const chatInput = document.getElementById("chat-input");
  const sendBtn = document.getElementById("send-btn");

  function appendMessage(role, text) {
    const wrapper = document.createElement("div");
    wrapper.className = `message ${role}`;

    const bubble = document.createElement("div");
    bubble.className = "message-bubble";
    bubble.textContent = text;

    wrapper.appendChild(bubble);
    messageList.appendChild(wrapper);
    messageList.scrollTop = messageList.scrollHeight;
  }

  function handleSend() {
    const text = chatInput.value.trim();
    if (!text) return;

    appendMessage("user", text);
    chatInput.value = "";
    autoResize(chatInput);

    // Stub: echo a placeholder assistant reply.
    // Replace this with a real API call (e.g. to the service worker → Claude).
    setTimeout(() => {
      appendMessage(
        "assistant",
        `You said: "${text}"\n\n(Connect this to your AI backend to get real responses.)`
      );
    }, 400);
  }

  sendBtn.addEventListener("click", handleSend);

  chatInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  });

  // Auto-resize textarea as the user types
  function autoResize(el) {
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
  }

  chatInput.addEventListener("input", () => autoResize(chatInput));

  // ─── Summary panel ────────────────────────────────────────────────────────

  const summarizeBtn = document.getElementById("summarize-btn");
  const summaryOutput = document.getElementById("summary-output");

  summarizeBtn.addEventListener("click", () => {
    summaryOutput.innerHTML = `<p class="placeholder-text">Fetching page text…</p>`;
    // Ask the content script for the page's text
    postToContent("GET_PAGE_TEXT");
  });

  /**
   * Receive PAGE_TEXT from the content script (via postMessage).
   */
  window.addEventListener("message", (event) => {
    if (event.data?.source !== "nexora-content") return;
    const { type, payload } = event.data;

    if (type === "PAGE_TEXT") {
      const preview = payload.text
        ? payload.text.slice(0, 300).replace(/\s+/g, " ") + "…"
        : "No readable text found on this page.";

      summaryOutput.innerHTML = "";
      const p = document.createElement("p");
      // Stub summary — swap with a real summarisation call
      p.textContent = `[Stub summary] First 300 chars: "${preview}"`;
      summaryOutput.appendChild(p);
    }
  });

  // ─── Tools panel ──────────────────────────────────────────────────────────

  document.getElementById("tool-copy-text").addEventListener("click", () => {
    postToContent("GET_PAGE_TEXT");
    // In a real implementation you would wait for PAGE_TEXT and copy it.
    showToast("Page text requested — connect to clipboard API.");
  });

  document.getElementById("tool-highlight").addEventListener("click", () => {
    showToast("Highlight tool — stub. Implement via content script.");
  });

  document.getElementById("tool-screenshot").addEventListener("click", () => {
    showToast("Screenshot tool — use chrome.tabs.captureVisibleTab in SW.");
  });

  document.getElementById("tool-share").addEventListener("click", () => {
    navigator.clipboard
      .writeText(window.location.href)
      .then(() => showToast("Link copied!"))
      .catch(() => showToast("Could not copy link."));
  });

  // ─── Toast notification (lightweight) ────────────────────────────────────

  function showToast(message) {
    const existing = document.getElementById("nexora-toast");
    if (existing) existing.remove();

    const toast = document.createElement("div");
    toast.id = "nexora-toast";
    toast.textContent = message;
    toast.style.cssText = `
      position: fixed;
      bottom: 16px;
      left: 50%;
      transform: translateX(-50%);
      background: #18181b;
      color: #fff;
      padding: 8px 14px;
      border-radius: 8px;
      font-size: 12px;
      z-index: 9999;
      opacity: 0;
      transition: opacity 0.2s;
      pointer-events: none;
      max-width: 90%;
      text-align: center;
    `;
    document.body.appendChild(toast);

    requestAnimationFrame(() => {
      toast.style.opacity = "1";
      setTimeout(() => {
        toast.style.opacity = "0";
        setTimeout(() => toast.remove(), 250);
      }, 2500);
    });
  }
})();
