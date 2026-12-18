(() => {
  "use strict";
  const app = "unthread:14";
  if (globalThis.unthreadInstalled === app) return;
  globalThis.unthreadInstalled = app;

  const all = (node, selector) => [...node.querySelectorAll(selector)];
  const clean = text => (text || "").replace(/\s+/g, " ").trim();
  const label = node => clean(node.getAttribute("aria-label"));
  const visible = node => node.isConnected && node.getClientRects().length > 0 && getComputedStyle(node).visibility !== "hidden";
  const scrollable = el => el.clientHeight > 60 && /(auto|scroll|overlay)/.test(getComputedStyle(el).overflowY);
  const rowSelector = '[role="row"], [role="listitem"], [data-message-id]';
  const menuSelector = '[role="menu"], [role="listbox"]';
  const dialogSelector = '[role="dialog"], [role="alertdialog"], [aria-modal="true"]';
  const actionSelector = 'button,[role="button"],[role="menuitem"],[role="option"],[tabindex="0"]';
  const route = () => /^https:\/\/(www\.)?instagram\.com$/.test(location.origin) &&
    location.pathname.match(/^\/direct\/t\/(\d+)\/?$/)?.[1];
  const titlePattern = /^(?:messages in (?:the )?conversation with|messages with|conversation with|thread with)\s+(.+)$/i;
  let selection, state, current;
  class PositionLost extends Error {}

  const articleSelector = '[role="article"],article';
  const toolsSelector = '[role="group"][aria-label="Message actions" i]';
  const composerSelector = '[role="textbox"][contenteditable="true"]';
  function articleRows(root) {
    const rows = [];
    for (const strip of all(root, toolsSelector)) {
      const row = strip.parentElement?.closest('[role="group"]');
      if (!row || !root.contains(row) || row.querySelectorAll(articleSelector).length !== 1 ||
        row.querySelectorAll(toolsSelector).length !== 1) continue;
      rows.push(row);
    }
    return rows;
  }

  function findArticleChat() {
    const roots = new Set();
    for (const row of articleRows(document)) {
      if (!visible(row) || row.closest('nav,[role="navigation"],[role="dialog"]')) continue;
      for (let el = row.parentElement; el && !el.matches('main,[role="main"],body'); el = el.parentElement) {
        if (scrollable(el)) {
          roots.add(el);
          break;
        }
      }
    }
    if (roots.size !== 1) return null;
    const [root] = roots;
    const main = root.closest('main,[role="main"]');
    if (!main || root.querySelector(composerSelector)) return null;
    const rect = root.getBoundingClientRect();
    const composers = all(main, composerSelector).filter(el => {
      const r = el.getBoundingClientRect();
      return visible(el) && r.top >= rect.bottom - 3 && r.left >= rect.left - 3 && r.right <= rect.right + 3;
    });
    if (composers.length !== 1) return null;
    const [composer] = composers;
    let pane = root.parentElement;
    while (pane && !pane.contains(composer)) pane = pane.parentElement;
    if (!pane || pane === main || pane.querySelector('nav,[role="navigation"]')) return null;
    const headings = all(pane.parentElement, 'a h2, header h2, [role="link"] [role="heading"]').filter(el => {
      const r = el.getBoundingClientRect();
      return visible(el) && !root.contains(el) && r.bottom <= rect.top + 3 && r.left >= rect.left && r.right <= rect.right;
    });
    const heading = headings.length === 1 ? headings[0] : null;
    return {root, pane, composer, heading, name:clean(heading?.textContent) || "Open conversation"};
  }

  function inspect() {
    const id = route();
    if (!id) throw Error("Open a single Instagram DM and try again.");
    const candidates = all(document, '[aria-label*="conversation with" i],[aria-label^="Messages with " i],[aria-label^="Thread with " i]')
      .filter(el => titlePattern.test(label(el)) && visible(el) &&
        !el.matches('a,button,[role="button"],[role="link"]') && !el.closest('nav,[role="navigation"]'));
    const namedLists = candidates.filter(el => /^messages /i.test(label(el)));
    const lists = namedLists.length ? namedLists : candidates;
    const roots = lists.filter(el => !lists.some(child => child !== el && el.contains(child)));
    if (roots.length > 1) throw Error("Select just one message list. Close any other visible chats and try again.");
    const chat = roots.length ? {root:roots[0], name:label(roots[0]).match(titlePattern)[1]} : findArticleChat();
    if (!chat) throw Error("No single chat with message controls was found. Open the DM in English with its message box visible, then try again.");
    const {root, name} = chat;
    if (!selection || selection.root !== root || selection.id !== id || selection.name !== name ||
      selection.composer !== chat.composer || selection.heading !== chat.heading) {
      selection = {...chat, id, token: crypto.randomUUID()};
      state = {phase: "ready", target: {id, name, token: selection.token}};
    }
    return state;
  }

  function check(job) {
    if (job.cancelled) throw Error(job.cancelled);
    const {root, id, name, pane, composer, heading} = job.chat;
    const sameChat = composer
      ? pane.contains(root) && pane.contains(composer) && (!heading || (heading.isConnected && clean(heading.textContent) === name))
      : label(root).match(titlePattern)?.[1] === name;
    if (route() !== id || !root.isConnected || !sameChat) {
      throw Error("The selected conversation changed. Reopen Unthread to select a chat.");
    }
  }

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

  function scrollBox(root) {
    const first = root.querySelector(rowSelector + ',[role="gridcell"]');
    for (let el = first?.parentElement; el && el !== root && root.contains(el); el = el.parentElement) {
      if (scrollable(el)) return el;
    }
    if (!first && !scrollable(root)) {
      const inner = all(root, "div,ul").filter(el => el.clientHeight >= 150 && scrollable(el) &&
        el.querySelector('[dir="auto"],img,video'));
      if (inner.length === 1) return inner[0];
    }
    for (let el = root; el && el !== document.body; el = el.parentElement) {
      if (scrollable(el)) return el;
    }
    return root;
  }

  function messageRows(root, box, articles) {
    const rows = articles ? articleRows(root) : namedRows(root, box);
    const rect = box.getBoundingClientRect();
    const top = Math.max(rect.top, 0), bottom = Math.min(rect.bottom, innerHeight);
    return rows.map(el => ({el, r: el.getBoundingClientRect()}))
      .filter(({r}) => r.height && r.width && r.bottom > top + 1 && r.top < bottom - 1)
      .sort((a, b) => b.r.bottom - a.r.bottom).map(item => item.el);
  }

  function namedRows(root, box) {
    let rows = all(root, rowSelector).filter(el => !el.querySelector(rowSelector));
    if (!rows.length) rows = all(root, '[role="gridcell"]');
    if (rows.length) return rows;
    const scope = root.contains(box) ? box : root;
    let parent = scope.querySelector('[role="rowgroup"],[role="list"]') || scope;
    const content = '[dir="auto"],img,video,[role="button"]';
    while (true) {
      const children = [...parent.children].filter(el => el.matches("div,li") && el.querySelector(content));
      if (children.length !== 1) return children.length ? children : rows;
      rows = children;
      parent = children[0];
      if (parent.querySelector(':scope > [dir="auto"], :scope > [role="button"]')) return rows;
    }
  }

  function hover(row, enter) {
    const bubble = row.querySelector('[dir="auto"]') || row.querySelector('video, img, [role="none"], [role="gridcell"]') || row;
    for (const kind of enter ? ["pointerover","mouseover","mouseenter","mousemove"] : ["pointerout","mouseout","mouseleave"]) {
      const EventType = kind.startsWith("pointer") ? PointerEvent : MouseEvent;
      const r = bubble.getBoundingClientRect();
      bubble.dispatchEvent(new EventType(kind, {bubbles:true, view:window,
        clientX:r.left + r.width / 2, clientY:r.top + r.height / 2, relatedTarget:document.body}));
    }
  }

  function side(row, box, articles) {
    const bubble = articles ? row.querySelector(articleSelector)
      : row.querySelector('[dir="auto"],video,img') || row;
    if (!bubble) return 0;
    const r = bubble.getBoundingClientRect(), pane = box.getBoundingClientRect();
    if (!r.width || !r.height || !pane.width) return 0;
    const bias = (r.left - pane.left) - (pane.right - r.right);
    return Math.abs(bias) > Math.max(12, pane.width * 0.04) ? Math.sign(bias) : 0;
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

  function clickAction(job, row, button) {
    check(job);
    if (!job.chat.root.contains(row) || !job.matchesActive(row) ||
      side(row, job.box, !!job.chat.composer) !== 1 || !activeLayer(button) || !isUnsend(button) ||
      button.matches(':disabled,[aria-disabled="true"]')) throw Error("The message or its Unsend control changed.");
    button.click();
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
      const open = overlays();
      if (activeLayer(menu) && activeLayer(item) && open.every(el => el === menu || menu.contains(el)) &&
          !menu.matches('[aria-modal="true"],[role="alertdialog"]') &&
          !actions(menu).some(el => /^cancel$/i.test(actionText(el)))) {
        menu.dispatchEvent(new KeyboardEvent("keydown", {key:"Escape",code:"Escape",bubbles:true,cancelable:true}));
      }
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
      const before = job.chat.composer ? null : new Set(all(document, actionSelector).filter(visible));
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

  function cancel(job, reason) {
    job.cancelled = reason;
    job.status.message = "Stopping…";
    job.wake?.();
  }

  async function walk(job) {
    const {root} = job.chat, s = job.status;
    const articles = !!job.chat.composer;
    const box = job.box = articles ? root : scrollBox(root);
    const reversed = getComputedStyle(box).flexDirection === "column-reverse";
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
    if (overlays().length) throw Error("Close menus or dialogs in Instagram and try again.");

    let batch = rows().map(capture);
    if (!batch.length) throw Error("No messages are visible. Scroll to the place you want to start and try again.");
    const start = {...batch[0]};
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

    function reconnect(entry) {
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
              box.scrollTop = reversed ? -startDistance : box.scrollHeight - box.clientHeight - startDistance;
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
            if (!returning) reconnect(entry);
          }
        }
      } finally {
        if (s.recovering) job.update();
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
})();
