(() => {
  "use strict";
  const {all, visible} = globalThis.unthreadModules.dom;
  const {PositionLost, articleSelector} = globalThis.unthreadModules.rows;
  const {frame, waitFor} = globalThis.unthreadModules.timing;

  function createHistory(job, targets, start) {
    const {root} = job.chat, s = job.status, box = job.box;
    const {rows, messageId, capture, matches, find, checkPosition, collapsed} = targets;
    const reversed = getComputedStyle(box).flexDirection === "column-reverse";
    const cutoff = document.createRange();
    cutoff.setStartAfter(start.slot);
    cutoff.collapse(true);
    const startDistance = reversed ? -box.scrollTop : box.scrollHeight - box.clientHeight - box.scrollTop;
    const nextId = start.next && messageId(start.next);
    const atTop = () => reversed ? box.scrollHeight - box.clientHeight + box.scrollTop <= 2 : box.scrollTop <= 2;
    const loading = () => {
      const area = box.getBoundingClientRect();
      return all(root,'[aria-busy="true"],[role="progressbar"]').some(el => {
        const r = el.getBoundingClientRect();
        return visible(el) && r.bottom > area.top && r.top < area.bottom;
      });
    };

    function startingEdge() {
      if (start.next && root.contains(start.next) && start.next.parentElement === start.parent &&
          (!nextId || messageId(start.next) === nextId)) {
        return start.next.getBoundingClientRect().top;
      }
      if (root.contains(start.slot) && start.slot.parentElement === start.parent &&
          (!start.id || messageId(start.slot) === start.id || matches(start, start.row))) {
        return start.slot.getBoundingClientRect().bottom;
      }
      if (nextId) {
        const found = all(root, '[id],[data-message-id]').filter(el =>
          (el.id === nextId || el.getAttribute("data-message-id") === nextId) && visible(el));
        if (found.length === 1) return found[0].getBoundingClientRect().top;
      }
      if (!start.next && root.contains(start.parent) && cutoff.startContainer === start.parent) {
        let after = start.parent.childNodes[cutoff.startOffset];
        while (after && after.nodeType !== Node.ELEMENT_NODE) after = after.nextSibling;
        if (after) return after.getBoundingClientRect().top;
        const last = start.parent.lastElementChild;
        return last ? last.getBoundingClientRect().bottom : start.parent.getBoundingClientRect().top;
      }
      throw new PositionLost("Waiting for the original starting point.");
    }

    async function restartBatch() {
      s.message = "Returning to your original starting point…";
      const read = () => {
        checkPosition();
        const edge = startingEdge();
        const inScope = rows().filter(row => row.getBoundingClientRect().bottom <= edge + 0.5);
        return inScope.length ? inScope.map(capture) : null;
      };
      const bottom = () => Math.min(innerHeight, box.getBoundingClientRect().bottom);
      box.scrollTop += startingEdge() - bottom();
      await frame(job);
      await frame(job);
      while (true) {
        const visibleBatch = await waitFor(job, read, 1100);
        if (visibleBatch) return visibleBatch;
        if (loading()) continue;
        if (atTop()) return await waitFor(job, read, 1700) || [];
        const before = box.scrollTop;
        box.scrollTop -= box.clientHeight * 0.6;
        await frame(job);
        await frame(job);
        if (box.scrollTop >= before - 1 && !atTop()) throw new PositionLost("Waiting for history to scroll.");
      }
    }

    async function olderThan(anchor) {
      const above = () => {
        checkPosition();
        const current = find(anchor);
        const boundary = current || (root.contains(anchor.slot) && visible(anchor.slot) &&
          !anchor.slot.querySelector(articleSelector) && anchor.slot);
        if (!boundary) return null;
        const edge = boundary.getBoundingClientRect().top;
        const earlier = rows().filter(el => el !== current && !boundary.contains(el) && el.getBoundingClientRect().bottom <= edge + 1);
        return earlier.length ? earlier.map(capture) : null;
      };
      const alreadyVisible = above();
      if (alreadyVisible) return alreadyVisible;
      s.message = "Looking for older messages…";
      let first = true, topChecks = 0;
      while (true) {
        checkPosition();
        if (!atTop()) {
          const before = box.scrollTop;
          const marker = anchor.empty ? anchor.slot : anchor.row;
          const offset = first ? marker.getBoundingClientRect().top - box.getBoundingClientRect().top : 0;
          const stride = box.clientHeight * 0.6;
          box.scrollTop -= Math.max(32, stride - Math.max(0, offset));
          first = false;
          topChecks = 0;
          await frame(job);
          await frame(job);
          const loaded = await waitFor(job, above, 1150);
          if (loaded) return loaded;
          const awaitingPaint = () => {
            if (!root.contains(anchor.slot) || find(anchor) || collapsed(anchor)) return false;
            const rect = anchor.slot.getBoundingClientRect(), area = box.getBoundingClientRect();
            return rect.bottom > area.top && rect.top < area.bottom;
          };
          if ((loading() || awaitingPaint()) && !atTop()) {
            const delayed = await waitFor(job, above, 2100);
            if (delayed) return delayed;
            if (awaitingPaint()) throw new PositionLost("Waiting for the message list to redraw.");
          }
          if (!atTop() && (box.scrollTop >= before - 1 || (!root.contains(anchor.slot) && !find(anchor)))) {
            throw new PositionLost("Waiting for Instagram to restore the older messages.");
          }
          continue;
        }

        const height = box.scrollHeight;
        const changed = await waitFor(job, () => above() ||
          (!atTop() || box.scrollHeight !== height ? "moved" : null), s.pass > 1 ? 950 : topChecks ? 2700 : 2200);
        if (Array.isArray(changed)) return changed;
        if (changed || loading()) {
          topChecks = 0;
          s.message = "Waiting for older history to load…";
          continue;
        }
        if (!topChecks++) {
          const top = box.scrollTop;
          box.scrollTop += Math.min(96, box.clientHeight * 0.2);
          await frame(job);
          box.scrollTop = top;
          await frame(job);
          continue;
        }
        if (!find(anchor) && !root.contains(anchor.slot)) throw new PositionLost("Waiting for the last known position.");
        return [];
      }
    }

    function restoreStart() {
      box.scrollTop = reversed ? -startDistance : box.scrollHeight - box.clientHeight - startDistance;
    }

    return {restartBatch, olderThan, restoreStart};
  }

  globalThis.unthreadModules.history = {createHistory};
})();
