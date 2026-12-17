import { chromium } from "playwright-core";
const b = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
for (const [w,hh] of [[522,1000],[412,860],[360,740],[1400,900]]) {
const ctx = await b.newContext({ viewport: { width: w, height: hh }, isMobile: w<600, hasTouch: w<600, deviceScaleFactor: 1 });
const page = await ctx.newPage();
await page.addInitScript(() => localStorage.setItem("forge.tourDone","true"));
await page.goto("http://127.0.0.1:8766/");
await page.waitForSelector(".hero", { timeout: 180000 });
const [fc] = await Promise.all([page.waitForEvent("filechooser"), page.click(".hero >> text=Open a save")]);
await fc.setFiles("/tmp/uitest/save/Rain.json");
await page.waitForSelector(".row.cols-units:not(.add-row)", { timeout: 120000 });
await page.waitForTimeout(800);
await page.click(".row.add-row, .add-row", {timeout: 8000}).catch(e=>console.log("add fail"));
await page.waitForSelector(".pick-filters", { timeout: 30000 });
await page.waitForTimeout(1500);
await page.screenshot({path:"/tmp/pick/before-"+w+".png"});
}
await b.close();
