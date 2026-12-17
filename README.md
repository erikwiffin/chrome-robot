# Chrome Robot

A personal Chrome extension (Manifest V3) with three right-click tools:

- **Convert to Markdown**: pick any element on a page and Claude converts it to a
  Markdown file, which is downloaded and named after the page title.
- **Detect AI text**: scores selected text with GPTTrace's
  [Ettin-1B v8s](https://huggingface.co/nakas/gpttrace-v8s-1b) detector, running locally
  (Apple GPU via PyTorch MPS). The text never leaves your machine.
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
3. Click the toolbar icon to open the sidebar, go to **Settings**, and add your Anthropic API key
   (create one in the [Claude Console](https://platform.claude.com/settings/keys)).
   You can also pick the conversion model there. The default is Claude Haiku 5.5.

### Detect AI text (optional, macOS or Linux)

Needs [uv](https://docs.astral.sh/uv/) (`brew install uv`) or Python 3.11+. Copy the
extension ID from `chrome://extensions` (the sidebar's Settings tab also shows the full command), then:

```bash
npm run install-detector -- <EXTENSION_ID>
npm run install-detector -- --uninstall
```

This creates a Python environment in `~/Library/Application Support/chrome-robot/detector`
and registers a native messaging host. It also downloads the model (4.1 GB, pinned to a
commit) into the standard Hugging Face cache, so other tools can reuse it. The cache is
`$HF_HUB_CACHE`, or `$HF_HOME/hub`, or `~/.cache/huggingface/hub`, and the installer bakes
the resolved path into the host's launcher. After installing, use **Check detector** on the
sidebar's Settings tab to confirm it works.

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
- **Detect AI text**: select text, right-click it and choose *Detect AI text*. A card
  shows the **AI likelihood** and a verdict. *Show details* opens the sidebar, which has
  everything the model returned: raw logits and probabilities per chunk, normalization,
  model, device, timing and the raw JSON. An open sidebar follows each new check, and
  keeps the last 10 until the browser closes. The first check loads the model (a few
  seconds). After 10 minutes without a check, the detector process exits and frees its
  memory (about 5 GB); the next check starts it again.

  The sidebar highlights the text in two ways:
  - **Explain with the model** re-scores each chunk with one sentence left out (one
    model pass per sentence). Sentences whose removal lowers the score are shaded red
    (they push towards AI), and those that raise it are shaded green. *What drives the
    score* lists the strongest ones; click one to jump to it.
  - **Writing cues** underline GPTTrace's pattern checks (`src/vendor/gpttrace`, MIT),
    many taken from Wikipedia's *Signs of AI writing*: "delve", "plays a pivotal role",
    "not just X, but Y", leftover chatbot phrases, invisible characters, and so on. There
    are also sentence statistics such as burstiness. They are hints only: on GPTTrace's
    data they reach an AUC of about 0.8, so the score never uses them.

  The likelihood is calibrated to keep false positives down. The model's raw softmax
  flags a lot of human writing, especially formal prose by non-native writers. So the
  logit is shifted so that 50% sits at the model card's calibrated threshold (logit 9.3),
  where 1% of human texts are flagged. *Likely AI* means logit ≥ 9.3, *AI* means ≥ 10.7
  (0.5% of human texts). The model reads 512 tokens at a time. Longer selections are
  split into equal chunks, and the overall score is the token-weighted mean of the chunk
  logits. Under 150 words the score is unreliable, and the card says so.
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

`test:e2e` mocks the Anthropic API, so it needs no key. It checks the detector against a
stand-in native host. Set `DETECTOR_HOST=<path to ai-detector-host.sh>` to use the
installed real model instead. It needs Chromium or Chrome for
Testing (set `CHROME_PATH`); branded Google Chrome won't load unpacked extensions under
automation.

### Debugging

- **Service worker**: `chrome://extensions` → Chrome Robot → *Inspect views: service worker*
- **Picker**: DevTools on the page you're picking from
- **Sidebar**: right-click inside it → *Inspect*

## How it works

```
src/
├── background/              Service worker
│   ├── index.ts             Event routing only: menus, toolbar click, messages
│   ├── menus.ts             Context menu definitions
│   ├── badge.ts             Error reporting via the toolbar badge
│   └── features/
│       ├── markdown.ts      Inject picker → convert → chrome.downloads
│       ├── detect.ts        Detection requests, stored results, details tab
│       ├── detector-host.ts Long-lived native port to the detector
│       └── firefox.ts       Native messaging call
├── content/                 Injected into the page on demand (not on every page)
│   ├── picker.ts            Element picker state machine
│   ├── detect.ts            Reads the selection, shows the result card
│   ├── overlay.ts           Highlight, status bar, toasts in a closed Shadow DOM
│   └── clean-html.ts        Strips script/style/svg/comments before sending
├── lib/
│   ├── anthropic.ts         Claude call (streaming, truncation, errors)
│   └── filename.ts          Safe download names
├── sidepanel/               Sidebar (React + DaisyUI): AI check view, settings
├── vendor/gpttrace/         GPTTrace's writing-cue checks (MIT, unchanged)
└── shared/
    ├── messages.ts          Typed messages between content scripts, pages and background
    ├── detection.ts         Detector output types, calibration and verdicts
    └── settings.ts          Typed chrome.storage settings + model list
detector/                    Python native host for AI-text detection (model, protocol, tests)
native-host/                 macOS native messaging host + manifest template
scripts/                     Native host installer, icon generator
tests/                       Vitest unit tests; e2e/ for the browser test
```

Conversion flow: the context menu click grants `activeTab`; the background injects
`content/picker.ts` with `chrome.scripting`. The picker sends the cleaned `outerHTML` of
the chosen element, and the background calls Claude through `@anthropic-ai/sdk`,
downloads the result and replies with the filename.

To change the icon, replace `assets/icon-source.png` and run `npm run generate-icons`.
