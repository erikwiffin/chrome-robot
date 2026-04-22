// Chrome Robot - Background Service Worker (MV3)
// All addListener calls must be at top level (not inside async functions)

interface Status {
  enabled: boolean
}

interface MessageRequest {
  type: 'GET_STATUS' | 'SET_STATUS'
  payload?: Partial<Status>
}

interface MessageResponse {
  success: boolean
  data?: Status
  error?: string
}

// Initialize storage with defaults on install
chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.set({ enabled: false }, () => {
    console.log('[Chrome Robot] Extension installed, storage initialized.')
  })
})

// Handle messages from content scripts and popup
chrome.runtime.onMessage.addListener(
  (
    request: MessageRequest,
    _sender: chrome.runtime.MessageSender,
    sendResponse: (response: MessageResponse) => void
  ) => {
    if (request.type === 'GET_STATUS') {
      chrome.storage.local.get(['enabled'], (result) => {
        if (chrome.runtime.lastError) {
          sendResponse({ success: false, error: chrome.runtime.lastError.message })
          return
        }
        sendResponse({ success: true, data: { enabled: result['enabled'] ?? false } })
      })
      // Return true to keep the message channel open for async sendResponse
      return true
    }

    if (request.type === 'SET_STATUS' && request.payload !== undefined) {
      const { enabled } = request.payload
      chrome.storage.local.set({ enabled }, () => {
        if (chrome.runtime.lastError) {
          sendResponse({ success: false, error: chrome.runtime.lastError.message })
          return
        }
        sendResponse({ success: true, data: { enabled: enabled ?? false } })
      })
      return true
    }

    sendResponse({ success: false, error: 'Unknown message type' })
  }
)
