(() => {
  "use strict";
  const app = "unthread:14";
  const modules = globalThis.unthreadModules;
  delete globalThis.unthreadModules;
  if (globalThis.unthreadInstalled === app) return;

  const {readChat, check} = modules.chat;
  const {cancel} = modules.timing;
  const {showStop} = modules.indicator;
  const {overlays} = modules.menus;
  const {walk} = modules.scan;
  let selection, state, current;

  function inspect() {
    const chat = readChat();
    const {id, root, name} = chat;
    if (!selection || selection.root !== root || selection.id !== id || selection.name !== name ||
      selection.composer !== chat.composer || selection.heading !== chat.heading) {
      selection = {...chat, token: crypto.randomUUID()};
      state = {phase: "ready", target: {id, name, token: selection.token}};
    }
    return state;
  }

  async function run(job) {
    const s = job.status;
    const removeStop = showStop(job);
    try {
      check(job);
      s.message = await walk(job);
      s.phase = "finished";
    } catch (error) {
      s.phase = "stopped";
      s.message = error.message + (overlays().length ? " Close the open menu or dialog before restarting." : "");
    } finally {
      removeStop();
      current = null;
    }
  }

  function handle(msg) {
    if (msg.action === "activeRun") return current ? state : null;
    if (msg.action === "inspect") return current ? state : inspect();
    if (!selection || msg.target?.token !== selection.token) throw Error("Reopen Unthread to select the conversation.");
    if (msg.action === "stop" && current) cancel(current, "Stopped by you.");
    if (current || msg.action === "status" || msg.action === "stop") return state;
    if (msg.action === "reset") {
      state.phase = "ready";
      return inspect();
    }
    if (msg.action !== "start" || state.phase !== "ready") return state;
    const {minSeconds:min, maxSeconds:max} = msg;
    if (![min, max].every(n => Number.isFinite(n) && Number.isInteger(n * 10)) ||
      min < 0 || max > 60 || min > max ||
      !Number.isInteger(msg.limit) || msg.limit < 0 || msg.limit > 10000) throw Error("Invalid delay or message limit.");
    const job = {chat:selection, minTicks:min * 10, span:max * 10 - min * 10, limit:msg.limit, next:0, status:state};
    check(job);
    Object.assign(state, {phase:"running", resumes:0, pass:1, count:0, checked:0, skipped:0, left:0, empty:0, message:"Preparing the chat…"});
    current = job;
    void run(job);
    return state;
  }

  chrome.runtime.onMessage.addListener((msg, sender, reply) => {
    if (sender.id !== chrome.runtime.id || msg?.app !== app) return;
    try { reply(handle(msg)); }
    catch (error) { reply({error:error.message}); }
  });
  globalThis.unthreadInstalled = app;
})();
