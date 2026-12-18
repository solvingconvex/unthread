const { test } = require("node:test");
const assert = require("node:assert/strict");
const puppeteer = require("puppeteer-core");
const createProfile = require("./profile.cjs");

for (const minimized of [false,true]) test(minimized ? "minimized window keeps working" : "real hidden-tab execution and background status", {timeout:70000}, async t => {
  const profile = createProfile();
  t.after(profile.cleanup);
  const browser = await puppeteer.launch({
    ...profile.options,
    userDataDir:profile.userDataDir,
    ignoreDefaultArgs:["--disable-extensions","--disable-background-timer-throttling","--disable-backgrounding-occluded-windows","--disable-renderer-backgrounding"]
  });
  try {
    const [popup]=await browser.pages();
    const chat=await browser.newPage();
    const site=profile.chat + "?articles&render" +
      (minimized ? "&layers&earlyMenu" : "");
    await chat.setRequestInterception(true);
    chat.on("request",req=>req.url()===site ? req.respond({status:200,contentType:"text/html",body:profile.fixture}) : req.abort());
    await chat.goto(site);
    await popup.goto(profile.url);
    const untilVisible = async (id,timeout) => {
      try {
        await popup.waitForFunction(selector=>document.querySelector(selector)?.getBoundingClientRect().height>0, {polling:100,timeout}, id);
      } catch(e) {throw Error(id+" "+(await popup.evaluate(()=>document.body.innerText)), {cause:e});}
    };
    await untilVisible("#setup",8000);
    await popup.evaluate(()=>{
      const click=id=>document.getElementById(id).click();
      click("latest");
      document.querySelector("#limit").value=3;
      document.querySelector("#seconds").value=0.5;
      click("review"); click("start");
    });
    await untilVisible("#stop",7000);
    if (minimized) {
      const state = await popup.evaluate(async () => {
        const win = await chrome.windows.getCurrent();
        return (await chrome.windows.update(win.id,{state:"minimized"})).state;
      });
      assert.equal(state,"minimized");
    } else {
      await popup.bringToFront();
      await popup.reload();
      await untilVisible("#stop",7000);
      assert.match(await popup.$eval("#identifier",el=>el.textContent),/Background/);
    }
    await chat.waitForFunction(()=>document.hidden,{polling:100,timeout:5000});
    await untilVisible("#reset",45000);
    const result = await chat.evaluate(()=>({removed,hiddenAtRemoval,bad}));
    assert.deepEqual(result.removed,[5,4,2]);
    assert.equal(result.hiddenAtRemoval.at(-1),true);
    assert.equal(result.bad,0);
  } finally {await browser.close();}
});
