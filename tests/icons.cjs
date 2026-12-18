const {chromium} = require("playwright-core");
const {pathToFileURL} = require("node:url");
const path = require("node:path");

async function renderIcons() {
  const directory = path.join(__dirname, "..", "extension", "icons");
  const browser = await chromium.launch({executablePath: process.env.UNTHREAD_CHROMIUM || chromium.executablePath()});
  try {
    const page = await browser.newPage();
    await page.goto(pathToFileURL(path.join(directory, "logo.png")).href);
    await page.addStyleTag({content: "html, body { margin:0; background:transparent !important } img { display:block; width:100vw !important; height:100vh !important; object-fit:contain; background:transparent !important }"});
    for (const size of [16, 32, 48, 128]) {
      await page.setViewportSize({width:size, height:size});
      await page.screenshot({path:path.join(directory, size + ".png"), omitBackground:true});
    }
  } finally {
    await browser.close();
  }
}

renderIcons().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
