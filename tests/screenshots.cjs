const {chromium} = require("playwright-core");
const path = require("node:path");
const createProfile = require("./profile.cjs");

async function capture() {
  const profile = createProfile();
  let browser;
  try {
    browser = await chromium.launchPersistentContext(profile.userDataDir, {
      ...profile.options, deviceScaleFactor: 2
    });
    await browser.route(/^https?:/, route => route.request().url() === profile.chat
      ? route.fulfill({body:profile.fixture, contentType:"text/html"}) : route.abort());
    const [popup] = browser.pages();
    const chat = await browser.newPage();
    await chat.goto(profile.chat);
    await popup.goto(profile.url);
    await popup.waitForSelector("#setup:visible");
    await popup.evaluate(() => document.fonts.ready);
    const save = name => popup.locator("body").screenshot({
      path: path.join(__dirname, "..", "docs", "screenshots", name + ".png")
    });
    await save("fixed");
    await popup.click("#latest");
    await popup.fill("#limit", "3");
    await popup.click("#random");
    await save("random");
    await popup.click("#review");
    await save("review");
    await popup.click("#start");
    await popup.waitForSelector('#count:text-is("1")');
    await save("progress");
    await popup.click("#stop");
  } finally {
    await browser?.close();
    profile.cleanup();
  }
}

capture().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
