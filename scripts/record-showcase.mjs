#!/usr/bin/env node
// Records a short dark-mode product showcase from the browser mock backend.
// Usage: node scripts/record-showcase.mjs [--url=http://localhost:1420] [--out=docs/media/yex-showcase.webm]
import { chromium } from "playwright-core";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { delimiter, dirname, join, resolve } from "node:path";

const args = process.argv.slice(2);
const opt = (k, d) => args.find((a) => a.startsWith(`--${k}=`))?.split("=")[1] ?? d;
const base = opt("url", "http://localhost:1420");
const out = resolve(opt("out", "docs/media/yex-showcase.webm"));
const width = Number(opt("w", 1440));
const height = Number(opt("h", 900));

function linuxChromeExecutable() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  for (const dir of (process.env.PATH ?? "").split(delimiter)) {
    for (const name of ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser"]) {
      const candidate = join(dir, name);
      if (existsSync(candidate)) return candidate;
    }
  }
  for (const candidate of ["/opt/google/chrome/chrome", "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"]) {
    if (existsSync(candidate)) return candidate;
  }
  throw new Error("Chrome/Chromium not found. Set CHROME_PATH to the browser executable.");
}

mkdirSync(".shots/showcase-video", { recursive: true });
mkdirSync(dirname(out), { recursive: true });
rmSync(out, { force: true });

const browser = await chromium.launch(
  process.platform === "win32"
    ? { channel: "msedge", headless: true }
    : process.platform === "darwin"
      ? { channel: "chrome", headless: true }
      : { executablePath: linuxChromeExecutable(), headless: true },
);
const ctx = await browser.newContext({
  viewport: { width, height },
  screen: { width, height },
  colorScheme: "dark",
  recordVideo: { dir: ".shots/showcase-video", size: { width, height } },
});
const page = await ctx.newPage();
await page.addInitScript(() => {
  localStorage.setItem("yex-theme", "dark");
  localStorage.setItem("yex-focus-scene3", "city");
});
await page.goto(`${base}/?reset#/home`, { timeout: 180000 });
await page.waitForFunction(() => localStorage.getItem("yex-mock-v1"));
await page.waitForTimeout(3200);

async function route(name, ms) {
  await page.evaluate((h) => (location.hash = `#/${h}`), name);
  await page.waitForTimeout(ms);
}

await route("focus", 1400);
await page.getByRole("button", { name: /^start$/i }).click().catch(() => {});
await page.waitForTimeout(3200);
await route("tasks", 3000);
await route("exams", 3300);
await route("review", 1300);
await page.keyboard.press("b");
await page.waitForTimeout(2600);
await route("analytics", 4300);
await route("vision", 3400);
await route("journal", 3900);
await route("settings", 3000);
await route("home", 2400);

const video = page.video();
if (!video) throw new Error("Playwright did not create a video");
const recorded = await video.path();
await ctx.close();
await video.saveAs(out);
await browser.close();
rmSync(recorded, { force: true });
console.log(`recorded ${out}`);

if (!args.includes("--no-compress")) {
  const ffmpeg = process.env.FFMPEG_PATH || "ffmpeg";
  const mp4 = out.replace(/\.webm$/i, ".mp4");
  const webp = out.replace(/\.webm$/i, ".webp");
  const mp4Result = spawnSync(ffmpeg, ["-y", "-v", "error", "-ss", "1", "-i", out, "-c:v", "libx264", "-preset", "slow", "-crf", "23", "-pix_fmt", "yuv420p", "-movflags", "+faststart", mp4], { stdio: "inherit" });
  const webpResult = mp4Result.status === 0
    ? spawnSync(ffmpeg, ["-y", "-v", "error", "-ss", "1", "-i", out, "-vf", "fps=10,scale=720:-1:flags=lanczos", "-c:v", "libwebp", "-loop", "0", "-q:v", "40", webp], { stdio: "inherit" })
    : { status: 1 };
  if (mp4Result.status === 0 && webpResult.status === 0) {
    if (!args.includes("--keep-webm")) rmSync(out, { force: true });
    console.log(`compressed ${mp4} and ${webp}`);
  } else {
    console.warn("ffmpeg compression failed or ffmpeg is unavailable; keeping the source WebM");
  }
}
