// End-to-end check of the built extension (dist/) in headless Chromium.
// The Anthropic API is mocked by intercepting the service worker's fetch,
// so no API key or network access is needed.
//
//   npm run build && CHROME_PATH=/path/to/chromium npm run test:e2e
//
// The AI-text detector is checked against a stand-in native host with a
// fixed score. Set DETECTOR_HOST to an installed launcher (see
// scripts/install-detector.sh) to run the real model instead.
//
// Needs Chromium or Chrome for Testing: branded Google Chrome no longer
// loads unpacked extensions from automation.
import puppeteer from "puppeteer-core";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const distSrc = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "dist");
const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "chrome-robot-e2e-"));
const executablePath =
  process.env.CHROME_PATH ??
  ["/usr/bin/chromium", "/usr/bin/chromium-browser", "/Applications/Chromium.app/Contents/MacOS/Chromium"].find((p) => fs.existsSync(p));
if (!executablePath) {
  console.error("Set CHROME_PATH to a Chromium or Chrome for Testing binary.");
  process.exit(1);
}
if (!fs.existsSync(path.join(distSrc, "manifest.json"))) {
  console.error("Build first: npm run build");
  process.exit(1);
}
const ext = path.join(outDir, "ext");
const downloads = path.join(outDir, "downloads");
fs.cpSync(distSrc, ext, { recursive: true });
fs.mkdirSync(downloads, { recursive: true });
// Test-only: grant host access, since automation can't click the context
// menu that grants activeTab in real use.
const manifest = JSON.parse(fs.readFileSync(path.join(ext, "manifest.json"), "utf8"));
manifest.host_permissions.push("http://127.0.0.1/*");
fs.writeFileSync(path.join(ext, "manifest.json"), JSON.stringify(manifest));

const server = http.createServer((req, res) => {
  res.setHeader("content-type", "text/html");
  res.end(`<!doctype html><title>Test: Page/One</title>
    <style>* { pointer-events: auto !important } chrome-robot-overlay { display:none !important }</style>
    <h1>Header</h1>
    <article id="target" style="margin:40px;padding:20px;width:300px">
      <h2>Hello</h2><p>World <b>bold</b></p><script>var x=1</script><!-- secret --><svg><circle r="1"/></svg>
    </article>
    <script>window.clicks = 0; document.addEventListener("click", () => window.clicks++);</script>`);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const pageUrl = `http://127.0.0.1:${server.address().port}/`;

const profile = path.join(outDir, "profile");
fs.mkdirSync(path.join(profile, "Default"), { recursive: true });
fs.writeFileSync(path.join(profile, "Default", "Preferences"), JSON.stringify({ download: { default_directory: downloads, prompt_for_download: false, directory_upgrade: true } }));
// Chromium reads per-profile native messaging hosts from <user-data-dir>/NativeMessagingHosts.
const fakeHost = path.join(outDir, "fake-detector-host.sh");
fs.writeFileSync(fakeHost, `#!/bin/bash\nexec python3 "${path.join(path.dirname(fileURLToPath(import.meta.url)), "fake-detector-host.py")}" "$@"\n`, { mode: 0o755 });
const detectorHost = process.env.DETECTOR_HOST ?? fakeHost;
const registerDetector = (extId) => {
  const dir = path.join(profile, "NativeMessagingHosts");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "com.chrome_robot.ai_detector.json"), JSON.stringify({
    name: "com.chrome_robot.ai_detector", description: "e2e", path: detectorHost, type: "stdio",
    allowed_origins: [`chrome-extension://${extId}/`],
  }));
};
const browser = await puppeteer.launch({
  userDataDir: profile,
  executablePath,
  headless: true,
  pipe: true,
  enableExtensions: [ext],
  args: ["--no-sandbox", "--no-proxy-server"],
});

const results = [];
const check = (name, ok, detail = "") => { results.push(ok); console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? " — " + detail : ""}`); };

try {
  const swTarget = await browser.waitForTarget((t) => t.type() === "service_worker", { timeout: 10000 });
  const extId = new URL(swTarget.url()).host;
  const sw = await swTarget.worker();
  check("service worker starts", !!sw, swTarget.url());

  // Mock the Messages API at the network layer of the service worker.
  const cdp = await swTarget.createCDPSession();
  const requests = [];
  let stopReason = "end_turn";
  await cdp.send("Fetch.enable", { patterns: [{ urlPattern: "*api.anthropic.com*" }] });
  cdp.on("Fetch.requestPaused", async ({ requestId, request }) => {
    requests.push(JSON.parse(request.postData ?? "{}"));
    const ev = (event, data) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    const body =
      ev("message_start", { type: "message_start", message: { id: "m", type: "message", role: "assistant", model: "x", content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 0 } } }) +
      ev("content_block_start", { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } }) +
      ev("content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "## Hello\n\nWorld **bold**" } }) +
      ev("content_block_stop", { type: "content_block_stop", index: 0 }) +
      ev("message_delta", { type: "message_delta", delta: { stop_reason: stopReason, stop_sequence: null }, usage: { output_tokens: 5 } }) +
      ev("message_stop", { type: "message_stop" });
    await cdp.send("Fetch.fulfillRequest", {
      requestId, responseCode: 200,
      responseHeaders: [{ name: "content-type", value: "text/event-stream" }, { name: "access-control-allow-origin", value: "*" }],
      body: Buffer.from(body).toString("base64"),
    });
  });


  // Options page renders and saves settings.
  const options = await browser.newPage();
  await options.goto(`chrome-extension://${extId}/src/options/options.html`);
  await options.waitForSelector("#api-key:not([disabled])");
  await options.type("#api-key", "  sk-ant-test  ");
  await options.select("select", "claude-sonnet-5-5");
  await options.click("button[type=submit]");
  await options.waitForSelector("[role=status]");
  const stored = await sw.evaluate(() => chrome.storage.local.get(null));
  check("options page saves trimmed key and model", stored.anthropicApiKey === "sk-ant-test" && stored.model === "claude-sonnet-5-5", JSON.stringify(stored));
  const styled = await options.$eval("button[type=submit]", (b) => getComputedStyle(b).backgroundColor);
  check("options page has DaisyUI styles", styled !== "rgba(0, 0, 0, 0)" && styled !== "rgb(239, 239, 239)", styled);
  await options.close();

  async function pick() {
    const page = await browser.newPage();
    await page.goto(pageUrl);
    const tabId = await sw.evaluate(async (url) => (await chrome.tabs.query({ url })).at(-1).id, pageUrl);
    const file = manifest.web_accessible_resources[0].resources.find((r) => r.includes("picker"));
    await sw.evaluate((tabId, file) => chrome.scripting.executeScript({ target: { tabId }, files: [file] }), tabId, file);
    return { page, tabId, file };
  }

  // Full conversion.
  const before = new Set(fs.readdirSync(downloads));
  const { page, tabId, file } = await pick();
  await page.waitForFunction(() => !!document.querySelector("chrome-robot-overlay"));
  const box = await page.$eval("#target", (el) => { const r = el.getBoundingClientRect(); return { x: r.x + 10, y: r.y + 10 }; });
  await page.mouse.move(box.x, box.y);
  await page.mouse.click(box.x, box.y);
  await new Promise((r) => setTimeout(r, 1500));
  check("page click handler never saw the pick click", (await page.evaluate(() => window.clicks)) === 0);
  const req = requests.at(-1);
  check("API request uses chosen model, low effort, fallback", req?.model === "claude-sonnet-5-5" && req?.output_config?.effort === "low" && req?.fallbacks === "default", JSON.stringify({ model: req?.model, oc: req?.output_config, fb: req?.fallbacks }));
  const sent = req?.messages?.[0]?.content ?? "";
  check("sends outerHTML without script/svg/comments", sent.startsWith("<article") && !/script|svg|secret/.test(sent), sent.replace(/\s+/g, " ").slice(0, 120));
  const waitForNewFile = async () => {
    for (let i = 0; i < 50; i++) {
      const f = fs.readdirSync(downloads).filter((n) => !before.has(n) && !n.endsWith(".crdownload"));
      if (f.length) { before.add(f[0]); return f[0]; }
      await new Promise((r) => setTimeout(r, 100));
    }
  };
  const saved = await waitForNewFile();
  check("downloads sanitized .md file", saved === "Test- Page-One.md", saved);
  check("file has the markdown", saved && fs.readFileSync(path.join(downloads, saved), "utf8") === "## Hello\n\nWorld **bold**");
  check("page DOM untouched (no inline styles added)", (await page.$eval("#target", (el) => el.getAttribute("style"))) === "margin:40px;padding:20px;width:300px");
  // Page click works again afterwards.
  await page.mouse.click(5, 5);
  check("page clicks work again after picking", (await page.evaluate(() => window.clicks)) === 1);

  // Re-injection restarts the same picker; Escape cancels.
  await sw.evaluate((tabId, file) => chrome.scripting.executeScript({ target: { tabId }, files: [file] }), tabId, file);
  await page.keyboard.press("Escape");
  await page.mouse.click(box.x, box.y);
  check("re-inject + Escape cancels and leaves page clickable", (await page.evaluate(() => window.clicks)) === 2 && requests.length === 1);
  check("only one overlay host after re-injection", (await page.$$eval("chrome-robot-overlay", (els) => els.length)) === 1);

  // Truncated output is saved with a note.
  stopReason = "max_tokens";
  await sw.evaluate((tabId, file) => chrome.scripting.executeScript({ target: { tabId }, files: [file] }), tabId, file);
  await page.mouse.move(box.x, box.y);
  await page.mouse.click(box.x, box.y);
  const partial = await waitForNewFile();
  const text = partial ? fs.readFileSync(path.join(downloads, partial), "utf8") : "";
  check("truncated output saved with note", /Page-One \(1\)\.md$/.test(partial ?? "") && text.includes("output was truncated"), partial);

  // Injection into a page the extension can't script reports via badge.
  const blocked = await browser.newPage();
  await blocked.goto("chrome://version");
  await blocked.bringToFront();
  const err = await sw.evaluate(async (file) => {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    try { await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: [file] }); return "no error"; } catch (e) { return String(e); }
  }, file);
  check("chrome:// pages reject injection (handled by flashError)", err !== "no error", err);

  // AI-text detection: inject into a page with a selection, as the menu click does.
  registerDetector(extId);
  const real = !!process.env.DETECTOR_HOST;
  const prose = "Four score and seven years ago our fathers brought forth on this continent, a new nation, conceived in Liberty, and dedicated to the proposition that all men are created equal. ".repeat(3);
  const dpage = await browser.newPage();
  await dpage.goto(pageUrl);
  await dpage.evaluate((prose) => {
    const p = document.createElement("p");
    p.id = "prose";
    p.textContent = prose;
    document.body.append(p);
    const range = document.createRange();
    range.selectNodeContents(p);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
  }, prose);
  await dpage.bringToFront();
  const dtab = await sw.evaluate(async (url) => (await chrome.tabs.query({ url })).at(-1).id, pageUrl);
  const detectFile = manifest.web_accessible_resources[0].resources.find((r) => r.includes("detect"));
  await sw.evaluate((tabId, file) => chrome.scripting.executeScript({ target: { tabId }, files: [file] }), dtab, detectFile);
  check("detect card appears", await dpage.waitForSelector("chrome-robot-detector", { timeout: 5000 }).then(() => true, () => false));
  let record;
  for (let i = 0; i < 600 && !record; i++) {
    record = Object.values(await sw.evaluate(() => chrome.storage.session.get(null))).find((r) => r?.output);
    if (!record) await new Promise((r) => setTimeout(r, 100));
  }
  check("detection stored with the selected text", record?.text?.trim() === prose.trim(), record?.text?.slice(0, 40));
  const logit = record?.output?.overall?.logit;
  check(real ? "real model scores the Gettysburg Address as human" : "stand-in host's logit comes through", real ? logit < 9.3 : Math.abs(logit - 12.5) < 1e-6, String(logit));
  const details = await browser.newPage();
  await details.goto(`chrome-extension://${extId}/src/details/details.html#${record?.id}`);
  await details.waitForSelector("[data-testid=likelihood]");
  const shown = await details.$eval("[data-testid=likelihood]", (el) => el.textContent);
  const raw = JSON.parse(await details.$eval("[data-testid=raw-output]", (el) => el.textContent));
  check("details page shows the likelihood", real ? /%$/.test(shown) : shown === "96.1%", shown);
  check("details page shows the full raw output", raw.overall.logit === logit && raw.chunks.length === record.output.chunks.length);
  await details.close();

  const opts = await browser.newPage();
  await opts.goto(`chrome-extension://${extId}/src/options/options.html`);
  await opts.waitForSelector("xpath/.//button[contains(., 'Check detector')]");
  await (await opts.$("xpath/.//button[contains(., 'Check detector')]")).click();
  await opts.waitForSelector("#detector-status", { timeout: 60000 });
  const status = await opts.$eval("#detector-status", (el) => el.textContent);
  check("options page reports the detector", real ? /^Installed/.test(status) : /model is missing|^Installed/.test(status), status);
} catch (e) {
  console.log("ERROR", e);
  results.push(false);
} finally {
  await browser.close();
  server.close();
  fs.rmSync(outDir, { recursive: true, force: true });
}
const passed = results.every(Boolean);
console.log(passed ? "ALL PASSED" : "SOME FAILED");
process.exit(passed ? 0 : 1);
