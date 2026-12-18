(() => {
  "use strict";
  const {route} = globalThis.unthreadModules.chat;
  const {cancel} = globalThis.unthreadModules.timing;

  const font = new FontFace("Unthread Mono", `url("${chrome.runtime.getURL("fonts/jetbrains-mono.woff2")}")`, {weight:"100 800"});

  function showStop(job) {
    document.fonts.add(font);
    const host = document.createElement("div");
    host.style.cssText = "all:initial;position:fixed;bottom:18px;left:18px;z-index:2147483647";
    const shadow = host.attachShadow({mode:"closed"});
    const strip = document.createElement("div");
    strip.style.cssText = 'display:flex;align-items:center;gap:16px;padding:7px 7px 7px 14px;border:1px solid #37373f;border-radius:10px;background:#151519;color:#f5f5f7;font:500 12px/1.5 "Unthread Mono",monospace;box-shadow:0 3px 16px #17102a33';
    const text = document.createElement("span");
    const stop = document.createElement("button");
    stop.style.cssText = "cursor:pointer;border:0;border-radius:6px;background:#40252e;color:#ffadba;font:inherit;padding:7px 12px";
    stop.textContent = "Stop";
    stop.onclick = () => cancel(job, "Stopped by you.");
    strip.append(text, stop);
    shadow.append(strip);
    document.body.append(host);
    job.update = (recovering = false) => {
      job.status.recovering = recovering;
      const status = job.status.count + " unsent" + (job.status.pass > 1 ? " · Pass " + job.status.pass : "");
      text.textContent = "Unthread · " + status + (recovering ? " · Retry " + job.status.retryCount : "");
    };
    job.update();
    const onPointer = e => {
      if (e.isTrusted && e.target !== host) cancel(job, "Stopped because you interacted with the page.");
    };
    const onKey = e => {
      if (!e.isTrusted || ["Alt","Control","Meta","Shift"].includes(e.key)) return;
      if (e.key !== "Escape" && (e.ctrlKey || e.altKey || e.metaKey)) return;
      cancel(job, "Stopped by keyboard input.");
    };
    const onLeave = () => cancel(job, "The page changed.");
    const controller = new AbortController();
    const options = {capture:true, signal:controller.signal};
    document.addEventListener("pointerdown", onPointer, options);
    document.addEventListener("wheel", onPointer, {...options, passive:true});
    document.addEventListener("keydown", onKey, options);
    window.addEventListener("pagehide", onLeave, options);
    window.addEventListener("popstate", onLeave, options);
    return () => {
      controller.abort();
      if (route() === job.chat.id && !document.hidden) {
        const s = job.status;
        text.textContent = "Unthread · " + (s.phase === "stopped" ? "Stopped" : "Finished") +
          " · " + s.count + " unsent";
        stop.textContent = "Dismiss";
        stop.style.cssText += ";background:#303037;color:#f5f5f7";
        stop.onclick = () => host.remove();
        if (s.phase === "stopped") {
          strip.style.maxWidth = "340px";
          text.textContent += " · " + s.message;
        }
        setTimeout(() => host.remove(), 6000);
      } else host.remove();
    };
  }

  globalThis.unthreadModules.indicator = {showStop};
})();
