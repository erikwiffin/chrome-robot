# Chrome Robot

A personal Chrome extension (Manifest V3) with two right-click tools:

- **Convert to Markdown**: pick any element on a page and Claude converts it to a
  Markdown file, which is downloaded and named after the page title.
- **Open page / link in Firefox** (macOS): sends the current page or a link to Firefox
  through a small native messaging host.

## Setup

Requires Node.js 20.19+ (or 22.12+) and Chrome.

```bash
npm install
npm run build
```

Then load it in Chrome:

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and choose this project's `dist/` folder.
3. Click the toolbar icon to open the options page, and add your Anthropic API key
   (create one in the [Claude Console](https://platform.claude.com/settings/keys)).
   You can also pick the conversion model there. The default is Claude Haiku 5.5.

### Open in Firefox (optional, macOS only)

Copy the extension ID from `chrome://extensions`, then:

```bash
npm run install-native-host -- <EXTENSION_ID>            # add --debug to log to ~/Library/Logs
npm run install-native-host -- --uninstall
```

Reload the extension afterwards. The ID of an unpacked extension depends on its folder,
so run the install again if you move the project.

## Using it

- **Convert to Markdown**: right-click anywhere and choose *Convert to Markdown*. Hover
  to highlight an element, click to convert it, or press Esc to cancel. A toast confirms
  the download. If the output hit the model's length limit, the partial file is still
  saved, with a note at the end, and you get a warning.
- **Open page in Firefox** works anywhere; **Open link in Firefox** appears when you
  right-click a link.
- Errors that can't be shown on the page (for example on `chrome://` pages, or when the
  native host isn't installed) appear as a red **!** on the toolbar icon. Hover it to
  read the message.

## Development

```bash
npm run dev         # rebuild dist/ on every change; then reload the extension
npm run check       # typecheck + lint + unit tests
npm run test:e2e    # load dist/ in headless Chromium and run the real flows
```

`test:e2e` mocks the Anthropic API, so it needs no key. It needs Chromium or Chrome for
Testing (set `CHROME_PATH`); branded Google Chrome won't load unpacked extensions under
automation.

### Debugging

- **Service worker**: `chrome://extensions` → Chrome Robot → *Inspect views: service worker*
- **Picker**: DevTools on the page you're picking from
- **Options page**: right-click it → *Inspect*

## How it works

```
src/
├── background/              Service worker
│   ├── index.ts             Event routing only: menus, toolbar click, messages
│   ├── menus.ts             Context menu definitions
│   ├── badge.ts             Error reporting via the toolbar badge
│   └── features/
│       ├── markdown.ts      Inject picker → convert → chrome.downloads
│       └── firefox.ts       Native messaging call
├── content/                 Injected into the page on demand (not on every page)
│   ├── picker.ts            Element picker state machine
│   ├── overlay.ts           Highlight, status bar, toasts in a closed Shadow DOM
│   └── clean-html.ts        Strips script/style/svg/comments before sending
├── lib/
│   ├── anthropic.ts         Claude call (streaming, truncation, errors)
│   └── filename.ts          Safe download names
├── options/                 Options page (React + DaisyUI)
└── shared/
    ├── messages.ts          Typed messages between picker and background
    └── settings.ts          Typed chrome.storage settings + model list
native-host/                 macOS native messaging host + manifest template
scripts/                     Native host installer, icon generator
tests/                       Vitest unit tests; e2e/ for the browser test
```

Conversion flow: the context menu click grants `activeTab`; the background injects
`content/picker.ts` with `chrome.scripting`. The picker sends the cleaned `outerHTML` of
the chosen element, and the background calls Claude through `@anthropic-ai/sdk`,
downloads the result and replies with the filename.

To change the icon, replace `assets/icon-source.png` and run `npm run generate-icons`.
