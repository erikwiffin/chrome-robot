// Chrome Robot - Content Script
// IIFE with double-injection guard

;(function () {
  if ((window as Window & { __chromeRobotInjected?: boolean }).__chromeRobotInjected) {
    return
  }
  ;(window as Window & { __chromeRobotInjected?: boolean }).__chromeRobotInjected = true

  console.log('[Chrome Robot] Content script loaded on:', window.location.href)

  // Listen for messages from the background service worker or popup
  chrome.runtime.onMessage.addListener((request, _sender, sendResponse) => {
    if (request.type === 'PING') {
      sendResponse({ success: true, url: window.location.href })
      return true
    }
  })

  // MutationObserver skeleton for watching DOM changes
  const observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      if (mutation.type === 'childList' && mutation.addedNodes.length > 0) {
        // Handle DOM changes here
      }
    }
  })

  observer.observe(document.body, {
    childList: true,
    subtree: true,
  })
})()
