// Light or dark: what the visitor has chosen, else what the system says. The choice is made with the radio buttons in #theme.
// This script stands in the head and blocks on purpose: it has to be done before the first paint.
// The result is <html data-theme="light|dark">, which site.css and planet.js read. The event `theme` tells about a change.
// Without JavaScript the attribute is missing, the buttons stay hidden, and CSS alone follows the system.
(() => {
'use strict';
const root = document.documentElement, bright = matchMedia('(prefers-color-scheme: light)'), calm = matchMedia('(prefers-reduced-motion: reduce)');
const BAR = {light: '#dbe7f0', dark: '#030710'}; // colour of the browser around the page, --space in site.css
let choice;
const mark = () => { const button = document.querySelector(`#theme [value=${choice}]`); if (button) button.checked = true; return !!button; };
const load = () => { let saved; try { saved = localStorage.getItem('theme'); } catch {} choice = /^(light|dark)$/.test(saved) ? saved : 'system'; mark(); }; // storage can be forbidden
const wanted = () => choice !== 'system' ? choice : bright.matches ? 'light' : 'dark';
function apply() {
  const theme = root.dataset.theme = wanted(); for (const meta of document.querySelectorAll('meta[name=theme-color]')) meta.content = BAR[theme];
  document.dispatchEvent(new Event('theme'));
}
// the browser fades from a picture of the old page to the new one, so nothing else has to know how to fade
const change = () => {
  if (wanted() === root.dataset.theme) return;
  if (document.startViewTransition && !calm.matches && !document.hidden) document.startViewTransition(apply).ready.catch(() => {}); else apply(); // a quick second choice cuts the first fade short
};

load(); apply();
if (!mark()) new MutationObserver((_, watch) => { if (mark()) watch.disconnect(); }).observe(root, {childList: true, subtree: true}); // the buttons come later in the page
document.addEventListener('change', ({target}) => {
  if (target.name !== 'theme') return;
  choice = target.value; try { if (choice === 'system') localStorage.removeItem('theme'); else localStorage.setItem('theme', choice); } catch {}
  change();
});
bright.addEventListener('change', change); // means nothing unless the choice is System
addEventListener('storage', () => { load(); change(); }); // chosen in another tab
addEventListener('pageshow', e => { if (e.persisted) { load(); apply(); } }); // back to a page that was asleep meanwhile
})();
