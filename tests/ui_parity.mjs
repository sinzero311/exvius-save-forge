// UI walkthrough + screenshots of the v1.0.5 features. Usage: node ui_parity.mjs <url> <outdir> <mode: desktop|web> <save.json> <apk> <apk2>
import { chromium } from "playwright-core";
const [url, out, mode, savePath, apk, apk2] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
const ctx = await browser.newContext({ viewport: { width: 1600, height: 960 }, acceptDownloads: true });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", e => errors.push("pageerror: " + e.message));
page.on("console", m => { if (m.type() === "error" && !/404|Failed to load resource|ERR_/.test(m.text())) errors.push("console: " + m.text()); });
const shot = async n => { await page.waitForTimeout(900); await page.screenshot({ path: out + "/" + n + ".png" }); console.log("shot", n); };
const waitImgs = async () => { await page.waitForFunction(() => Array.from(document.images).filter(i => i.getBoundingClientRect().top < innerHeight).every(i => i.complete), null, { timeout: 30000 }).catch(() => {}); };
const P = mode === "web" ? "web-" : "";
await page.addInitScript(() => localStorage.setItem("forge.tourDone", "true"));
await page.goto(url);
await page.waitForSelector(".hero", { timeout: 180000 });
// open the save
if (mode === "desktop") {
  await page.evaluate(async p => { await fetch("/api/open", { method: "POST", headers: { "X-Token": window.FORGE.token }, body: JSON.stringify({ path: p }) }); }, savePath);
  await page.reload(); await page.waitForSelector(".row.cols-units:not(.add-row)", { timeout: 60000 });
} else {
  const [fc] = await Promise.all([page.waitForEvent("filechooser"), page.click(".hero >> text=Open a save")]);
  await fc.setFiles(savePath);
  await page.waitForSelector(".row.cols-units:not(.add-row)", { timeout: 120000 });
}
await page.waitForTimeout(1500);
const nav = async label => { await page.click("#side .tab:has-text('" + label + "')"); await page.waitForTimeout(500); };
// sidebar with Advanced open
await page.click(".adv-group summary"); await page.waitForTimeout(300);
await shot(P + "60-sidebar-advanced");
// --- Training Points
await nav("Training Points"); await waitImgs();
await shot(P + "61-training-points");
await page.click(".page-head >> text=Nearly full"); await page.waitForTimeout(600);
await shot(P + "62-training-points-nearly-full");
const bad = page.locator(".ptin").first(); await bad.fill("abc"); await bad.press("Enter"); await page.waitForTimeout(400);
await shot(P + "63-training-points-bad-input-toast");
// --- Profile rank exp
await nav("Profile"); await shot(P + "64-profile-rank-exp");
// --- Unit Copies
await nav("Unit Copies"); await page.waitForSelector(".cols-copies"); await waitImgs();
await shot(P + "65-unit-copies");
await page.fill(".page-head .search input", "Rain"); await page.waitForTimeout(900); await waitImgs();
await shot(P + "66-unit-copies-search-name");
const idText = await page.locator(".cols-copies .tag.id").first().textContent();
await page.fill(".page-head .search input", idText.replace("#", "")); await page.waitForTimeout(900); await waitImgs();
await shot(P + "67-unit-copies-search-instance-id");
await page.click(".cols-copies >> text=Clone"); await page.waitForSelector(".modal"); await shot(P + "68-clone-dialog");
await page.fill(".modal input[type=number]", "2"); await page.click(".modal >> text=Clone >> nth=-1"); await page.waitForTimeout(900);
await shot(P + "69-cloned");
// --- Raw
await nav("Raw save file"); await page.waitForSelector(".rawta"); await page.waitForTimeout(600);
await shot(P + "70-raw-file");
await page.selectOption(".tool-wrap select", "currencies"); await page.waitForTimeout(500);
let t = await page.inputValue(".rawta"); await page.fill(".rawta", t.replace(/"gil": \d+/, '"gil": -5'));
await page.click(".tool-wrap >> text=Check it"); await page.waitForTimeout(500); await shot(P + "71-raw-refused");
await page.fill(".rawta", t.replace(/"gil": \d+/, '"gil": 123456'));
await page.click(".tool-wrap >> text=Check it"); await page.waitForTimeout(400);
await page.click(".tool-wrap >> text=Apply to my save"); await page.waitForTimeout(600); await shot(P + "72-raw-applied");
// --- APK check
await nav("APK check");
const [fc1] = await Promise.all([page.waitForEvent("filechooser"), page.click(".tool-wrap >> text=Choose an APK")]);
await fc1.setFiles(apk); await page.waitForSelector(".apkcard", { timeout: 60000 }); await shot(P + "73-apk-check");
if (apk2) {
  const [fc2] = await Promise.all([page.waitForEvent("filechooser"), page.click(".tool-wrap >> text=Compare with another APK")]);
  await fc2.setFiles(apk2); await page.waitForSelector(".verdict", { timeout: 60000 }); await page.waitForTimeout(500);
  await page.evaluate(() => document.querySelector(".verdict").scrollIntoView()); await shot(P + "74-apk-compare-blocked");
}
if (mode === "desktop") {
  await page.click(".tool-wrap >> text=Compare with the game on my phone"); await page.waitForSelector(".modal"); await shot(P + "75-apk-compare-phone-dialog");
  await page.click(".modal >> text=Compare >> nth=-1"); await page.waitForSelector(".verdict", { timeout: 30000 }); await page.waitForTimeout(600);
  await page.evaluate(() => document.querySelector(".verdict").scrollIntoView()); await shot(P + "76-apk-compare-phone-result");
}
// --- Backups
await nav("Backups"); await page.waitForTimeout(600); await shot(P + "77-backups-before-save");
// save so a backup exists, then look again
if (mode === "desktop") { await page.keyboard.press("Control+s"); await page.waitForTimeout(1500); }
else { const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 60000 }), page.getByRole("button", { name: "Save", exact: true }).click()]); console.log("download:", dl.suggestedFilename()); await page.waitForTimeout(1500); }
await nav("Backups"); await page.waitForTimeout(600); await shot(P + "78-backups");
// --- Names
await nav("Game names"); await page.waitForTimeout(600); await shot(P + "79-game-names");
if (mode === "desktop") {
  await page.fill(".tool-wrap input.text", process.env.NAMES_FOLDER || ""); await page.click(".tool-wrap >> text=Get names from this folder"); await page.waitForTimeout(2500);
  await page.waitForTimeout(800); await shot(P + "80-game-names-refreshed");
  // --- Phone direct
  await page.click("[data-act=phone]"); await page.waitForSelector(".directbox"); await page.waitForTimeout(1200); await shot(P + "81-phone-direct");
}
console.log("ERRORS", JSON.stringify(errors));
await browser.close();
