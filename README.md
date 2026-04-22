# Chrome Robot

A TypeScript Chrome Extension (Manifest V3) scaffold built with Vite and `@crxjs/vite-plugin`.

## Requirements

- Node.js 18+
- Google Chrome

## Setup

```bash
npm install
npm run generate-icons
```

## Development

Run in watch mode — rebuilds to `dist/` on every file change:

```bash
npm run dev
```

## Production Build

```bash
npm run build
```

## Local Install in Chrome

1. Open `chrome://extensions` in Chrome
2. Enable **Developer mode** (toggle in the top-right corner)
3. Click **Load unpacked**
4. Select the `dist/` folder in this project

### After Making Changes

- If using watch mode (`npm run dev`), the `dist/` folder updates automatically.
- Reload the extension from `chrome://extensions` by clicking the refresh icon on the extension card.

## Project Structure

```
chrome-robot/
├── manifest.json              # MV3 manifest (source of truth for CRXJS)
├── vite.config.ts             # Vite + CRXJS configuration
├── tsconfig.json              # TypeScript configuration
├── scripts/
│   └── generate-icons.mjs    # Generates placeholder PNG icons
├── public/                    # Static assets copied to dist/
│   ├── icon16.png
│   ├── icon32.png
│   ├── icon48.png
│   └── icon128.png
└── src/
    ├── background/
    │   └── background.ts      # MV3 service worker
    ├── content/
    │   └── content.ts         # Content script (runs on all pages)
    └── popup/
        ├── popup.html         # Popup UI
        └── popup.ts           # Popup logic
```

## Debugging

- **Background service worker**: `chrome://extensions` → Chrome Robot → "Inspect views: service worker"
- **Content script**: Open DevTools (F12) on any page → Console tab; look for `[Chrome Robot]` messages
- **Popup**: Right-click the extension icon in the toolbar → "Inspect Popup"
