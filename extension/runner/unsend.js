(() => {
  "use strict";
  const {visible} = globalThis.unthreadModules.dom;
  const {articleSelector, toolsSelector, side, PositionLost} = globalThis.unthreadModules.rows;
  const {check} = globalThis.unthreadModules.chat;
  const {waitFor, frame} = globalThis.unthreadModules.timing;
  const {hover, moreButton, activeLayer, overlays, isUnsend, visibleActions,
    findMenu, closeMenu, confirmationButton, dismissAfterRemoval} = globalThis.unthreadModules.menus;

  function clickAction(job, row, button) {
    check(job);
    if (!job.chat.root.contains(row) || !job.matchesActive(row) ||
      side(row, job.box, !!job.chat.composer) !== 1 || !activeLayer(button) || !isUnsend(button) ||
      button.matches(':disabled,[aria-disabled="true"]')) throw Error("The message or its Unsend control changed.");
    button.click();
  }

  async function unsend(job, row, menu, item) {
    const removed = () => {
      if (job.chat.root.contains(row) && visible(row)) {
        if (!job.chat.composer || row.getBoundingClientRect().height > 0 ||
            row.querySelector(articleSelector + "," + toolsSelector)) return false;
      }
      return !job.findActive();
    };
    clickAction(job, row, item);
    const outcome = () => removed() ? "removed" : confirmationButton(item);
    let result = await waitFor(job, outcome, 6500);
    if (!result && !overlays().length && !activeLayer(item)) {
      job.status.message = "Waiting for Instagram to finish the unsend…";
      result = await waitFor(job, outcome, 6500);
    }
    if (!result) throw Error("Instagram didn’t show a recognized confirmation or remove the message. Check the chat.");
    if (result !== "removed") clickAction(job, row, result);
    await frame(job);
    await frame(job);
    const clear = () => removed() && !activeLayer(item) && !overlays().length;
    if (!await waitFor(job, clear, 900)) {
      job.status.message = "Waiting for Instagram to finish the unsend…";
      if (!await waitFor(job, removed, 12000)) {
        throw Error("Couldn’t verify removal. The message is still present. No second Unsend was sent.");
      }
      dismissAfterRemoval(menu, item);
      if (!await waitFor(job, clear, 5000)) {
        throw Error(removed() ? "The message disappeared, but Instagram left a menu or dialog open."
          : "Couldn’t verify removal after Instagram redrew the chat.");
      }
    }
    job.status.count++;
    job.update();
    if (job.limit && job.status.count >= job.limit) return;
    const ticks = job.minTicks + (job.span ? Math.floor(Math.random() * (job.span + 1)) : 0);
    job.next = performance.now() + ticks * 100;
  }

  async function processRow(job, row) {
    if (overlays().length) throw Error("Close open menus or dialogs before continuing.");
    const needsHover = !job.chat.composer;
    if (needsHover) hover(row, true);
    try {
      const button = await waitFor(job, () => {
        const scope = job.chat.composer ? row.querySelector(toolsSelector) : row;
        return scope && moreButton(scope);
      }, 1400);
      if (!job.matchesActive(row)) return "redraw";
      if (!button) { job.status.skipped++; return; }
      const box = job.box;
      const area = box.getBoundingClientRect();
      const control = button.getBoundingClientRect();
      const top = Math.max(0, area.top), bottom = Math.min(innerHeight, area.bottom);
      if (control.height && (control.top < top || control.bottom > bottom)) {
        const delta = (control.top + control.bottom - top - bottom) / 2;
        box.scrollTop += delta;
        await frame(job);
        await frame(job);
        if (!job.matchesActive(row) || !row.contains(button)) return "redraw";
        const moved = button.getBoundingClientRect();
        if (moved.bottom <= top || moved.top >= bottom) {
          throw new PositionLost("Waiting for the message controls to come into view.");
        }
      }
      const before = job.chat.composer ? null : visibleActions();
      check(job);
      if (!job.chat.root.contains(row) || !row.contains(button) || overlays().length) {
        throw Error("The message list changed. Check the chat and try again.");
      }
      const wasExpanded = button.getAttribute("aria-expanded") === "true";
      button.click();
      const opened = await waitFor(job, () => findMenu(job.chat, before), wasExpanded ? 1200 : 4500);
      if (!opened && !overlays().length && (!job.matchesActive(row) || job.chat.composer)) {
        return "redraw";
      }
      if (!opened) throw Error("Couldn’t recognize the message menu. Check Instagram’s layout and language.");
      const ready = item => item && !item.matches(':disabled,[aria-disabled="true"]');
      if (!ready(opened.item)) {
        job.status.message = "Waiting for the Unsend option…";
        await waitFor(job, () => {
          const current = findMenu(job.chat, before);
          return !job.matchesActive(row) || !current || current.menu !== opened.menu || ready(current.item);
        }, 4000);
      }
      await frame(job);
      const verified = findMenu(job.chat, before);
      if (!verified && !visible(opened.menu) && !overlays().length) return "redraw";
      if (!job.matchesActive(row)) {
        if (verified?.menu === opened.menu) await closeMenu(job, opened.menu, button);
        if (!overlays().length && !visible(opened.menu)) return "redraw";
      }
      if (!verified || verified.menu !== opened.menu) throw Error("The message menu changed unexpectedly.");
      const {menu, item} = verified;
      job.status.checked++;
      if (!ready(item)) {
        job.status.skipped++;
        await closeMenu(job, menu, button);
      } else {
        await unsend(job, row, menu, item);
      }
    } finally {
      if (needsHover && row.isConnected) hover(row, false);
    }
  }

  globalThis.unthreadModules.unsend = {processRow};
})();
