(() => {
  "use strict";

  const all = (node, selector) => [...node.querySelectorAll(selector)];
  const clean = text => (text || "").replace(/\s+/g, " ").trim();
  const label = node => clean(node.getAttribute("aria-label"));
  const visible = node => node.isConnected && node.getClientRects().length > 0 && getComputedStyle(node).visibility !== "hidden";
  const scrollable = el => el.clientHeight > 60 && /(auto|scroll|overlay)/.test(getComputedStyle(el).overflowY);

  globalThis.unthreadModules = {dom: {all, clean, label, visible, scrollable}};
})();
