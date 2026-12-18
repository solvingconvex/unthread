(() => {
  "use strict";
  const {check} = globalThis.unthreadModules.chat;

  function pause(job, ms, kind) {
    return new Promise(resolve => {
      let animation, observer;
      const finish = () => {
        clearTimeout(timer);
        if (animation != null) cancelAnimationFrame(animation);
        observer?.disconnect();
        document.removeEventListener("visibilitychange", finish);
        job.wake = null;
        resolve();
      };
      const timer = setTimeout(finish, ms);
      job.wake = finish;
      document.addEventListener("visibilitychange", finish);
      if (kind === "frame" && !document.hidden) animation = requestAnimationFrame(finish);
      if (kind === "dom" && document.hidden) {
        observer = new MutationObserver(finish);
        observer.observe(document.body, {subtree:true, childList:true, attributes:true,
          attributeFilter:["hidden","aria-expanded","aria-hidden","role","style","class"]});
      }
    });
  }

  async function waitFor(job, find, timeout) {
    const until = performance.now() + timeout;
    let interval = 16;
    do {
      check(job);
      const result = find();
      if (result) return result;
      await pause(job, Math.min(interval, Math.max(0, until - performance.now())), "dom");
      interval = Math.min(100, interval * 1.5);
    } while (performance.now() < until);
    check(job);
    return find() || null;
  }
  const frame = async job => {
    await pause(job, document.hidden ? 32 : 120, "frame");
    check(job);
  };

  async function waitUntil(job, until) {
    while (performance.now() < until) {
      check(job);
      await pause(job, Math.min(1000, until - performance.now()), "delay");
    }
    check(job);
  }

  function cancel(job, reason) {
    job.cancelled = reason;
    job.status.message = "Stopping…";
    job.wake?.();
  }

  globalThis.unthreadModules.timing = {waitFor, frame, waitUntil, cancel};
})();
