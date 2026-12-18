(() => {
  "use strict";
  const {all, scrollable} = globalThis.unthreadModules.dom;

  const rowSelector = '[role="row"], [role="listitem"], [data-message-id]';
  const articleSelector = '[role="article"],article';
  const toolsSelector = '[role="group"][aria-label="Message actions" i]';

  class PositionLost extends Error {}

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

  function side(row, box, articles) {
    const bubble = articles ? row.querySelector(articleSelector)
      : row.querySelector('[dir="auto"],video,img') || row;
    if (!bubble) return 0;
    const r = bubble.getBoundingClientRect(), pane = box.getBoundingClientRect();
    if (!r.width || !r.height || !pane.width) return 0;
    const bias = (r.left - pane.left) - (pane.right - r.right);
    return Math.abs(bias) > Math.max(12, pane.width * 0.04) ? Math.sign(bias) : 0;
  }

  globalThis.unthreadModules.rows = {rowSelector, articleSelector, toolsSelector, articleRows, scrollBox, messageRows, side, PositionLost};
})();
