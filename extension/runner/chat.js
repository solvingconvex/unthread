(() => {
  "use strict";
  const {all, clean, label, visible, scrollable} = globalThis.unthreadModules.dom;
  const {articleRows} = globalThis.unthreadModules.rows;

  const route = () => /^https:\/\/(www\.)?instagram\.com$/.test(location.origin) &&
    location.pathname.match(/^\/direct\/t\/(\d+)\/?$/)?.[1];
  const titlePattern = /^(?:messages in (?:the )?conversation with|messages with|conversation with|thread with)\s+(.+)$/i;
  const composerSelector = '[role="textbox"][contenteditable="true"]';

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

  function readChat() {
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
    return {...chat, id};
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

  globalThis.unthreadModules.chat = {route, readChat, check};
})();
