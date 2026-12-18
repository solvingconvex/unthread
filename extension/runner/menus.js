(() => {
  "use strict";
  const {all, label, clean, visible} = globalThis.unthreadModules.dom;
  const {rowSelector} = globalThis.unthreadModules.rows;
  const {waitFor} = globalThis.unthreadModules.timing;

  const menuSelector = '[role="menu"], [role="listbox"]';
  const dialogSelector = '[role="dialog"], [role="alertdialog"], [aria-modal="true"]';
  const actionSelector = 'button,[role="button"],[role="menuitem"],[role="option"],[tabindex="0"]';

  function hover(row, enter) {
    const bubble = row.querySelector('[dir="auto"]') || row.querySelector('video, img, [role="none"], [role="gridcell"]') || row;
    for (const kind of enter ? ["pointerover","mouseover","mouseenter","mousemove"] : ["pointerout","mouseout","mouseleave"]) {
      const EventType = kind.startsWith("pointer") ? PointerEvent : MouseEvent;
      const r = bubble.getBoundingClientRect();
      bubble.dispatchEvent(new EventType(kind, {bubbles:true, view:window,
        clientX:r.left + r.width / 2, clientY:r.top + r.height / 2, relatedTarget:document.body}));
    }
  }

  function moreButton(row) {
    const found = new Set();
    for (const el of all(row, '[aria-label],svg title,[aria-haspopup="menu"]')) {
      const text = label(el) || (el.localName === "title" ? clean(el.textContent) : "");
      if (!/^(?:(?:see |show )?more(?: options| actions)?(?: for (?:this )?message\b.*)?|message options)$/i.test(text)
          && !(el.getAttribute("aria-haspopup") === "menu" && !text)) continue;
      const btn = el.closest('button,[role="button"],[aria-haspopup="menu"]');
      if (btn && row.contains(btn) && !btn.closest("a") && !btn.matches(':disabled,[aria-disabled="true"]')) found.add(btn);
    }
    if (found.size > 1) throw Error("Multiple message menus appeared in one row. No action was taken on it.");
    return [...found][0];
  }

  const activeLayer = el => visible(el) && !el.closest('[aria-hidden="true" i],[inert]');
  const overlays = () => all(document, menuSelector + "," + dialogSelector).filter(activeLayer);
  const actionText = el => label(el) || clean(el.innerText);
  const isUnsend = el => /^unsend(?: message)?(?: for everyone)?$/i.test(actionText(el));
  function actions(root) {
    const items = all(root, actionSelector).filter(activeLayer);
    return items.filter(el => !items.some(other => el !== other && el.contains(other) && isUnsend(other)));
  }
  function onlyUnsend(items) {
    const matches = items.filter(isUnsend);
    if (matches.length > 1) throw Error("More than one Unsend option appeared. Close the menu and try again.");
    return matches[0];
  }

  function findMenu(chat, before) {
    const menus = overlays();
    if (menus.length) {
      const top = menus.filter(el => !menus.some(other => other !== el && other.contains(el)));
      if (top.length !== 1) throw Error("Multiple menus are open. Close them and try again.");
      const menu = top[0];
      const items = actions(menu);
      if (items.length) return {menu, item:onlyUnsend(items)};
    }
    if (!before) return null;
    const added = all(document, actionSelector).filter(el => !chat.root.contains(el) &&
      !before.has(el) && activeLayer(el) && !el.closest(rowSelector + ",nav"));
    const sibling = added.find(el => /^(copy|forward|reply|report|delete for you|edit|pin|copy text)$/i.test(actionText(el)));
    if (!sibling) return null;
    const item = onlyUnsend(added);
    if (item && ![sibling.parentElement, sibling.parentElement?.parentElement, sibling.parentElement?.parentElement?.parentElement]
      .some(parent => parent && parent !== document.body && parent.contains(item))) {
      throw Error("Couldn’t verify the message menu.");
    }
    return {menu:sibling, item};
  }

  async function closeMenu(job, menu, button) {
    const closed = () => !activeLayer(menu) && !overlays().length;
    if (closed()) return;
    if (job.chat.composer && button.isConnected && button.getAttribute("aria-expanded") === "true") {
      button.click();
      if (await waitFor(job, closed, 450)) return;
    }
    menu.dispatchEvent(new KeyboardEvent("keydown", {key:"Escape",code:"Escape",bubbles:true,cancelable:true}));
    if (await waitFor(job, closed, 350)) return;
    if (button.isConnected && button.getAttribute("aria-expanded") === "true") button.click();
    else {
      for (const event of ["pointerdown","mousedown","mouseup","click"]) {
        document.body.dispatchEvent(new MouseEvent(event, {bubbles:true, cancelable:true}));
      }
    }
    if (!await waitFor(job, closed, 1300)) throw Error("Couldn’t close the menu. Press Esc and try again.");
  }

  function confirmationButton(item) {
    const dialogs = all(document, dialogSelector).filter(activeLayer);
    const modals = dialogs.filter(el => el.matches('[aria-modal="true"],[role="alertdialog"]'));
    const candidates = modals.length ? modals : dialogs.filter(el => !el.contains(item));
    if (candidates.length !== 1) return null;
    const [dialog] = candidates;
    const buttons = all(dialog, 'button,[role="button"]').filter(el =>
      activeLayer(el) && el.closest(dialogSelector) === dialog);
    const matches = buttons.filter(isUnsend);
    if (matches.length !== 1 || matches[0] === item ||
        matches[0].matches(':disabled,[aria-disabled="true"]') ||
        !buttons.some(el => /^cancel$/i.test(actionText(el)))) return null;

    const text = clean(dialog.innerText);
    if (/^unsend message\?(?:\s|$)/i.test(text) || /^unsend message\?$/i.test(label(dialog))) return matches[0];
    if (!modals.length && !label(dialog) && buttons.length === 2 &&
        buttons.every(el => el.localName === "button") && /^(cancel ?unsend|unsend ?cancel)$/i.test(text)) return matches[0];
    return null;
  }

  function visibleActions() {
    return new Set(all(document, actionSelector).filter(visible));
  }

  function dismissAfterRemoval(menu, item) {
    const open = overlays();
    if (activeLayer(menu) && activeLayer(item) && open.every(el => el === menu || menu.contains(el)) &&
        !menu.matches('[aria-modal="true"],[role="alertdialog"]') &&
        !actions(menu).some(el => /^cancel$/i.test(actionText(el)))) {
      menu.dispatchEvent(new KeyboardEvent("keydown", {key:"Escape",code:"Escape",bubbles:true,cancelable:true}));
    }
  }

  globalThis.unthreadModules.menus = {hover, moreButton, activeLayer, overlays, isUnsend, visibleActions,
    findMenu, closeMenu, confirmationButton, dismissAfterRemoval};
})();
