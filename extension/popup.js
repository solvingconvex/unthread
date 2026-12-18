"use strict";
const $ = id => document.getElementById(id);
const show = (id, visible) => { $(id).hidden = !visible; };
let tabId, target, options, polling, remote;
const isThread = url => /^https:\/\/(www\.)?instagram\.com\/direct\/t\/\d+\/?(?:[?#].*)?$/.test(url);
const app = "unthread:14";
const runnerFiles = [
  "runner/dom.js",
  "runner/rows.js",
  "runner/chat.js",
  "runner/timing.js",
  "runner/menus.js",
  "runner/unsend.js",
  "runner/indicator.js",
  "runner/targets.js",
  "runner/history.js",
  "runner/scan.js",
  "runner.js"
];
let channel = app;

function panel(id) {
  for (const name of ["setup", "confirm", "activity"]) show(name, name === id);
}

function unavailable(reason, inbox = false) {
  clearTimeout(polling);
  show("ready", false);
  show("unavailable", true);
  $("emptyTitle").textContent = inbox ? "Open a conversation" : "Chat unavailable";
  $("reason").textContent = reason;
  show("retry", !inbox);
  show("inbox", inbox);
}

function request(action, extra = {}) {
  return chrome.tabs.sendMessage(tabId, { app:channel, action, target, ...extra });
}

function display(state) {
  clearTimeout(polling);
  if (state.error) return unavailable(state.error);
  target = state.target;
  $("name").textContent = $("name").title = target.name;
  $("identifier").textContent = (remote ? "Background · " : "Thread ") + target.id;
  show("ready", true);
  show("unavailable", false);
  if (state.phase === "ready") return panel("setup");
  panel("activity");
  const active = state.phase === "running";
  $("phase").textContent = active ? (state.pass > 1 ? "Rescanning · Pass " + state.pass : "Unsending messages")
    : state.phase === "stopped" ? "Stopped" : "Run finished";
  for (const key of ["count", "checked", "skipped"]) $(key).textContent = state[key];
  let message = state.message;
  if (active && state.recovering) {
    $("phase").textContent = "Restoring position";
    message = `Retry ${state.retryCount}. Looking for the same message. Keep the chat open or press Stop.`;
  }
  if (channel !== app) {
    message = active
      ? "The previous version is still running. Press Stop to use the update."
      : "The previous run has ended. Return to settings to use the update.";
  }
  if ($("message").textContent !== message) $("message").textContent = message;
  $("resumed").textContent = state.resumes ? `Resumed automatically ${state.resumes === 1 ? "once" : state.resumes + " times"}.` : "";
  $("ignored").textContent = [
    state.left ? `Skipped ${state.left} on the left.` : "",
    state.empty ? `Passed ${state.empty} empty row${state.empty === 1 ? "" : "s"}.` : ""
  ].filter(Boolean).join(" ");
  show("stop", active);
  $("reset").textContent = remote ? "Return to chat" : "Back to settings";
  show("reset", !active);
  if (active) polling = setTimeout(() => send("status"), 400);
}

async function send(action, extra) {
  try {
    display(await request(action, extra));
  } catch {
    unavailable("Couldn’t reach the selected chat. Reopen the extension in the DM.");
  }
}

async function activeRun(id, app) {
  const state = await chrome.tabs.sendMessage(id, {app, action:"activeRun"}).catch(() => null);
  if (state?.phase === "running") return {id, state};
}

async function connect() {
  try {
    remote = false;
    channel = app;
    const [tab] = await chrome.tabs.query({active: true, currentWindow: true});
    if (!isThread(tab?.url)) {
      const available = await chrome.tabs.query({currentWindow:true});
      const runs = (await Promise.all(available.filter(t => isThread(t.url)).map(t => activeRun(t.id, app)))).filter(Boolean);
      if (runs.length === 1) {
        tabId = runs[0].id;
        remote = true;
        return display(runs[0].state);
      }
      if (runs.length > 1) return unavailable("Multiple runs are active. Open the DM tab you want to manage.");
      return unavailable("Select one chat on Instagram, then open Unthread again in that tab.", true);
    }
    tabId = tab.id;
    for (const prior of ["unthread:13","unthread:12","unthread:11","unthread:10","unthread:9","unthread:8"]) {
      const previous = await activeRun(tabId, prior);
      if (previous) {
        channel = prior;
        return display(previous.state);
      }
    }
    const existing = await request("inspect").catch(() => null);
    if (existing) return display(existing);
    await chrome.scripting.executeScript({ target: {tabId}, files: runnerFiles });
    await send("inspect");
  } catch {
    unavailable("Allow the extension to run on this tab and reopen it in the selected chat.");
  }
}

function delay(value) {
  $("speed").value = value;
  $("speed").style.setProperty("--fill", (value / 60 * 100) + "%");
  localStorage.setItem("delay", value);
}
const saved = Number(localStorage.getItem("delay") ?? 3);
$("seconds").value = saved >= 0 && saved <= 60 ? saved : 3;
delay($("seconds").valueAsNumber);
$("speed").oninput = () => {
  $("seconds").value = $("speed").value;
  delay($("speed").valueAsNumber);
};
$("seconds").oninput = () => {
  if ($("seconds").validity.valid) delay($("seconds").valueAsNumber);
};

function chooseDelay(random) {
  $("fixed").setAttribute("aria-pressed", !random);
  $("random").setAttribute("aria-pressed", random);
  show("fixedDelay", !random);
  show("randomDelay", random);
  localStorage.setItem("delayMode", random ? "random" : "fixed");
}

const low = $("minSeconds"), high = $("maxSeconds");
function saveRange() {
  high.setCustomValidity(low.valueAsNumber > high.valueAsNumber ? "Maximum must be at least the minimum." : "");
  if (low.validity.valid && high.validity.valid) {
    localStorage.setItem("minSeconds", low.value);
    localStorage.setItem("maxSeconds", high.value);
  }
}
for (const input of [low, high]) {
  input.value = localStorage.getItem(input.id) ?? input.defaultValue;
  input.oninput = saveRange;
}
saveRange();
$("fixed").onclick = () => chooseDelay(false);
$("random").onclick = () => chooseDelay(true);
chooseDelay(localStorage.getItem("delayMode") === "random");

function chooseLimit(limited) {
  $("all").setAttribute("aria-pressed", !limited);
  $("latest").setAttribute("aria-pressed", limited);
  show("limitRow", limited);
}
$("all").onclick = () => chooseLimit(false);
$("latest").onclick = () => chooseLimit(true);
$("inbox").onclick = () => chrome.tabs.create({url:"https://www.instagram.com/direct/inbox/"});
$("retry").onclick = connect;
$("review").onclick = () => {
  const limited = !$("limitRow").hidden;
  const random = !$("randomDelay").hidden;
  if (limited && !$("limit").reportValidity()) return;
  if (random) {
    saveRange();
    if (!low.reportValidity() || !high.reportValidity()) return;
  } else if (!$("seconds").reportValidity()) return;
  const minSeconds = random ? low.valueAsNumber : $("seconds").valueAsNumber;
  const maxSeconds = random ? high.valueAsNumber : minSeconds;
  options = { minSeconds, maxSeconds, limit: limited ? $("limit").valueAsNumber : 0 };
  const n = options.limit;
  const scope = n ? `up to ${n} eligible message${n === 1 ? "" : "s"}` : "all eligible messages";
  const timing = minSeconds !== maxSeconds ? `Random delay of ${minSeconds} to ${maxSeconds} sec between unsends.`
    : minSeconds ? `${minSeconds} sec between unsends.` : "No added delay.";
  $("summary").textContent = `Unsend ${scope} from the lowest visible message upward. Rescan until clear or the limit is reached. Newer messages stay untouched. ${timing}`;
  $("start").textContent = n ? "Unsend up to " + n : "Unsend from here";
  panel("confirm");
  $("back").focus();
};
$("back").onclick = () => panel("setup");
$("start").onclick = () => send("start", options);
$("stop").onclick = () => send("stop");
$("reset").onclick = () => {
  if (channel !== app) return connect();
  if (remote) return chrome.tabs.update(tabId, {active:true});
  return send("reset");
};
connect();
