// Testy w prawdziwym Chrome: node tests/run.mjs [nazwa testu]
// BASE=https://… uruchamia na wskazanym adresie zamiast lokalnego serwera.
import puppeteer from "puppeteer-core";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";
import tests from "./video.test.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PORT = 8765;
const only = process.argv[2];
let server = null;
let BASE = process.env.BASE;
if (!BASE) {
  server = spawn("python3", ["-m", "http.server", String(PORT), "--bind", "127.0.0.1"], { cwd: ROOT, stdio: "ignore" });
  BASE = `http://127.0.0.1:${PORT}/`;
  await new Promise((r) => setTimeout(r, 600));
}

// osobny Chrome na każdy test – headless potrafi paść po zamknięciu kontekstu z grającym filmem
const launch = () => puppeteer.launch({
  executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: true,
  args: ["--autoplay-policy=no-user-gesture-required"],
});

async function open(ctx) {
  const page = await ctx.newPage();
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  await page.goto(BASE, { waitUntil: "load" });
  await page.waitForFunction(() => typeof PROJ !== "undefined" && PROJ.cur);
  return page;
}
// helpers dostępne w testach
const helpers = {
  BASE, ROOT,
  open,
  // wczytuje tests/fixtures/<name> do biblioteki, zwraca id
  importFixture: (page, name = "clip.mp4") => page.evaluate(async (name) => {
    const b = await (await fetch("tests/fixtures/" + name)).blob();
    const ids = await importFiles([new File([b], name, { type: b.type || "video/mp4" })]);
    return ids[0];
  }, name),
};

let pass = 0, fail = 0;
for (const [name, fn] of Object.entries(tests)) {
  if (only && name !== only) continue;
  const browser = await launch();
  const ctx = await browser.createBrowserContext();
  const t0 = Date.now();
  try {
    const page = await open(ctx);
    await fn(page, { ...helpers, ctx });
    if (page.errors.length) throw new Error("Błędy strony: " + page.errors.join(" | "));
    pass++; console.log(`PASS ${name} (${Date.now() - t0} ms)`);
  } catch (e) {
    fail++; console.log(`FAIL ${name}: ${e.message.split("\n").slice(0, 6).join("\n  ")}`);
  } finally { await browser.close().catch(() => {}); }
}
if (server) server.kill();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
