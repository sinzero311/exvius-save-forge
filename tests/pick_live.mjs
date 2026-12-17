import { chromium } from "playwright-core";
const out = "/workspace/ffbe-editor/screenshots-parity/picker-v1.0.7";
const b = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
const errs=[];
for (const [w,hh] of [[360,740],[412,860],[522,1000],[1400,900]]) {
const ctx = await b.newContext({ viewport: { width: w, height: hh }, isMobile: w<600, hasTouch: w<600 });
const page = await ctx.newPage();
page.on("pageerror", e=>errs.push(w+": "+e.message));
await page.addInitScript(() => localStorage.setItem("forge.tourDone","true"));
await page.goto("https://exvius-save-forge.pages.dev/");
await page.waitForSelector(".hero", { timeout: 180000 });
const [fc] = await Promise.all([page.waitForEvent("filechooser"), page.click(".hero >> text=Open a save")]);
await fc.setFiles("/tmp/uitest/save/Rain.json");
await page.waitForSelector(".row.cols-units:not(.add-row)", { timeout: 120000 });
await page.waitForTimeout(1000);
await page.click(".add-row");
await page.waitForSelector(".pick-filters", { timeout: 30000 });
await page.waitForTimeout(2500);
const label = w === 1400 ? "desktop" : String(w);
await page.screenshot({path: out + "/picker-" + label + "-filters-closed.png"});
if (w <= 540) {
  await page.click(".filters-btn"); await page.waitForTimeout(600);
  await page.screenshot({path: out + "/picker-" + label + "-filters-open.png"});
  await page.click(".pick-more >> text=NV-A"); await page.waitForTimeout(600);
  await page.screenshot({path: out + "/picker-" + label + "-filters-open-one-filter-on.png"});
  await page.click(".filters-btn"); await page.waitForTimeout(600);
  await page.screenshot({path: out + "/picker-" + label + "-filters-closed-one-filter-on.png"});
  await page.evaluate(() => { document.querySelector(".grid").scrollTop = 700; }); await page.waitForTimeout(500);
  await page.screenshot({path: out + "/picker-" + label + "-grid-scrolled-fades.png"});
}
}
console.log("errs", errs);
await b.close();
