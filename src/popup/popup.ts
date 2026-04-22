// Chrome Robot - Popup Script

const toggle = document.getElementById('enable-toggle') as HTMLInputElement
const statusMessage = document.getElementById('status-message') as HTMLDivElement

function setStatusMessage(message: string, isError = false) {
  statusMessage.textContent = message
  statusMessage.className = isError ? 'error' : ''
}

// Fetch current status from background service worker on load
function loadStatus() {
  chrome.runtime.sendMessage({ type: 'GET_STATUS' }, (response) => {
    if (chrome.runtime.lastError) {
      setStatusMessage('Error: ' + chrome.runtime.lastError.message, true)
      return
    }
    if (response?.success) {
      toggle.checked = response.data.enabled
      setStatusMessage(response.data.enabled ? 'Extension is enabled' : 'Extension is disabled')
    } else {
      setStatusMessage('Error: ' + (response?.error ?? 'Unknown error'), true)
    }
  })
}

// Update status when toggle changes
toggle.addEventListener('change', () => {
  const enabled = toggle.checked
  setStatusMessage('Saving...')

  chrome.runtime.sendMessage({ type: 'SET_STATUS', payload: { enabled } }, (response) => {
    if (chrome.runtime.lastError) {
      setStatusMessage('Error: ' + chrome.runtime.lastError.message, true)
      toggle.checked = !enabled // revert
      return
    }
    if (response?.success) {
      setStatusMessage(enabled ? 'Extension is enabled' : 'Extension is disabled')
    } else {
      setStatusMessage('Error: ' + (response?.error ?? 'Unknown error'), true)
      toggle.checked = !enabled // revert
    }
  })
})

loadStatus()
