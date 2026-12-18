const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const {chromium} = require("playwright-core");

module.exports = function createProfile() {
  const root = path.resolve(__dirname, "..");
  const dir = fs.mkdtempSync(path.join(root, ".check-"));
  const extension = path.join(dir, "extension");
  fs.cpSync(path.join(root, "extension"), extension, {recursive:true});
  const file = path.join(extension, "manifest.json");
  const manifest = JSON.parse(fs.readFileSync(file, "utf8"));
  const key = crypto.generateKeyPairSync("rsa", {modulusLength:2048}).publicKey.export({type:"spki",format:"der"});
  manifest.key = key.toString("base64");
  manifest.host_permissions = ["https://www.instagram.com/*"];
  fs.writeFileSync(file, JSON.stringify(manifest));
  const id = crypto.createHash("sha256").update(key).digest("hex").slice(0,32)
    .replace(/./g, c => String.fromCharCode(97 + parseInt(c,16)));

  return {
    url: "chrome-extension://" + id + "/popup.html",
    chat: "https://www.instagram.com/direct/t/123456789012345/",
    fixture: fs.readFileSync(path.join(__dirname,"chat.html")),
    userDataDir: path.join(dir, "profile"),
    options: {
      executablePath: process.env.UNTHREAD_CHROMIUM || chromium.executablePath(),
      headless: true,
      args: ["--disable-extensions-except=" + extension, "--load-extension=" + extension]
    },
    cleanup() {
      if (path.dirname(dir) === root && path.basename(dir).startsWith(".check-")) fs.rmSync(dir, {recursive:true,force:true});
    }
  };
};
