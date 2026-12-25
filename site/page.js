// Connects the page with the planet: what a label says, where a city leads, the project lists, and links to a view.
// Everything here also has a meaning without the planet, or does nothing. The planet itself is in planet.js.
(() => {
'use strict';
const data = window.CITIES || {}, $ = id => document.getElementById(id), planet = window.PLANET;
const cities = (data.places || []).map(([name, note = '', , uses = [], url, label = name]) => ({name, note, uses, usedBy: [], label,
  url: url || (data.url || '').replace('{name}', encodeURIComponent(name))}));
cities.forEach(c => { c.uses = c.uses.map(i => cities[i]).filter(Boolean); c.uses.forEach(d => d.usedBy.push(c)); });
const known = new Map(cities.map(c => [c.name, c]));

/* ---------- words ---------- */
// "used by 24", and the best known of them
const ties = c => [['in', 'used by', c.usedBy], ['out', 'uses', c.uses]].filter(([, , list]) => list.length);
const famous = list => [...list].sort((a, b) => b.usedBy.length - a.usedBy.length).map(c => c.label);
const some = list => { // as many of them as fit in a line of the label, at most three
  const all = famous(list); let n = 1; while (n < 3 && n < all.length && all.slice(0, n + 1).join(', ').length < 32) n++;
  return all.slice(0, n).join(', ') + (n < all.length ? ' …' : '');
};

// the featured projects get their connections as text, in the colours of the arcs
for (const a of document.querySelectorAll('.rows [data-city]')) {
  const c = known.get(a.dataset.city); if (!c || !ties(c).length) continue;
  const line = document.createElement('small'); line.className = 'ties';
  for (const [kind, words, list] of ties(c)) { const s = document.createElement('span'); s.className = kind; s.textContent = `${words} ${list.length}`; line.append(s, ' '); }
  a.append(line);
}
// the full list says how many, a screen reader also hears which ones
document.querySelector('.all')?.addEventListener('toggle', e => {
  for (const a of e.target.querySelectorAll('[data-city]')) { const c = known.get(a.dataset.city); if (c && ties(c).length) a.setAttribute('aria-description', ties(c).map(([, words, list]) => `${words} ${famous(list).join(', ')}`).join('; ')); }
}, {once: true});

if (!planet) return;

/* ---------- another world ---------- */
// "Back to the planet" is true for most worlds
const back = document.querySelector('#impressum .back'), said = back?.textContent;
document.addEventListener('planet:new', ({detail: {home = 'planet'}}) => { if (back) back.textContent = said.replace('planet', home); });

/* ---------- explore ---------- */
// On a phone the planet can have the whole screen. That is an entry of its own in the history, so the way back is the usual one.
const root = document.documentElement, explore = $('explore'), done = $('done'); let top = 0, leaving = false, gone = false;
function show(on, from = scrollY) { // from: where the page was, a reload knows it only from the history
  leaving = false; if (gone) on = false; if (on === root.classList.contains('explore')) return;
  if (on) { top = from; root.classList.remove('touched'); }
  root.classList.toggle('explore', on); done.hidden = !on; planet.explore(on);
  if (on) done.focus({preventScroll: true}); else {
    scrollTo({top, behavior: 'instant'}); explore.focus({preventScroll: true});
    if (document.activeElement !== explore) { const h = document.querySelector('main h1'); h.tabIndex = -1; h.focus({preventScroll: true}); } // no such button on a wide screen
  }
}
const leave = () => { if (leaving) return; if (history.state?.explore) { leaving = true; history.back(); } else show(false); }; // going back takes a moment, and twice would be too far
explore.addEventListener('click', () => { history.pushState({explore: true, top: scrollY, own: history.state?.own}, '', location.href); show(true); });
done.addEventListener('click', leave);
addEventListener('keydown', e => { if (e.key === 'Escape' && root.classList.contains('explore')) leave(); });
addEventListener('popstate', () => {
  const on = !!history.state?.explore; if (!on && root.classList.contains('explore')) address(chosen); // the planet still shows the place chosen meanwhile
  if (on) history.replaceState({...history.state, top: scrollY}, ''); // for a reload
  show(on);
});
document.addEventListener('planet:gone', () => { gone = true; show(false); });
$('planet').addEventListener('pointerdown', () => root.classList.add('touched')); // the hint has done its job

/* ---------- label ---------- */
const caption = $('caption'), link = $('city'), share = $('share');
document.addEventListener('planet:show', ({detail: {name}}) => {
  const c = known.get(name); if (!c || caption.dataset.name === name) return;
  caption.dataset.name = name; link.href = c.url; share.textContent = 'Copy link';
  link.querySelector('b').textContent = c.label; link.querySelector('.note').textContent = c.note;
  for (const kind of ['in', 'out']) {
    const [, words, list] = ties(c).find(t => t[0] === kind) || [], line = link.querySelector('.' + kind);
    line.hidden = !list; if (list) { const b = document.createElement('b'); b.textContent = `${words} ${list.length}`; const names = document.createElement('i'); names.textContent = ' ' + some(list); line.replaceChildren(b, names); }
  }
});
document.addEventListener('planet:visit', ({detail: {name, event}}) => {
  const c = known.get(name); if (!c) return;
  if (event?.metaKey || event?.ctrlKey || event?.shiftKey) open(c.url, '_blank', 'noopener'); else location.href = c.url;
});

/* ---------- lists ---------- */
// A mouse turns the planet to the city. The keyboard only does so when the city is out of sight: no journey with every Tab.
let wait = 0;
const point = (a, how) => { clearTimeout(wait); wait = setTimeout(() => planet.ask(a?.dataset.city ?? null, how), a ? 90 : 260); }; // passing over a list is not pointing
const entry = e => e.target.closest?.('main [data-city]');
document.addEventListener('pointerover', e => { if (e.pointerType === 'mouse' && entry(e)) point(entry(e), 'always'); });
document.addEventListener('pointerout', e => { if (e.pointerType === 'mouse' && entry(e) && !entry(e).contains(e.relatedTarget)) point(null); });
document.addEventListener('focusin', e => { if (entry(e)?.matches(':focus-visible')) point(entry(e), 'hidden'); });
document.addEventListener('focusout', e => { if (entry(e)) point(null); });

/* ---------- a link to this view ---------- */
function address(name) { // only after a deliberate choice, never while somebody is just looking around
  const u = new URL(location.href); if (name) { u.searchParams.set('seed', planet.seed); u.searchParams.set('city', name); } else { u.searchParams.delete('city'); if (!u.searchParams.has('type')) u.searchParams.set('seed', planet.seed); }
  try { history.replaceState(history.state, '', u); } catch {} // not allowed from disk
  return u.href;
}
let chosen = null;
document.addEventListener('planet:keep', ({detail: {name}}) => { chosen = name; address(name); });
share.addEventListener('click', async () => {
  const name = caption.dataset.name, url = address(name); planet.keep(name);
  try { await navigator.clipboard.writeText(url); share.textContent = 'Copied'; } catch { share.textContent = 'See address bar'; }
  setTimeout(() => { share.textContent = 'Copy link'; }, 1800);
});
const wanted = new URLSearchParams(location.search).get('city'); if (known.has(wanted)) { chosen = wanted; planet.keep(wanted, 'always'); }
if (history.state?.explore) show(true, history.state.top); // reloaded
})();
