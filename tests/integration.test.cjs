const {test, before, after} = require("node:test");
const assert = require("node:assert/strict");
const {chromium} = require("playwright-core");
const profile = require("./profile.cjs")();
let browser, page, popup;

before(async () => {
  browser = await chromium.launchPersistentContext(profile.userDataDir, profile.options);
  await browser.route(/^https?:/, route => route.request().url().startsWith(profile.chat) ?
    route.fulfill({body:profile.fixture, contentType:"text/html"}) : route.abort());
  [popup] = browser.pages();
  page = await browser.newPage();
  popup.on("pageerror",e => console.error(e));
  popup.setDefaultTimeout(5000);
});
after(async () => {
  await browser?.close();
  profile.cleanup();
});
async function open(flags = "") {
  await page.bringToFront();
  await page.goto(profile.chat + "?" + flags);
  if (flags.includes("virtual")) await page.waitForFunction(() => window.readyToScan);
  await popup.goto(profile.url);
  await popup.waitForSelector("#setup:visible, #inbox:visible, #retry:visible");
  if (!(await popup.isVisible("#setup"))) throw Error(await popup.innerText("body"));
  assert.equal(await popup.innerText("#name"), "Casey Rivera");
}
async function start(n = 0, seconds = "1") {
  if (n) {
    await popup.click("#latest");
    await popup.fill("#limit", String(n));
  }
  await popup.fill("#seconds", seconds);
  await popup.click("#review");
  await popup.waitForSelector("#confirm");
  assert.deepEqual(await page.evaluate(() => window.removed), []);
  await popup.click("#start");
}
async function done(status, timeout=15000) {
  await popup.waitForSelector("#reset",{timeout});
  const message = await popup.innerText("#message");
  assert.equal(await popup.innerText("#phase"),status,message);
  assert.equal(await page.evaluate(() => window.bad),0);
  return message;
}
test("popup uses its bundled font and fits long names and limits",async () => {
  await open();
  const checkLayout = async name => {
    const body = popup.locator("body");
    assert.ok(await body.evaluate(el => el.scrollWidth <= el.clientWidth && el.scrollHeight <= 600),name);
  };
  assert.ok(await popup.evaluate(async () => (await document.fonts.load('600 13px "JetBrains Mono"')).length));
  await checkLayout("setup");
  assert.equal(await popup.locator("header button, aside").count(), 0);
  assert.equal(await popup.evaluate(() => getComputedStyle(document.documentElement).colorScheme), "dark");
  await popup.evaluate(() => document.querySelector("#name").textContent = "A long conversation name ".repeat(4));
  await popup.click("#latest");
  await popup.fill("#limit","10000");
  await popup.fill("#seconds","59.9");
  await checkLayout("limit");
  await popup.click("#review");
  await checkLayout("confirm");
  await popup.click("#back");
  await popup.fill("#seconds","3");
  await popup.fill("#limit","1");
  await popup.click("#review");
  await popup.click("#start");
  await done("Run finished");
  await checkLayout("results");
  assert.ok(await page.evaluate(async () => (await document.fonts.load('500 12px "Unthread Mono"')).length));
});
test("most recent limit, menu without role, and delay persist across popup reload",async () => {
  await open("portal");
  await start(2,"1.5");
  await popup.reload();
  await done("Run finished");
  assert.deepEqual(await page.evaluate(() => window.removed),[8,7]);
  assert.ok(await page.evaluate(() => times[1] - times[0] >= 1500));
  await popup.click("#reset");
  assert.equal(await popup.inputValue("#seconds"),"1.5");
});
test("all mine walks back through dynamically loaded history, skips received and supports instant removal",async () => {
  await open("older&immediate");
  await start();
  await done("Run finished",30000);
  assert.deepEqual(await page.evaluate(() => window.removed),[8,7,5,4,2,1,0]);
  assert.equal(await popup.innerText("#count"),"7");
});
test("stop during the delay prevents the next unsend",async () => {
  await open();
  await start(0,"6");
  await page.waitForFunction(() => window.removed.length === 1);
  await popup.click("#stop");
  await done("Stopped");
  assert.deepEqual(await page.evaluate(() => window.removed),[8]);
});
test("switching threads between review and start blocks the run",async () => {
  await open();
  await popup.click("#review");
  await page.evaluate(() => history.pushState({},"","/direct/t/333/"));
  await popup.click("#start");
  await popup.waitForSelector("#retry");
  assert.deepEqual(await page.evaluate(() => window.menus),[]);
});
test("navigation while confirmation is pending stops the click",async () => {
  await open();
  await start();
  await page.waitForFunction(() => window.menus.length > 0);
  await page.evaluate(() => history.pushState({},"","/direct/t/333/"));
  await done("Stopped");
  assert.deepEqual(await page.evaluate(() => window.removed),[]);
});
for (const flag of ["simultaneous","earlyMenu"]) {
  test("layered confirmation ignores the remounted menu and continues for " + flag,async () => {
    await open("articles&layers&" + flag);
    await start(2,"0");
    await done("Run finished");
    assert.deepEqual(await page.evaluate(() => window.removed),[5,4]);
    assert.deepEqual(await page.evaluate(() => window.menus),[5,4]);
  });
}
for (const flag of ["duplicateConfirm","otherDialog"]) {
  test("layered confirmation stops safely for " + flag,async () => {
    await open("articles&layers&" + flag);
    await start(1,"0");
    assert.match(await done("Stopped"), /confirmation/);
    assert.deepEqual(await page.evaluate(() => window.removed),[]);
    assert.deepEqual(await page.evaluate(() => window.menus),[5]);
  });
}
test("unexpected confirmation does not trigger any destructive fallback",async () => {
  await open("wrong");
  await start();
  assert.match(await done("Stopped"),/confirmation/);
  assert.deepEqual(await page.evaluate(() => window.removed),[]);
});
test("failure to remove the row stops after one attempt",async () => {
  await open("failure");
  await start();
  assert.match(await done("Stopped",22000),/verify/);
  assert.deepEqual(await page.evaluate(() => window.menus),[8]);
});

test("plain wrapped rows and a nested scroll area still target the newest message",async () => {
  await open();
  await page.evaluate(() => {
    const list = document.createElement("div");
    list.style.cssText = "overflow-y:auto;height:230px";
    const group = document.createElement("div");
    for (const child of [...feed.children]) {
      child.removeAttribute("role");
      child.style.height = "90px";
      group.append(child);
    }
    list.append(group);
    feed.style.cssText = "overflow:visible;height:auto";
    feed.append(list);
    list.scrollTop = list.scrollHeight;
  });
  await start(1);
  await done("Run finished");
  assert.deepEqual(await page.evaluate(() => window.removed),[8]);
});
test("pre-existing dialog and missing message menus never trigger an unsend",async () => {
  await open("unknown");
  await page.evaluate(() => {
    const unrelated = document.createElement('div');
    unrelated.setAttribute('role','dialog');
    unrelated.append(action("Unsend", () => window.bad++));
    document.body.append(unrelated);
  });
  await start(1);
  assert.match(await done("Stopped"),/Close menus/);
  await page.evaluate(() => document.querySelector('[role="dialog"]').remove());
  await popup.click("#reset");
  await start(1,"0");
  assert.match(await done("Stopped",30000),/message controls/);
  assert.deepEqual(await page.evaluate(() => window.removed),[]);
});
test("a second visible conversation prevents selection", async () => {
  await open();
  await page.evaluate(() => document.body.append(feed.cloneNode(true)));
  await popup.reload();
  await popup.waitForSelector("#retry");
  assert.match(await popup.innerText("#reason"),/one message list/);
  assert.deepEqual(await page.evaluate(() => window.menus),[]);
});
test("unlabeled reversed pane starts at the bottom of the current view",async () => {
  await open("articles");
  await start(3, "0");
  await done("Run finished",20000);
  assert.deepEqual(await page.evaluate(() => window.removed),[5,4,2]);
});
test("a changed heading on the same route invalidates the reviewed chat",async () => {
  await open("articles");
  await popup.click("#review");
  await page.evaluate(() => document.querySelector("h2").textContent = "Another chat");
  await popup.click("#start");
  await popup.waitForSelector("#retry");
  assert.deepEqual(await page.evaluate(() => window.menus),[]);
});
test("a second unlabeled history prevents automatic selection",async () => {
  await open("articles");
  await page.evaluate(() => feed.after(feed.cloneNode(true)));
  await popup.reload();
  await popup.waitForSelector("#retry");
  assert.deepEqual(await page.evaluate(() => window.menus),[]);
});
test("a run of eight mixed bubbles checks right-side menus only",async () => {
  await open("articles&render");
  await page.evaluate(() => {
    document.querySelectorAll(".message").forEach(el => el.style.height = "50px");
    feed.style.height = "410px";
  });
  await start(6,"0");
  await done("Run finished",20000);
  assert.deepEqual(await page.evaluate(() => window.menus),[8,7,5,4,2,1]);
});
test("zero delay keeps newer messages below the initial view untouched through reflow",async () => {
  await open("articles&immediate");
  await start(0,"0");
  await done("Run finished");
  assert.deepEqual(await page.evaluate(() => window.removed),[5,4,2,1]);
  assert.deepEqual(await page.evaluate(() => window.menus),[5,4,2,1]);
  assert.equal(await page.evaluate(() => !!document.querySelector("#m7") && !!document.querySelector("#m8")),true);
  await popup.reload();
  await popup.waitForSelector("#reset");
  await popup.click("#reset");
  assert.equal(await popup.inputValue("#seconds"),"0");
  assert.equal(await popup.inputValue("#speed"),"0");
});
test("range and numeric fields accept both endpoints and reject out-of-range values",async () => {
  await open();
  await popup.locator("#speed").press("End");
  assert.equal(await popup.inputValue("#seconds"),"60");
  await popup.locator("#speed").press("Home");
  assert.equal(await popup.inputValue("#seconds"),"0");
  for (const value of ["-0.1","60.1"]) {
    await popup.fill("#seconds",value);
    assert.equal(await popup.locator("#seconds").evaluate(el => el.validity.valid),false);
  }
});
test("right side alone cannot authorize removal and long outgoing bubbles stay eligible",async () => {
  await open("articles");
  await page.evaluate(() => {
    document.querySelector("#m3").classList.add("own");
    document.querySelector("#m4 [role=article]").style.width = "70%";
    document.querySelector("#m5").classList.remove("own");
  });
  await start(2,"0");
  await done("Run finished");
  assert.deepEqual(await page.evaluate(() => window.menus),[4,3,2]);
  assert.deepEqual(await page.evaluate(() => window.removed),[4,2]);
});

test("virtual history survives redraws after 22 incoming messages and protects newer rows", async () => {
  await open("articles&virtual&immediate&repeat");
  await start(4,"0");
  await done("Run finished",25000);
  assert.deepEqual(await page.evaluate(() => window.menus),[15,9,4,2]);
  assert.deepEqual(await page.evaluate(() => window.removed),[15,9,4,2]);
});
test("timestamped cards with identical text stay in order after a virtual redraw", async () => {
  await open("articles&virtual&timestamp&repeat&immediate");
  await start(3,"0");
  await done("Run finished",20000);
  assert.deepEqual(await page.evaluate(() => window.menus),[15,9,4]);
  assert.deepEqual(await page.evaluate(() => window.removed),[15,9,4]);
});
test("a redraw before the menu choice retries only that message", async () => {
  await open("articles&virtual&redrawOnce");
  await start(1,"0");
  await done("Run finished");
  assert.deepEqual(await page.evaluate(() => window.menus),[15,15]);
  assert.deepEqual(await page.evaluate(() => window.removed),[15]);
  assert.match(await popup.innerText("#ignored"),/22 on the left/);
});
test("unrelated content in a recycled slot is left alone while retrying until Stop", async () => {
  await open("articles&virtual&redrawOnce&changed");
  await start(1,"0");
  await popup.waitForSelector('#message:has-text("Retry 2.")',{timeout:15000});
  await popup.click("#stop");
  assert.match(await done("Stopped"),/Stopped by you/);
  assert.deepEqual(await page.evaluate(() => window.menus),[15]);
  assert.deepEqual(await page.evaluate(() => window.removed),[]);
});

async function pauseForMissingRow() {
  await open("articles&immediate");
  await page.evaluate(() => {
    window.afterRemoval = id => {
      if (id !== 5) return;
      const pending = document.querySelector("#m4");
      const placeholder = document.createElement("div");
      placeholder.style.height = "84px";
      pending.replaceWith(placeholder);
      window.restoreRow = () => placeholder.replaceWith(pending);
    };
  });
  await start(2,"0");
  await popup.waitForSelector('#phase:text-is("Restoring position")',{timeout:10000});
  assert.deepEqual(await page.evaluate(() => window.removed),[5]);
}
test("auto-resume continues at the pending row with the original limit after the popup reopens",async () => {
  await pauseForMissingRow();
  await popup.reload();
  await popup.waitForSelector('#phase:text-is("Restoring position")');
  await page.evaluate(() => window.restoreRow());
  await done("Run finished");
  assert.equal(await popup.innerText("#count"),"2");
  assert.match(await popup.innerText("#resumed"), /once/);
  assert.deepEqual(await page.evaluate(() => window.menus),[5,4]);
  assert.deepEqual(await page.evaluate(() => window.removed),[5,4]);
});
test("auto-resume stays cancelled when Stop is pressed during recovery",async () => {
  await pauseForMissingRow();
  await popup.click("#stop");
  await done("Stopped");
  await page.evaluate(() => window.restoreRow());
  assert.deepEqual(await page.evaluate(() => window.menus),[5]);
});
test("auto-resume refuses a different DM while waiting for a row",async () => {
  await pauseForMissingRow();
  await page.evaluate(() => {
    history.pushState({},"","/direct/t/444/");
    window.restoreRow();
  });
  await done("Stopped");
  assert.deepEqual(await page.evaluate(() => window.menus),[5]);
});
test("auto-resume restores an ordered checkpoint after the whole list is redrawn",async () => {
  await open("articles&redrawOnce");
  await page.evaluate(() => {
    window.redraw = () => {
      const list = document.createElement("div");
      for (let id = 1; id <= 8; id++) {
        const row = makeRow(id, id % 3 !== 0);
        row.removeAttribute("id");
        row.querySelector('[role="article"]').textContent = "Unique fixture " + id;
        list.append(row);
      }
      feed.firstElementChild.replaceWith(list);
      feed.scrollTop = -300;
    };
    window.redraw();
  });
  await start(2,"0");
  await done("Run finished",17000);
  assert.match(await popup.innerText("#resumed"), /once/);
  assert.deepEqual(await page.evaluate(() => window.removed),[5,4]);
});
test("auto-resume repositions a stalled scroll past 22 incoming rows",async () => {
  await open("articles&virtual&immediate");
  await page.evaluate(() => {
    feed.addEventListener("scroll", event => {
      event.stopImmediatePropagation();
      for (const el of feed.querySelectorAll(".message")) el.remove();
    }, {capture:true, once:true});
  });
  await start(2,"0");
  await done("Run finished",20000);
  assert.match(await popup.innerText("#resumed"), /once/);
  assert.deepEqual(await page.evaluate(() => window.menus),[15,9]);
  assert.deepEqual(await page.evaluate(() => window.removed),[15,9]);
});
test("auto-resume keeps the pending message past five retries and the former time limit",async () => {
  await pauseForMissingRow();
  const before = Date.now();
  await popup.waitForSelector('#message:has-text("Retry 8.")',{timeout:55000});
  assert.ok(Date.now() - before > 30000);
  assert.deepEqual(await page.evaluate(() => window.menus),[5]);
  assert.deepEqual(await page.evaluate(() => window.removed),[5]);
  await page.evaluate(() => window.restoreRow());
  await done("Run finished");
  assert.deepEqual(await page.evaluate(() => window.removed),[5,4]);
  assert.equal(await popup.innerText("#count"),"2");
  assert.match(await popup.innerText("#resumed"), /once/);
});

test("tall partially visible cards bring their clipped buttons into view and clear a stale toggle", async () => {
  await open("articles&tall");
  await start(2,"0");
  await done("Run finished",22000);
  assert.equal(await page.evaluate(() => window.clippedClicks),0);
  assert.deepEqual(await page.evaluate(() => window.menus),[5,4]);
  assert.deepEqual(await page.evaluate(() => window.removed),[5,4]);
});
test("multi-screen gaps keep scrolling toward older messages", async () => {
  await open("immediate");
  await page.evaluate(() => {
    const gap = document.createElement("div");
    gap.style.height = "1100px";
    document.querySelector("#m5").before(gap);
    feed.scrollTop = feed.scrollHeight;
  });
  await start(4,"0");
  await done("Run finished",24000);
  assert.deepEqual(await page.evaluate(() => window.removed),[8,7,5,4]);
});
test("history added above the viewport is found after reaching the apparent top", async () => {
  await open("immediate");
  await page.evaluate(() => {
    feed.scrollTop=0;
    setTimeout(() => {
      const gap=document.createElement("div");
      gap.style.height = "475px";
      feed.prepend(makeRow(0,true),gap);
      feed.scrollTop = 559;
    }, 1600);
  });
  await popup.evaluate(() => {
    document.querySelector("#latest").click();
    document.querySelector("#limit").value = 4;
    document.querySelector("#seconds").value = 0;
    document.querySelector("#review").click();
    document.querySelector("#start").click();
  });
  await done("Run finished",22000);
  assert.deepEqual(await page.evaluate(() => window.removed),[4,2,1,0]);
});
test("background Stop interrupts a long delay from a different tab", async () => {
  await open("immediate");
  try {
    await start(2,"60");
    await page.waitForFunction(() => window.removed.length===1);
    await popup.bringToFront();
    await popup.reload();
    await popup.click("#stop");
    await done("Stopped");
    assert.deepEqual(await page.evaluate(() => window.removed),[8]);
  } finally { await page.bringToFront(); }
});
async function collapseSlot(id, restoreAfter = 0) {
  await open("articles&immediate");
  await page.evaluate(({id, restoreAfter}) => {
    const row = document.getElementById("m" + id);
    const slot = document.createElement("div");
    row.replaceWith(slot);
    slot.append(row);
    window.afterRemoval = n => {
      if (n !== 5) return;
      slot.replaceChildren(document.createElement("div"));
      if (restoreAfter) setTimeout(() => slot.replaceChildren(row), restoreAfter);
    };
  },{id,restoreAfter});
}

test("collapsed pending row is skipped while older messages are still available",async () => {
  await collapseSlot(4);
  await start(2,"0");
  await done("Run finished",14000);
  assert.deepEqual(await page.evaluate(() => window.menus),[5,2]);
  assert.deepEqual(await page.evaluate(() => window.removed),[5,2]);
  assert.equal(await popup.innerText("#count"),"2");
});
test("collapsed oldest row remains a boundary for the next screen",async () => {
  await collapseSlot(2);
  await start(3,"0");
  await done("Run finished",17000);
  assert.deepEqual(await page.evaluate(() => window.removed),[5,4,1]);
  assert.equal(await popup.innerText("#count"),"3");
});
test("collapsed temporary row is rechecked before advancing",async () => {
  await collapseSlot(4,650);
  await start(2,"0");
  await done("Run finished");
  assert.deepEqual(await page.evaluate(() => window.removed),[5,4]);
});
test("random delay validates bounds and persists separately from fixed delay",async () => {
  await open();
  await popup.fill("#seconds","4.5");
  await popup.click("#random");
  assert.equal(await popup.isVisible("#speed"), false);
  for (const [min,max] of [["6","3"],["-1","2"],["0","60.1"],["1.11","5"],["","1"]]) {
    await popup.fill("#minSeconds", min);
    await popup.fill("#maxSeconds", max);
    await popup.click("#review");
    assert.equal(await popup.isVisible("#confirm"),false);
  }
  await popup.fill("#minSeconds","0");
  await popup.fill("#maxSeconds","60");
  await popup.reload();
  await popup.waitForSelector("#randomDelay:visible");
  await popup.click("#review");
  assert.match(await popup.innerText("#summary"),/Random delay of 0 to 60 sec/);
  await popup.click("#back");
  await popup.fill("#minSeconds","60");
  await popup.click("#review");
  assert.match(await popup.innerText("#summary"),/60 sec between unsends/);
  await popup.click("#back");
  await popup.click("#fixed");
  assert.equal(await popup.inputValue("#seconds"),"4.5");
});

test("random delay samples each interval once and honors both endpoints",async () => {
  await open("immediate");
  await popup.evaluate(async () => {
    const [tab] = await chrome.tabs.query({active:true,currentWindow:true});
    await chrome.scripting.executeScript({target:{tabId:tab.id},func:()=>{
      const draws = [0,0.99999];
      Math.random = () => {
        document.body.dataset.draws = String(Number(document.body.dataset.draws || 0) + 1);
        return draws.shift();
      };
    }});
  });
  await popup.click("#latest");
  await popup.fill("#limit","3");
  await popup.click("#random");
  await popup.fill("#minSeconds","0.2");
  await popup.fill("#maxSeconds","1.5");
  await popup.click("#review");
  assert.match(await popup.innerText("#summary"),/0.2 to 1.5 sec/);
  await popup.click("#start");
  await done("Run finished",20000);
  const {times, draws, removed} = await page.evaluate(() => ({times,draws:document.body.dataset.draws,removed}));
  assert.equal(draws,"2");
  assert.deepEqual(removed,[8,7,5]);
  assert.ok(times[1] - times[0] >= 200);
  assert.ok(times[2] - times[1] >= 1500);
  await popup.click("#reset");
  await popup.click("#fixed");
});

test("rescan catches a missed menu from the original position and stops after a clean pass",async () => {
  await open("articles&immediate&missOnce");
  await start(0,"0");
  assert.match(await done("Run finished",35000), /Pass 3/);
  assert.deepEqual(await page.evaluate(() => window.menus),[5,4,2,1,5]);
  assert.deepEqual(await page.evaluate(() => window.removed),[4,2,1,5]);
});
test("rescan finds a late row after losing the starting message and respects the total limit",async () => {
  await open("articles&immediate");
  await page.evaluate(() => {
    window.afterRemoval = id => {
      if (id === 1) {
        const boundary = document.querySelector("#m6");
        boundary.before(makeRow(41,true),makeRow(42,true));
        feed.firstElementChild.append(makeRow(99,true));
      }
    };
  });
  await start(5,"0");
  await done("Run finished",25000);
  assert.deepEqual(await page.evaluate(() => window.removed),[5,4,2,1,42]);
});
test("rescan follows virtual slots without crossing into newer identical messages",async () => {
  await open("articles&virtual&repeat&immediate");
  await start(0,"0");
  assert.match(await done("Run finished",35000),/Pass 2/);
  assert.deepEqual(await page.evaluate(() => window.removed),[15,9,4,2]);
});
test("rescan at the bottom excludes messages appended after starting",async () => {
  await open("immediate");
  await page.evaluate(() => {
    window.afterRemoval = id => {
      if (id === 8) feed.append(makeRow(99,true));
    };
  });
  await start(0,"0");
  assert.match(await done("Run finished",25000),/Pass 2/);
  assert.deepEqual(await page.evaluate(() => window.menus),[8,7,5,4,2,1]);
});
test("rescan waits for a lost boundary and respects Stop",async () => {
  await open("articles&immediate");
  await page.evaluate(() => {
    window.afterRemoval = id => {
      if (id === 1) document.querySelector("#m6").remove();
    };
  });
  await start(0,"0");
  await popup.waitForSelector('#phase:text-is("Restoring position")',{timeout:20000});
  await popup.click("#stop");
  await done("Stopped");
  assert.deepEqual(await page.evaluate(() => window.menus),[5,4,2,1]);
});
test("slow option appears after other menu items",async () => {
  await open("articles&slowOption");
  await start(1,"0");
  await done("Run finished");
  assert.deepEqual(await page.evaluate(() => window.menus),[5]);
});
for (const flag of ["lingering", "shell", "delayedRemoval"]) {
  test("verification handles " + flag + " without a second click", async () => {
    await open("articles&" + flag);
    await start(1,"0");
    await done("Run finished",22000);
    assert.deepEqual(await page.evaluate(() => window.menus),[5]);
    assert.deepEqual(await page.evaluate(() => window.removed),[5]);
  });
}
test("popup reconnects to the same run and can stop it after repeated reloads",async () => {
  await open("articles&immediate");
  await start(2,"60");
  await page.waitForFunction(() => window.removed.length === 1);
  for (let i = 0; i < 2; i++) {
    await popup.reload();
    await popup.waitForSelector("#stop");
    await popup.waitForFunction(() => document.getElementById("count").textContent === "1");
  }
  await popup.click("#stop");
  assert.match(await done("Stopped"), /Stopped by you/);
  assert.deepEqual(await page.evaluate(() => window.menus),[5]);
  assert.deepEqual(await page.evaluate(() => window.removed),[5]);
});
test("previous active runner must be stopped before a second one can start",async () => {
  await open("articles");
  await popup.evaluate(async () => {
    const [tab]=await chrome.tabs.query({active:true,currentWindow:true});
    await chrome.scripting.executeScript({target:{tabId:tab.id},func:()=>{
      let active=true;
      chrome.runtime.onMessage.addListener((msg,sender,reply)=>{
        if (msg.app!=="unthread:13") return;
        if (msg.action==="activeRun"&&!active) return reply(null);
        if (msg.action==="stop") active=false;
        reply({phase:active?"running":"stopped",target:{name:"Casey Rivera",id:"123456789012345",token:"fixture"},recovering:active,retryCount:12,count:12,checked:14,skipped:0});
      });
    }});
  });
  await popup.reload();
  await popup.waitForSelector("#stop");
  assert.match(await popup.innerText("#message"),/previous version/);
  assert.equal(await popup.isVisible("#review"),false);
  await popup.click("#stop");
  await done("Stopped");
  await popup.click("#reset");
  await popup.waitForSelector("#setup");
  assert.deepEqual(await page.evaluate(() => window.menus),[]);
});
