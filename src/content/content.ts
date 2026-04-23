// Chrome Robot - Content Script
// IIFE with double-injection guard

(function () {
  if (
    (window as Window & { __chromeRobotInjected?: boolean })
      .__chromeRobotInjected
  ) {
    return;
  }
  (
    window as Window & { __chromeRobotInjected?: boolean }
  ).__chromeRobotInjected = true;

  console.log("[Chrome Robot] Content script loaded on:", window.location.href);

  // ---------- Picker state ----------
  type PickerState = "idle" | "picking" | "converting";
  let pickerState: PickerState = "idle";

  let indicatorEl: HTMLDivElement | null = null;
  let currentHighlighted: HTMLElement | null = null;
  let savedOutline = "";
  let savedBgColor = "";

  // ---------- Indicator bar ----------
  function showIndicator(text: string): void {
    if (!indicatorEl) {
      indicatorEl = document.createElement("div");
      indicatorEl.id = "chrome-robot-indicator";
      Object.assign(indicatorEl.style, {
        position: "fixed",
        top: "0",
        left: "0",
        width: "100%",
        padding: "8px 16px",
        background: "#1a73e8",
        color: "#fff",
        fontSize: "14px",
        fontFamily: "sans-serif",
        zIndex: "2147483647",
        boxSizing: "border-box",
        textAlign: "center",
      });
      document.documentElement.appendChild(indicatorEl);
    }
    indicatorEl.textContent = text;
  }

  function removeIndicator(): void {
    if (indicatorEl) {
      indicatorEl.remove();
      indicatorEl = null;
    }
  }

  // ---------- Error overlay ----------
  function showError(message: string): void {
    const el = document.createElement("div");
    Object.assign(el.style, {
      position: "fixed",
      bottom: "16px",
      right: "16px",
      maxWidth: "320px",
      padding: "12px 16px",
      background: "#d93025",
      color: "#fff",
      fontSize: "13px",
      fontFamily: "sans-serif",
      borderRadius: "4px",
      zIndex: "2147483647",
      boxShadow: "0 2px 8px rgba(0,0,0,0.3)",
    });
    el.textContent = message;
    document.documentElement.appendChild(el);
    setTimeout(() => el.remove(), 4000);
  }

  // ---------- Highlight helpers ----------
  function highlightElement(el: HTMLElement): void {
    savedOutline = el.style.outline;
    savedBgColor = el.style.backgroundColor;
    el.style.outline = "2px solid #1a73e8";
    el.style.backgroundColor = "rgba(26,115,232,0.08)";
    currentHighlighted = el;
  }

  function unhighlightElement(el: HTMLElement): void {
    el.style.outline = savedOutline;
    el.style.backgroundColor = savedBgColor;
    currentHighlighted = null;
  }

  // ---------- Event handlers ----------
  function handleMouseOver(e: MouseEvent): void {
    const target = e.target as HTMLElement;
    if (!target || target === indicatorEl) return;
    if (currentHighlighted && currentHighlighted !== target) {
      unhighlightElement(currentHighlighted);
    }
    highlightElement(target);
  }

  function handleMouseOut(e: MouseEvent): void {
    const target = e.target as HTMLElement;
    if (!target || target === indicatorEl) return;
    if (currentHighlighted === target) {
      unhighlightElement(target);
    }
  }

  function handleClick(e: MouseEvent): void {
    e.preventDefault();
    e.stopPropagation();

    const target = e.target as HTMLElement;
    if (target === indicatorEl) return;

    if (currentHighlighted) {
      unhighlightElement(currentHighlighted);
    }

    removePickerListeners();
    pickerState = "converting";
    showIndicator("Converting — please wait\u2026");

    chrome.runtime.sendMessage({
      type: "ELEMENT_SELECTED",
      payload: { innerHTML: target.innerHTML, pageTitle: document.title },
    });
  }

  function handleKeyDown(e: KeyboardEvent): void {
    if (e.key === "Escape") {
      if (currentHighlighted) {
        unhighlightElement(currentHighlighted);
      }
      removePickerListeners();
      removeIndicator();
      pickerState = "idle";
    }
  }

  // ---------- Picker lifecycle ----------
  function removePickerListeners(): void {
    document.removeEventListener("mouseover", handleMouseOver);
    document.removeEventListener("mouseout", handleMouseOut);
    document.removeEventListener("click", handleClick, true);
    document.removeEventListener("keydown", handleKeyDown);
  }

  function enterPickerMode(): void {
    if (pickerState !== "idle") {
      // Force-reset from a stuck state (e.g. previous conversion failed)
      removePickerListeners();
      removeIndicator();
      if (currentHighlighted) {
        unhighlightElement(currentHighlighted);
      }
      pickerState = "idle";
    }
    pickerState = "picking";
    showIndicator(
      "Element Picker Active \u2014 Click to select | Esc to cancel",
    );
    document.addEventListener("mouseover", handleMouseOver);
    document.addEventListener("mouseout", handleMouseOut);
    document.addEventListener("click", handleClick, true);
    document.addEventListener("keydown", handleKeyDown);
  }

  // ---------- Download ----------
  function downloadMarkdown(markdown: string, filename: string): void {
    const blob = new Blob([markdown], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 100);
  }

  // ---------- Message listener ----------
  chrome.runtime.onMessage.addListener((request, _sender, sendResponse) => {
    if (request.type === "PING") {
      sendResponse({ success: true, url: window.location.href });
      return true;
    }

    if (request.type === "ENTER_PICKER_MODE") {
      enterPickerMode();
      return false;
    }

    if (request.type === "TRIGGER_DOWNLOAD") {
      const { markdown, filename } = request.payload as {
        markdown: string;
        filename: string;
      };
      removeIndicator();
      pickerState = "idle";
      downloadMarkdown(markdown, filename);
      return false;
    }

    if (request.type === "SHOW_ERROR") {
      const { message } = request.payload as { message: string };
      removeIndicator();
      pickerState = "idle";
      showError(message);
      return false;
    }
  });

  // MutationObserver skeleton for watching DOM changes
  const observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      if (mutation.type === "childList" && mutation.addedNodes.length > 0) {
        // Handle DOM changes here
      }
    }
  });

  observer.observe(document.body, {
    childList: true,
    subtree: true,
  });
})();
