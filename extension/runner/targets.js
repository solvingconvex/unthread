(() => {
  "use strict";
  const {all, clean, visible} = globalThis.unthreadModules.dom;
  const {articleSelector, toolsSelector, rowSelector, articleRows, scrollBox, messageRows, side, PositionLost} = globalThis.unthreadModules.rows;
  const {check} = globalThis.unthreadModules.chat;
  const {frame, waitFor} = globalThis.unthreadModules.timing;

  function createTargets(job) {
    const {root} = job.chat, s = job.status;
    const articles = !!job.chat.composer;
    const box = job.box = articles ? root : scrollBox(root);
    const rows = () => messageRows(root, box, articles);
    function slotFor(row) {
      let slot = row;
      const parent = row.parentElement;
      const stamp = row.previousElementSibling;
      if (articles && stamp && parent !== root && parent.childElementCount === 2 &&
          parent.parentElement?.childElementCount === 1 &&
          !stamp.matches(articleSelector + ',[role="group"]') &&
          !stamp.querySelector(articleSelector + "," + toolsSelector) &&
          /\b\d{1,2}:\d{2}(?:\s*[ap]m)?$/i.test(clean(stamp.textContent))) {
        slot = parent;
      }
      while (slot.parentElement && slot.parentElement !== root && slot.parentElement !== box &&
        slot.parentElement.childElementCount === 1) slot = slot.parentElement;
      return slot;
    }
    const messageId = row => row.getAttribute("data-message-id") || row.id ||
      row.querySelector(articleSelector)?.getAttribute("data-message-id") || "";
    const content = row => {
      const bubble = row.querySelector(articles ? articleSelector : '[dir="auto"]');
      return bubble ? clean(bubble.textContent) : "";
    };
    function capture(row) {
      const slot = slotFor(row);
      return {row, slot, parent:slot.parentElement, previous:slot.previousElementSibling,
        next:slot.nextElementSibling, id:messageId(row), text:content(row), position:side(row, box, articles),
        scroll:box.scrollTop};
    }
    function matches(entry, row) {
      return root.contains(row) && visible(row) && entry.id === messageId(row) &&
        entry.text === content(row) && entry.position === side(row, box, articles);
    }
    function find(entry) {
      if (matches(entry, entry.row)) return entry.row;
      let slot = entry.slot;
      if (!root.contains(slot) && entry.parent?.isConnected) {
        const {previous, next} = entry;
        if (previous?.parentElement === entry.parent && next?.parentElement === entry.parent &&
          previous.nextElementSibling?.nextElementSibling === next) slot = previous.nextElementSibling;
      }
      if (root.contains(slot)) {
        const candidates = articles ? articleRows(slot) : [slot, ...all(slot, rowSelector)];
        const local = candidates.filter(row => matches(entry, row));
        if (local.length === 1) return local[0];
      }
      if (!entry.id) return null;
      const byId = rows().filter(row => matches(entry, row));
      return byId.length === 1 ? byId[0] : null;
    }
    const checkPosition = () => {
      check(job);
      if (!box.isConnected) throw Error("The chat pane was replaced. Reopen Unthread in the selected chat.");
    };
    function collapsed(entry) {
      const {slot, parent} = entry;
      if (!articles || slot.parentElement !== parent || !root.contains(slot) ||
          !visible(slot) || slot.querySelector(articleSelector + "," + toolsSelector + ',[aria-haspopup="menu"]')) return false;
      const rect = slot.getBoundingClientRect(), area = box.getBoundingClientRect();
      return rect.height < 1 && rect.width > 0 && rect.top >= area.top - 1 && rect.top <= area.bottom + 1;
    }
    async function resolve(entry) {
      checkPosition();
      let row = find(entry);
      if (!row) {
        if (entry.empty && collapsed(entry)) return null;
        s.message = "Waiting for Instagram to redraw the messages…";
        if (root.contains(entry.slot) && visible(entry.slot)) {
          const rect = entry.slot.getBoundingClientRect(), area = box.getBoundingClientRect();
          if (rect.height < 1 || rect.bottom <= area.top + 2 || rect.top >= area.bottom - 2 ||
              (articles && !entry.slot.querySelector(articleSelector) && (rect.top < area.top || rect.bottom > area.bottom))) {
            box.scrollTop += rect.top - area.top - box.clientHeight * 0.45;
          }
        }
        row = await waitFor(job, () => find(entry), 2500);
        if (!row && collapsed(entry)) {
          await frame(job);
          if (collapsed(entry)) {
            entry.empty = true;
            return null;
          }
          row = find(entry);
        }
      }
      if (!row) throw new PositionLost("The next message couldn’t be matched safely.");
      if (row !== entry.row) Object.assign(entry, capture(row));
      return row;
    }

    function reconnect(entry, batch) {
      if (entry.slot.isConnected || !entry.text || find(entry)) return;
      const index = batch.indexOf(entry);
      if (index < 0) return;
      const live = rows();
      const candidates = live.filter(row => matches(entry, row));
      if (candidates.length !== 1) return;
      const offset = live.indexOf(candidates[0]) - index;
      const related = [];
      for (let i = index; i >= 0 && live[i + offset] && matches(batch[i], live[i + offset]); i--) related.push(i);
      for (let i = index + 1; i < batch.length && live[i + offset] && matches(batch[i], live[i + offset]); i++) related.push(i);
      if (new Set(related.map(i => batch[i].text).filter(Boolean)).size < 3) return;
      for (const i of related) Object.assign(batch[i], capture(live[i + offset]));
    }

    return {rows, messageId, capture, matches, find, checkPosition, collapsed, resolve, reconnect};
  }

  globalThis.unthreadModules.targets = {createTargets};
})();
