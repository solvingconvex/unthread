(() => {
  "use strict";
  const {visible} = globalThis.unthreadModules.dom;
  const {PositionLost} = globalThis.unthreadModules.rows;
  const {frame, waitUntil} = globalThis.unthreadModules.timing;
  const {overlays} = globalThis.unthreadModules.menus;
  const {processRow} = globalThis.unthreadModules.unsend;
  const {createTargets} = globalThis.unthreadModules.targets;
  const {createHistory} = globalThis.unthreadModules.history;

  async function walk(job) {
    const {root} = job.chat, s = job.status;
    const targets = createTargets(job);
    const {rows, capture, matches, find, checkPosition, resolve, reconnect} = targets;
    const box = job.box;
    if (overlays().length) throw Error("Close menus or dialogs in Instagram and try again.");

    let batch = rows().map(capture);
    if (!batch.length) throw Error("No messages are visible. Scroll to the place you want to start and try again.");
    const start = {...batch[0]};
    const {restartBatch, olderThan, restoreStart} = createHistory(job, targets, start);

    async function resumeAt(entry, step, returning = false) {
      let backoff = 500;
      s.retryCount = 0;
      try {
        while (true) {
          checkPosition();
          try {
            const result = await step();
            if (s.retryCount) s.resumes++;
            return result;
          } catch (error) {
            if (!(error instanceof PositionLost)) throw error;
            checkPosition();
            if (overlays().length) throw Error("A menu or dialog interrupted recovery.");
            s.retryCount++;
            job.update(true);
            if (returning) {
              restoreStart();
            } else if (root.contains(entry.slot) && visible(entry.slot)) {
              const rect = entry.slot.getBoundingClientRect();
              box.scrollTop += rect.top - box.getBoundingClientRect().top - box.clientHeight * 0.4;
            } else if (!find(entry)) {
              box.scrollTop = entry.scroll;
            }
            await waitUntil(job, performance.now() + backoff);
            backoff = Math.min(backoff * 2, 4000);
            checkPosition();
            if (overlays().length) throw Error("A menu or dialog interrupted recovery.");
            if (!returning) reconnect(entry, batch);
          }
        }
      } finally {
        if (s.recovering) job.update();
      }
    }

    const loadOlder = entry => resumeAt(entry, async () => {
      await resolve(entry);
      return olderThan(entry);
    });

    while (true) {
      const initialCount = s.count;
      s.left = s.empty = s.skipped = 0;
      while (batch.length) {
        let older = [];
        for (const [index, entry] of batch.entries()) {
          checkPosition();
          const {position} = entry;
          if (index === batch.length - 1) {
            if (position === 1 && job.limit === s.count + 1) {
              older = null;
            } else older = await loadOlder(entry);
          }
          if (entry.empty) { s.empty++; continue; }
          if (position < 0) { s.left++; continue; }
          if (!position) { s.skipped++; continue; }
          if (performance.now() < job.next) {
            s.message = "Waiting between unsends. You can switch tabs.";
            await waitUntil(job, job.next);
          }
          job.matchesActive = candidate => matches(entry, candidate);
          job.findActive = () => find(entry);
          await resumeAt(entry, async () => {
            for (let attempt = 0; ; attempt++) {
              const row = await resolve(entry);
              if (!row) { s.empty++; return; }
              if (s.recovering) job.update();
              s.message = "Working upward. Keep this tab open. You can switch tabs or minimize Chrome.";
              if (await processRow(job, row) !== "redraw") return;
              if (attempt >= 2) throw new PositionLost("The message kept changing before its menu opened.");
              await frame(job);
            }
          });
          if (job.limit && s.count >= job.limit) return "Reached your message limit.";
          if (older === null) older = await loadOlder(entry);
        }
        batch = older;
      }
      checkPosition();
      if (s.pass > 1 && s.count === initialCount) break;
      s.pass++;
      job.update();
      batch = await resumeAt(start, restartBatch, true);
    }
    if (s.skipped) throw Error("Some message controls were unavailable. No more verified Unsend options were found.");
    return "Pass " + s.pass + " found no more eligible messages in the original range.";
  }

  globalThis.unthreadModules.scan = {walk};
})();
