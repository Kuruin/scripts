'use strict';

/* =====================================================================
   Dockside: a bigger watchlist for TradingView
   ===================================================================== */

/* ---------- constants ---------- */
const MAX_ITEMS = 1000;
const SYM_H = 40;             // symbol row: ticker | price over change
const SEC_H = 30;             // section header row
const TV = window.TV;

const TAGS = [
  { id: 'red', name: 'Red', color: '#f23645' },
  { id: 'blue', name: 'Blue', color: '#2962ff' },
  { id: 'green', name: 'Green', color: '#22ab94' },
  { id: 'orange', name: 'Orange', color: '#ff9800' },
  { id: 'purple', name: 'Purple', color: '#9c27b0' },
];
const TAG = Object.fromEntries(TAGS.map((t) => [t.id, t]));
const LIST_COLORS = ['#8a8a8a', '#f23645', '#ff9800', '#f5c400', '#22ab94', '#2962ff', '#9c27b0'];
const SEARCH_TYPES = [
  ['', 'All'], ['stocks', 'Stocks'], ['funds', 'Funds'], ['futures', 'Futures'],
  ['forex', 'Forex'], ['crypto', 'Crypto'], ['index', 'Indices'], ['bond', 'Bonds'],
];
const TYPE_LABEL = {
  stock: 'stock', fund: 'fund', dr: 'DR', futures: 'futures', forex: 'forex', spot: 'crypto',
  crypto: 'crypto', index: 'index', bond: 'bond', economic: 'economy', swap: 'swap', cfd: 'CFD',
};

// Icons come from the sprite in sidepanel.html so every icon shares one style.
const ico = (id, cls = '', style = '') => `<svg class="ic ${cls}"${style ? ` style="${style}"` : ''}><use href="#i-${id}"/></svg>`;
// A tag bookmark: filled in the tag's color, or an outline when untagged.
const bookmarkSvg = (color) => color ? ico('bookmark', '', `color:${color};fill:${color}`) : ico('bookmark');
const ICON = { del: ico('x'), chev: ico('chev', 'chev'), check: ico('check'), plus: ico('plus'), ban: ico('ban') };

// Stable hue per ticker for letter avatars when there is no logo.
const hueOf = (s) => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Escape everything, then turn TradingView's <em> match markers into <b>.
const hlHtml = (s) => esc(s).replace(/&lt;(\/?)em&gt;/g, '<$1b>');

/* ---------- storage (chrome.storage.local with localStorage fallback) ---------- */
const hasChromeStorage = typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local;
const store = {
  async load() {
    if (hasChromeStorage) return (await chrome.storage.local.get('wl')).wl || null;
    try { return JSON.parse(localStorage.getItem('wl') || 'null'); } catch { return null; }
  },
  async save(d) {
    if (hasChromeStorage) return chrome.storage.local.set({ wl: d });
    localStorage.setItem('wl', JSON.stringify(d));
  },
};

/* ---------- state ----------
 data = {
   v: 3, theme, wheel,
   active: 'list:<id>' | 'tag:<color>',
   lists: [{ id, name, color, items: [ {s, t} | {sec, c, t} ] }],
   meta:  { 'NASDAQ:AAPL': { f: 'red', ft: taggedAt, n: 'note' } }   // tags + notes are per symbol
 }
*/
let data = null;
let src = null;               // what the panel is showing: a list or a tag
let view = [];                // indices into src.items, in display order
let secCount = new Map();
let activeIdx = -1;           // keyboard selection (index into view)
let editingSym = null;        // symbol whose note is being edited
let noteDraft = null;         // what has been typed in it so far (survives re-renders)
let currentSym = null;        // symbol on the TradingView chart
let currentItemIdx = -1;
let saveTimer = null;
let lastSaved = '';
let lastNavAt = 0;
let tops = [0];               // y offset of each row in view (variable heights)
let filterOpen = false;

const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

function defaultData() {
  const id = uid();
  return { v: 3, theme: 'system', wheel: false, active: 'list:' + id, lists: [{ id, name: 'Default', color: LIST_COLORS[0], items: [] }], meta: {}, logos: {} };
}

// Accepts any earlier version and upgrades it in place.
function migrate(d) {
  // Nothing saved yet: start from the defaults, then fill in the settings below like any
  // other save. No lists left: give back a Default list but keep tags, notes and settings.
  if (!d || typeof d !== 'object') d = defaultData();
  if (!Array.isArray(d.lists) || !d.lists.length) { const fresh = defaultData(); d.lists = fresh.lists; d.active = fresh.active; }
  d.meta = d.meta || {};
  for (const l of d.lists) {
    l.id = l.id || uid();
    l.name = l.name || 'Untitled';
    l.items = (l.items || []).map((it) => {
      if (it.sec) return { sec: it.sec, c: !!it.c, t: it.t || 0 };
      if (it.f || it.n) {
        const m = d.meta[it.s] || (d.meta[it.s] = {});
        if (it.f && !m.f) { m.f = TAG[it.f] ? it.f : 'orange'; m.ft = it.t || Date.now(); }
        if (it.n && !m.n) m.n = it.n;
      }
      return { s: it.s, t: it.t || 0 };
    });
  }
  for (const s of Object.keys(d.meta)) {
    const m = d.meta[s];
    if (m.f && !TAG[m.f]) m.f = 'orange';
  }
  if (!d.active && d.activeListId) d.active = 'list:' + d.activeListId;
  delete d.activeListId;
  const ok =
    (d.active || '').startsWith('tag:') ? !!TAG[d.active.slice(4)]
    : d.lists.some((l) => 'list:' + l.id === d.active);
  if (!ok) d.active = 'list:' + d.lists[0].id;
  d.theme = d.theme || 'system';
  d.wheel = !!d.wheel;
  // Seconds between price updates (0 = manual). Older versions defaulted to 5s or allowed 2s; move them to 15s once.
  if (d.refreshV !== 2) { if (d.refresh === 2 || d.refresh === 5 || d.refresh == null) d.refresh = 15; d.refreshV = 2; }
  d.refresh = [0, 5, 15, 60].includes(d.refresh) ? d.refresh : 15;
  d.session = d.session !== false;                                  // fetch prices with the user's TradingView login
  d.logos = d.logos && typeof d.logos === 'object' ? d.logos : {};
  d.v = 3;
  return d;
}

function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    lastSaved = JSON.stringify(data);
    store.save(data);
  }, 120);
}

const EMPTY_META = Object.freeze({});
const meta = (s) => data.meta[s] || EMPTY_META;
function setMeta(s, patch) {
  const m = { ...(data.meta[s] || {}), ...patch };
  if (!m.f) { delete m.f; delete m.ft; }
  if (!m.n) delete m.n;
  if (Object.keys(m).length) data.meta[s] = m; else delete data.meta[s];
  scheduleSave();
}
function tagItems(tag) {
  const out = [];
  for (const s in data.meta) if (data.meta[s].f === tag) out.push({ s, t: data.meta[s].ft || 0 });
  return out.sort((a, b) => a.t - b.t);
}
function tagCount(tag) {
  let n = 0;
  for (const s in data.meta) if (data.meta[s].f === tag) n++;
  return n;
}
const keyExists = (key) => key.startsWith('tag:') || data.lists.some((l) => 'list:' + l.id === key);
const symbolCount = (items) => items.reduce((n, it) => n + (it.s ? 1 : 0), 0);

// A list or tag list by its key ("list:<id>" / "tag:<colour>"); the one on screen by default.
function computeSource(key = data.active) {
  if (key.startsWith('tag:')) {
    const tag = key.slice(4);
    return { kind: 'tag', tag, items: tagItems(tag), name: TAG[tag].name + ' list', color: TAG[tag].color };
  }
  const list = data.lists.find((l) => 'list:' + l.id === key) || data.lists[0];
  return { kind: 'list', list, items: list.items, name: list.name, color: list.color || LIST_COLORS[0] };
}

/* ---------- DOM ---------- */
const $ = (id) => document.getElementById(id);
const el = {
  themeSeg: $('themeSeg'), sectionBtn: $('sectionBtn'), menuBtn: $('menuBtn'), menu: $('menu'), wheelToggle: $('wheelToggle'), closeBtn: $('closeBtn'),
  listColor: $('listColor'), listName: $('listName'), listNameText: $('listNameText'), listMenu: $('listMenu'),
  addBtn: $('addBtn'), filterBtn: $('filterBtn'),
  searchRow: $('searchRow'), searchInput: $('searchInput'), filterCount: $('filterCount'),
  viewport: $('viewport'), spacer: $('spacer'), rows: $('rows'), empty: $('empty'),
  footDot: $('footDot'), footText: $('footText'), count: $('count'), footBtn: $('footBtn'),
  ss: $('ss'), ssTarget: $('ssTarget'), ssTargetName: $('ssTargetName'), ssMenu: $('ssMenu'), ssClose: $('ssClose'), ssInput: $('ssInput'), ssClear: $('ssClear'),
  ssTabs: $('ssTabs'), ssTabsWrap: $('ssTabsWrap'), ssTabsPrev: $('ssTabsPrev'), ssTabsNext: $('ssTabsNext'),
  ssBar: $('ssBar'), ssResults: $('ssResults'),
  flagPop: $('flagPop'),
  dlg: $('dlg'), dlgForm: $('dlgForm'), dlgTitle: $('dlgTitle'), dlgMsg: $('dlgMsg'), dlgInput: $('dlgInput'),
  dlgOk: $('dlgOk'), dlgCancel: $('dlgCancel'),
  toast: $('toaster'), fileInput: $('fileInput'),
  refreshSeg: $('refreshSeg'), sessionToggle: $('sessionToggle'), syncBtn: $('syncBtn'),
  priceWrap: $('priceWrap'), priceState: $('priceState'), priceAgo: $('priceAgo'),
};
const EMPTY_HINT = `Search by ticker or company and add it in one keystroke.<br><button class="cta" data-act="openSearch">${ico('plus')}Add symbol</button>`;
const TAG_HINT = (name) => `Tag a symbol with the ${ico('bookmark')} on its row and it shows up in the ${esc(name)}.`;

/* ---------- symbol parsing ---------- */
function normalizeSymbol(raw) {
  let s = String(raw).trim().toUpperCase();
  if (!s) return null;
  s = s.replace(/^["']+|["']+$/g, '').replace(/\s+/g, '');
  if (!/^[A-Z0-9][A-Z0-9:._\-!&/]*$/.test(s) || s.length > 40) return null;
  return s;
}

// Understands TradingView's export ("###Section,EXCH:SYM,..."), plain ticker lists, and
// lists of company names (a Screener export: "Abbott India", "Ahluwalia Contr.").
// Returns { s } for tickers, { name } for company names (looked up before adding) and
// { sec } for sections.
//  - A cell with spaces is one company name, unless it is a run of upper-case tickers
//    on a single line ("AAPL MSFT TSLA"), or contains EXCH:SYM tickers.
//  - A single word is tried as a ticker first ("abb", "INFOSYS", "Infosys"); if no listing
//    has that exact ticker, it is matched by company name instead (see pickBare).
const TICKER_RE = /^[A-Z0-9][A-Z0-9:._\-!&/]*$/;
function parseEntries(text) {
  const out = [];
  const seen = new Set();
  const lines = String(text).split(/\r?\n|(?=###)/).filter((l) => l.trim());
  const onePerLine = lines.length > 1;
  const addTicker = (tok) => {
    const s = normalizeSymbol(tok);
    if (s && !seen.has(s)) { seen.add(s); out.push({ s }); }
  };
  const addName = (name) => {
    const key = name.toLowerCase();
    if (name.length > 80 || seen.has(key)) return;
    seen.add(key);
    out.push({ name });
  };
  lines.forEach((line) => {
    line.split(/[,;\t]+/).forEach((part) => {
      part = part.trim().replace(/^["']+|["']+$/g, '').trim();
      if (!part) return;
      if (part.startsWith('###')) {
        const name = part.slice(3).trim().slice(0, 60);   // same cap as typed names
        if (name) out.push({ sec: name });
        return;
      }
      if (/^\d*\.\d+$/.test(part)) return;               // a price or ratio column, not a symbol
      const toks = part.split(/\s+/);
      if (toks.length === 1) {
        if (normalizeSymbol(part)) addTicker(part);
        else if (/[a-z]/i.test(part)) addName(part);        // "Dr.Reddy's" is not a ticker shape
        return;
      }
      const tickers = toks.every((t) => TICKER_RE.test(t)) && (!onePerLine || toks.some((t) => t.includes(':')));
      if (tickers) toks.forEach(addTicker);
      else if (/[a-z]/i.test(part)) addName(part.replace(/\s+/g, ' '));
    });
  });
  return out;
}

/* ---------- company names → symbols ----------
 A name is looked up with TradingView's symbol search, preferring the exchange the
 user's lists already use. A result only counts when its company name agrees with
 what was typed: the first word must match, and at least two words when there are
 two or more. Abbreviations still match by prefix ("Contr." → Contracts). */
const NAME_STOP = new Set(['ltd', 'limited', 'the', 'inc', 'corp', 'plc', 'co']);
// Words that don't tell companies apart, so "Reliance" can still be Reliance Industries.
const NAME_GENERIC = new Set(['industries', 'india', 'technologies', 'technology', 'group', 'corporation', 'company', 'enterprises', 'holdings', 'international', 'global', 'systems', 'solutions', 'services', 'products']);
const nameWords = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').split(' ').filter((w) => w.length > 1 && !NAME_STOP.has(w));
function pickByName(name, results) {
  const want = nameWords(name);
  if (!want.length) return null;
  // Every word has to match ("ICICI Pru Life" is not ICICI Prudential Asset Management);
  // long names may miss one. No match is better than a wrong one: it gets reported.
  const need = want.length >= 4 ? want.length - 1 : want.length;
  const single = want.length === 1;
  const companies = results.filter((r) => /^(stock|fund|dr|index|)$/.test(r.type || ''));   // not crypto, futures or data series
  // A one-word name that starts several companies' names ("Tata") is ambiguous: only its
  // exact ticker counts then.
  const ambiguous = single && new Set(companies.filter((r) => r.type !== 'dr' && nameWords(r.desc)[0] === want[0]).map((r) => nameWords(r.desc).join(' '))).size > 1;
  let best = null, bestScore = 0;
  for (const r of companies) {
    const have = nameWords(r.desc);
    const tick = String(r.ticker || '').toLowerCase();
    // The name has to start the same way as the company's: "Bank" is not "Nifty Bank Index".
    // A one-word name must be the company's whole name, give or take a generic word
    // ("Infosys" is Infosys Limited, "Reliance" is Reliance Industries), or its ticker:
    // "Tata" is not Tata Steel, and "Bank" is neither Banka BioLoo nor Bank of India.
    // A typed word matches a company word it abbreviates ("Contr." → Contracts), or one
    // that differs only by an ending ("Chemicals" → Chemical); never "Abbott" → "ABB".
    const like = (w, h) => h.startsWith(w) || (h.length >= 3 && w.startsWith(h) && w.length - h.length <= 2);
    const first = want[0];
    const whole = have[0] === first && have.slice(1).every((w) => NAME_GENERIC.has(w));
    const anchored = tick === first || (!!have[0] && (single ? whole && !ambiguous : like(first, have[0])));
    if (!anchored) continue;
    // Exact words count double, so "Abbott India" prefers Abbott India over ABB India.
    let matched = 0, score = 0;
    for (const w of want) {
      if (tick === w || have.includes(w)) { matched++; score += 2; }
      else if (have.some((h) => like(w, h))) { matched++; score += 1; }
    }
    if (matched >= need && score > bestScore) { best = r; bestScore = score; }
  }
  return best;
}
// Screener-style short forms that aren't simple prefixes of the word ("Inds." is not the
// start of "Industries"); prefixes such as "Fin." or "Tech" already match as they are.
const NAME_ABBREV = {
  inds: 'industries', engg: 'engineering', corpn: 'corporation', hsg: 'housing', svcs: 'services',
  intl: 'international', mfg: 'manufacturing', bk: 'bank', hldg: 'holdings', hldgs: 'holdings',
  mgmt: 'management', govt: 'government', natl: 'national',
};
const expandName = (name) => name.split(/[\s.]+/).filter(Boolean).map((w) => NAME_ABBREV[w.toLowerCase()] || w).join(' ');
// A bare ticker's listing, in this order: the exact ticker on the usual exchange; a company
// with that name there ("INFOSYS" → NSE:INFY, "NESTLE" → NSE:NESTLEIND rather than
// Pakistan's NESTLE); the exact ticker elsewhere ("AAPL" → NASDAQ:AAPL); a name elsewhere.
function pickBare(sym, res, pref) {
  const exact = res.filter((r) => r.ticker.toUpperCase() === sym || r.ticker.toUpperCase() === tvSpelling(sym));
  const usual = pref ? res.filter((r) => r.id.startsWith(pref + ':')) : [];
  return (pref && exact.find((r) => r.id.startsWith(pref + ':')))
    || (usual.length && pickByName(sym, usual))
    || exact[0]
    || pickByName(sym, res);
}
async function findByName(name, pref) {
  const opts = { session: data.session };
  const q = expandName(name);                             // "Bajaj Hsg.Fin." → "Bajaj Housing Fin"
  let hit = pickByName(q, await TV.search(q, '', pref, opts));
  if (!hit && pref) {                                     // not on the usual exchange: try all of them
    await pause(SEARCH_GAP);
    hit = pickByName(q, await TV.search(q, '', '', opts));
  }
  return hit;
}
// Turns { name } entries into { s } ones. Returns the entries to add, the names with no
// confident match, and the names not looked up because TradingView asked us to wait.
async function resolveNames(entries) {
  const names = entries.filter((e) => e.name);
  if (!names.length) return { entries, unmatched: [], skipped: [] };
  const pref = preferredExchange();
  const found = new Map(), unmatched = [], skipped = [];
  const progress = names.length > 3
    ? toast(`Looking up ${nf(0).format(names.length)} ${names.length === 1 ? 'company' : 'companies'}`, { type: 'info', description: 'Matching names to TradingView symbols', duration: Infinity })
    : null;
  let done = 0;
  for (const e of names) {
    if (limited()) { skipped.push(e.name); continue; }
    try {
      const hit = await findByName(e.name, pref);
      if (hit) found.set(e.name, hit.id); else unmatched.push(e.name);
    } catch (err) {
      if (err instanceof TV.RateLimited) hitLimit();
      skipped.push(e.name);                               // offline or throttled: not a "no match"
    }
    done++;
    if (progress) updateToast(progress, { description: `${nf(0).format(done)} of ${nf(0).format(names.length)} looked up` });
    await pause(SEARCH_GAP);
  }
  if (progress) dismissToast(progress);
  const seen = new Set();
  const out = [];
  for (const e of entries) {
    const s = e.name ? found.get(e.name) : e.s;
    if (e.sec) out.push(e);
    else if (s && !seen.has(s)) { seen.add(s); out.push({ s }); }
  }
  return { entries: out, unmatched, skipped };
}

function splitSymbol(s) {
  const i = s.indexOf(':');
  return i > 0 ? { exch: s.slice(0, i), ticker: s.slice(i + 1) } : { exch: '', ticker: s };
}
const tickerOf = (s) => splitSymbol(s).ticker;

/* ---------- dialogs (in-panel, consistent with the UI) ---------- */
let dlgResolve = null;
function openDialog({ title, message = '', input = null, okText = 'OK', danger = false }) {
  el.dlgTitle.textContent = title;
  el.dlgMsg.textContent = message;
  el.dlgInput.hidden = input === null;
  el.dlgInput.value = input ?? '';
  el.dlgOk.textContent = okText;
  el.dlgOk.className = 'btn' + (danger ? ' danger' : '');
  el.dlg.hidden = false;
  setTimeout(() => {
    if (input === null) el.dlgOk.focus();
    else { el.dlgInput.focus(); el.dlgInput.select(); }
  }, 0);
  return new Promise((res) => (dlgResolve = res));
}
function closeDialog(result) {
  el.dlg.hidden = true;
  const r = dlgResolve;
  dlgResolve = null;
  if (r) r(result);
}
const dlgCancelValue = () => (el.dlgInput.hidden ? false : null);
el.dlgForm.addEventListener('submit', (e) => {
  e.preventDefault();
  closeDialog(el.dlgInput.hidden ? true : el.dlgInput.value.trim() || null);
});
el.dlgCancel.addEventListener('click', () => closeDialog(dlgCancelValue()));
el.dlg.addEventListener('mousedown', (e) => { if (e.target === el.dlg) closeDialog(dlgCancelValue()); });
const askText = (title, value = '', okText = 'Save') => openDialog({ title, input: value, okText });
const askConfirm = (title, message, okText = 'Delete') => openDialog({ title, message, okText, danger: true });

/* ---------- actions ---------- */
function addEntries(entries, { quiet = false, target = data.active } = {}) {
  const to = computeSource(target);
  let dupes = 0, overflow = 0, sections = 0;
  const addedSyms = [], dupeSyms = [];
  const now = Date.now();
  if (to.kind === 'tag') {
    let count = to.items.length;
    for (const e of entries) {
      if (!e.s) continue;
      if (meta(e.s).f === to.tag) { dupes++; dupeSyms.push(e.s); continue; }
      if (count >= MAX_ITEMS) { overflow++; continue; }
      setMeta(e.s, { f: to.tag, ft: now + addedSyms.length });
      addedSyms.push(e.s); count++;
    }
  } else {
    const list = to.list;
    const existing = new Set(list.items.filter((i) => i.s).map((i) => i.s));
    let count = existing.size;
    for (const e of entries) {
      if (e.sec) { list.items.push({ sec: e.sec, c: false, t: now }); sections++; continue; }
      if (existing.has(e.s)) { dupes++; dupeSyms.push(e.s); continue; }
      if (count >= MAX_ITEMS) { overflow++; continue; }
      list.items.push({ s: e.s, t: now + addedSyms.length });
      existing.add(e.s);
      count++; addedSyms.push(e.s);
    }
  }
  const added = addedSyms.length;
  scheduleSave();
  refresh();
  if (!quiet) {
    if (overflow) {
      toast('List is full', { type: 'error', description: `${plural(overflow, 'symbol')} weren't added. A list holds up to ${nf(0).format(MAX_ITEMS)}.` });
    } else if (!added && dupes) {
      toast(dupes === 1 ? `${tickerOf(dupeSyms[0])} is already in ${to.name}` : `All ${dupes} symbols are already in ${to.name}`, { type: 'info' });
    } else if (added) {
      const extra = [];
      if (dupes) extra.push(`${plural(dupes, 'symbol')} already in the list`);
      if (sections) extra.push(plural(sections, 'section'));
      toast(added === 1 ? `Added ${tickerOf(addedSyms[0])}` : `Added ${added} symbols`, { type: 'success', description: extra.join(' · ') });
    }
  }
  return { added, dupes, overflow, syms: addedSyms };
}
const plural = (n, word) => `${nf(0).format(n)} ${word}${n === 1 ? '' : 's'}`;

// Symbols typed, pasted or imported are checked against TradingView after they
// are added. Bare tickers get their exchange; anything TradingView doesn't list
// is taken back out and reported, so the list never holds dead rows.
const validating = new Set();
// TradingView writes dashes in tickers as underscores: NSE:BAJAJ-AUTO is NSE:BAJAJ_AUTO.
const tvSpelling = (s) => s.replace(/-/g, '_');
// Returns the symbols TradingView doesn't list (removed from `target`), whether checking
// stopped early, and the full EXCH:SYM symbols it never got to (bare tickers left over
// are matched later by resolveBareSymbols).
async function validateAdded(syms, target = data.active) {
  if (!syms || !syms.length) return { failed: [], stopped: false, unchecked: [] };
  const done = new Set();
  syms.forEach((s) => validating.add(s));
  const failed = [];
  let renamed = 0, checked = 0, stopped = false;
  const total = syms.length;
  const progress = total > 10
    ? toast(`Checking ${plural(total, 'symbol')}`, { type: 'info', description: 'Matching them with TradingView', duration: Infinity })
    : null;
  const tick = (n) => { checked += n; if (progress) updateToast(progress, { description: `${nf(0).format(Math.min(checked, total))} of ${nf(0).format(total)} checked` }); };
  try {
    const full = syms.filter((s) => s.includes(':'));
    const bare = syms.filter((s) => !s.includes(':'));
    const notFound = [];
    for (let i = 0; i < full.length; i += 200) {
      if (limited()) { stopped = true; break; }
      const chunk = full.slice(i, i + 200);
      const ask = [...new Set(chunk.concat(chunk.map(tvSpelling)))];
      const got = new Set((await TV.quotes(ask, { session: data.session })).map((q) => q.sym));
      let ok = 0;
      for (const s of chunk) {
        if (got.has(s)) { ok++; done.add(s); }
        else if (got.has(tvSpelling(s))) { renameSymbol(s, tvSpelling(s)); renamed++; ok++; done.add(s); }
        else notFound.push(s);
      }
      tick(ok);
      await pause(SEARCH_GAP);
    }
    // The price service doesn't carry every instrument; confirm with symbol search before rejecting.
    for (const s of notFound) {
      if (stopped || limited()) { stopped = true; break; }
      const { exch, ticker } = splitSymbol(s);
      const res = await TV.search(ticker, '', exch, { session: data.session });
      const hit = res.find((r) => r.id === s || r.id === tvSpelling(s)) || pickByName(ticker, res.filter((r) => r.id.startsWith(exch + ':')));
      if (!hit) failed.push(s);
      else if (hit.id !== s) { renameSymbol(s, hit.id, hit.logos[0]); renamed++; }
      done.add(s);
      tick(1);
      await pause(SEARCH_GAP);
    }
    const pref = preferredExchange();
    for (const s of bare) {
      if (stopped || limited()) { stopped = true; break; }
      const res = await TV.search(tvSpelling(s), '', '', { session: data.session });   // TradingView spells BAJAJ-AUTO as BAJAJ_AUTO
      const pick = pickBare(s, res, pref);
      if (pick) { renameSymbol(s, pick.id, pick.logos[0]); renamed++; }
      else failed.push(s);
      tick(1);
      await pause(SEARCH_GAP);
    }
  } catch (e) {
    // Rate limited: pause everything. Unreachable: keep what was added; rows show "No data" if wrong.
    if (e instanceof TV.RateLimited) hitLimit();
    stopped = true;
  } finally {
    syms.forEach((s) => validating.delete(s));
    if (progress) dismissToast(progress);
  }
  if (failed.length) removeSymbols(failed, target);
  if (renamed || failed.length) { scheduleSave(); refresh(); }
  return { failed, stopped, unchecked: syms.filter((s) => s.includes(':') && !done.has(s)) };
}

// Symbols whose check was cut short (paused by TradingView, or offline) are checked
// again once the pause is over. Keyed by symbol; the value is the list it was added to.
const pendingCheck = new Map();
let pendingTimer = 0;
function checkLater(syms, target, attempt = 1) {
  if (attempt > 5) return;   // still unreachable: they stay, and show "No data" if wrong
  syms.forEach((s) => pendingCheck.set(s, target));
  clearTimeout(pendingTimer);
  pendingTimer = setTimeout(async () => {
    const inLists = new Set(data.lists.flatMap((l) => l.items.filter((i) => i.s).map((i) => i.s)));
    const byTarget = new Map();
    for (const [s, key] of pendingCheck) if (inLists.has(s)) byTarget.set(key, [...(byTarget.get(key) || []), s]);
    pendingCheck.clear();
    for (const [key, list] of byTarget) {
      const { failed, unchecked } = await validateAdded(list, key);
      if (failed.length) reportNotAdded(failed);
      if (unchecked.length) checkLater(unchecked, key, attempt + 1);
    }
  }, Math.max(0, backoffUntil - Date.now()) + 15000 * attempt);
}

// Copy symbols as "A, B, C" and confirm on the button itself.
// Symbols copy as "A, B, C"; company names one per line, so they paste back in as names.
async function copyList(list, btn, sep = ', ') {
  const label = btn.innerHTML;
  try {
    await navigator.clipboard.writeText(list.join(sep));
    btn.innerHTML = `${ico('check')}<span>Copied</span>`;
    btn.classList.add('done');
  } catch {
    btn.innerHTML = `<span>Couldn't copy</span>`;
  }
  setTimeout(() => { btn.innerHTML = label; btn.classList.remove('done'); }, 1500);
}

// Add typed / pasted / imported symbols, check them, then show one accurate result.
// The symbols in a list or tag list, by its key ("list:<id>" / "tag:<colour>").
function symbolsIn(key) {
  if (key.startsWith('tag:')) return Object.keys(data.meta).filter((s) => data.meta[s].f === key.slice(4));
  const l = data.lists.find((x) => 'list:' + x.id === key);
  return l ? l.items.filter((i) => i.s).map((i) => i.s) : [];
}

async function addAndValidate(entries, target = data.active) {
  // Company names are matched to symbols first (this can take a while for long lists).
  const names = await resolveNames(entries);
  // A bare ticker next to the full symbol for it ("ABB" and "NSE:ABB", or a name that
  // resolved to it) is the same stock: keep the full one.
  const full = new Set(names.entries.filter((e) => e.s && e.s.includes(':')).map((e) => tvSpelling(tickerOf(e.s))));
  entries = names.entries.filter((e) => !e.s || e.s.includes(':') || !full.has(tvSpelling(e.s)));
  if (!keyExists(target)) return;   // the list was deleted during the lookup
  const listName = computeSource(target).name;
  const before = new Set(symbolsIn(target));
  const res = addEntries(entries, { quiet: true, target });
  const { failed, stopped, unchecked } = await validateAdded(res.syms, target);
  if (unchecked.length) checkLater(unchecked, target);
  // Count what actually ended up new in the list: a bare ticker matched to a symbol that
  // was already there (or to the same company as a name in the same paste) merges into it.
  const okSyms = symbolsIn(target).filter((s) => !before.has(s));
  const ok = okSyms.length;
  const dupes = res.dupes + Math.max(0, res.added - failed.length - ok);
  if (res.overflow) toast('List is full', { type: 'error', description: `${plural(res.overflow, 'symbol')} weren't added. A list holds up to ${nf(0).format(MAX_ITEMS)}.` });
  if (ok > 0) {
    toast(ok === 1 ? `Added ${tickerOf(okSyms[0])}` : `Added ${ok} symbols`, {
      type: 'success',
      description: stopped ? 'Some are still to be checked; that resumes on its own.'
        : dupes ? `${plural(dupes, 'symbol')} already in ${listName}` : `to ${listName}`,
    });
  } else if (dupes && !failed.length && !res.overflow) {
    toast(dupes === 1 ? `Already in ${listName}` : `All ${dupes} symbols are already in ${listName}`, { type: 'info' });
  }
  if (failed.length) reportNotAdded(failed);
  if (names.unmatched.length) {
    const n = names.unmatched.length;
    toast(n === 1 ? `No match for “${names.unmatched[0]}”` : `${n} companies weren't matched`, {
      type: 'error',
      duration: 12000,
      description: n === 1 ? "TradingView has no clear match for that name. Add it by its ticker." : "TradingView has no clear match for these names. Add them by their tickers.",
      action: { label: n === 1 ? 'Copy name' : `Copy ${n} names`, icon: 'copy', onClick: (btn) => copyList(names.unmatched, btn, '\n') },
    });
  }
  if (names.skipped.length) {
    const n = names.skipped.length;
    toast(`${n === 1 ? '1 company' : n + ' companies'} not looked up yet`, {
      type: 'error',
      duration: 12000,
      description: limited() ? `TradingView asked us to slow down. Paste them again in ${fmtWait(backoffUntil - Date.now())}.` : "Couldn't reach TradingView. Paste them again when you're back online.",
      action: { label: `Copy ${n === 1 ? 'name' : n + ' names'}`, icon: 'copy', onClick: (btn) => copyList(names.skipped, btn, '\n') },
    });
  }
}

function reportNotAdded(failed) {
  const names = failed.map((x) => tickerOf(x));
  toast(failed.length === 1 ? `${names[0]} wasn't added` : `${failed.length} symbols weren't added`, {
    type: 'error',
    duration: 12000,
    description: failed.length === 1
      ? "TradingView doesn't list it. Check the ticker and exchange."
      : "TradingView doesn't list these. Check the tickers and exchanges.",
    action: { label: failed.length === 1 ? 'Copy symbol' : `Copy ${failed.length} symbols`, icon: 'copy', onClick: (btn) => copyList(failed, btn) },
  });
}

function removeSymbols(syms, key) {
  const drop = new Set(syms);
  if (key.startsWith('tag:')) syms.forEach((s) => setMeta(s, { f: '' }));
  else {
    const l = data.lists.find((x) => 'list:' + x.id === key);
    if (l) l.items = l.items.filter((i) => !drop.has(i.s));
  }
  syms.forEach((s) => quoteCache.delete(s));
}

// Where an item is now. Tag lists are rebuilt on every refresh, so they are matched by
// symbol; list items are the stored objects themselves.
const indexOfItem = (it) => (src.kind === 'tag' ? src.items.findIndex((x) => x.s === it.s) : src.items.indexOf(it));

// `item` is the item itself, not its index: by the time a removal runs (after the row's
// exit animation) earlier removals may have shifted the indexes.
function removeItem(it) {
  const itemIdx = it ? indexOfItem(it) : -1;
  if (!it || itemIdx < 0) return;   // already gone
  if (src.kind === 'tag') {
    setMeta(it.s, { f: '' });
    refresh();
    toast(`Removed ${tickerOf(it.s)} from ${src.name}`);
    return;
  }
  src.list.items.splice(itemIdx, 1);
  scheduleSave();
  refresh();
  toast(it.sec ? `Removed section "${it.sec}"` : `Removed ${tickerOf(it.s)}`);
}

function setTag(sym, tag) {
  const prev = meta(sym).f || '';
  if (prev === tag) return;
  setMeta(sym, { f: tag, ft: Date.now() });
  if (src.kind === 'tag') refresh(); else renderRows();
  toast(tag ? `${tickerOf(sym)} → ${TAG[tag].name} list` : `Tag removed from ${tickerOf(sym)}`);
}

function toggleSection(itemIdx) {
  const it = src.items[itemIdx];
  it.c = !it.c;
  scheduleSave();
  buildView();
}

// After a dialog, look things up again: another open dock may have saved meanwhile,
// which replaces `data`, so objects held from before the dialog are stale.
async function renameSection(itemIdx) {
  const listId = src.list && src.list.id;
  const old = src.items[itemIdx].sec;
  const name = await askText('Rename section', old);
  if (!name || name === old) return;
  const items = data.lists.find((x) => x.id === listId)?.items || [];
  const it = items[itemIdx]?.sec === old ? items[itemIdx] : items.find((x) => x.sec === old);
  if (!it) return;
  it.sec = name;
  scheduleSave();
  renderRows();
}

/* ---------- chart control ---------- */
let chartTimer;
function showOnChart(sym, delay = 0) {
  lastNavAt = Date.now();
  setCurrent(sym);
  clearTimeout(chartTimer);
  chartTimer = setTimeout(async () => {
    const r = await TV.showSymbol(sym);
    if (r === 'opened') toast('Opened TradingView');
    else if (r === 'failed') toast(`Couldn't switch the chart to ${tickerOf(sym)}`, { type: 'error', description: "TradingView's chart isn't responding. Try again in a moment." });
    updateFooter();
  }, delay);
}

function setCurrent(sym) {
  currentSym = sym;
  computeCurrentIdx();
  renderRows();
  updateFooterText();
}

function computeCurrentIdx() {
  currentItemIdx = -1;
  if (!currentSym) return;
  const t = tickerOf(currentSym);
  let byTicker = -1;
  for (let i = 0; i < src.items.length; i++) {
    const it = src.items[i];
    if (!it.s) continue;
    if (it.s === currentSym) { currentItemIdx = i; return; }
    if (byTicker < 0 && tickerOf(it.s) === t) byTicker = i;
  }
  currentItemIdx = byTicker;
}

// Select the nearest symbol row at/after `target` (in direction `dir`) and chart it.
function selectAt(target, dir) {
  if (!view.length) return;
  let i = Math.max(0, Math.min(view.length - 1, target));
  while (i >= 0 && i < view.length && src.items[view[i]].sec) i += dir;
  if (i < 0 || i >= view.length || i === activeIdx) return;
  activeIdx = i;
  ensureVisible(i);
  showOnChart(src.items[view[i]].s, 90);
}

// Step to the next/previous symbol and switch the chart to it.
function moveSel(delta) {
  let from = activeIdx;
  if (from < 0) {
    const cur = view.indexOf(currentItemIdx);
    from = cur >= 0 ? cur : delta > 0 ? -1 : view.length;
  }
  const target = from + delta;
  if (target < 0 || target >= view.length) return;
  selectAt(target, delta);
}

function ensureVisible(vi) {
  const top = tops[vi], bottom = tops[vi + 1];
  const vp = el.viewport;
  if (top < vp.scrollTop) vp.scrollTop = top;
  else if (bottom > vp.scrollTop + vp.clientHeight) vp.scrollTop = bottom - vp.clientHeight;
}

/* ---------- theme ---------- */
// "system" follows TradingView's own theme when docked inside it.
let tvTheme = null;
function applyTheme() {
  const follow = data.theme === 'system' && !!tvTheme;
  const t = follow ? tvTheme : data.theme;
  document.documentElement.setAttribute('data-theme', t);
  // Following TradingView: use its exact panel colour as the background.
  document.documentElement.classList.toggle('follow-tv', follow && !!document.documentElement.style.getPropertyValue('--tv-panel'));
  try { localStorage.setItem('wl-theme', t); } catch {}
}
function setTheme(theme) {
  data.theme = theme;
  applyTheme();
  el.themeSeg.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.theme === theme));
  scheduleSave();
}
window.addEventListener('message', (e) => {
  if (e.source !== window.parent || !e.data || e.data.wl !== 'tvTheme') return;
  tvTheme = e.data.theme === 'dark' ? 'dark' : 'light';
  if (typeof e.data.bg === 'string' && /^(#|rgb)/.test(e.data.bg)) document.documentElement.style.setProperty('--tv-panel', e.data.bg);
  if (data) applyTheme();
});

/* ---------- rendering ---------- */
function refresh() {
  src = computeSource();
  renderListBar();
  computeCurrentIdx();
  buildView();
  if (!el.listMenu.hidden) renderListMenu();
  if (!el.flagPop.hidden) renderFlagPop();
  if (!el.ss.hidden) renderSsTarget();
}

function renderListBar() {
  const isTag = src.kind === 'tag';
  el.listNameText.textContent = src.name;
  el.listName.title = `${src.name} · switch list`;
  el.listColor.classList.toggle('is-tag', isTag);
  el.listColor.style.background = isTag ? 'transparent' : src.color;
  el.listColor.innerHTML = isTag ? bookmarkSvg(src.color) : '';
  el.listColor.title = isTag ? src.name : 'Change list color';
  const n = symbolCount(src.items);
  el.count.textContent = `${nf(0).format(n)} / ${nf(0).format(MAX_ITEMS)}`;
  el.count.title = `${nf(0).format(n)} of ${nf(0).format(MAX_ITEMS)} symbols`;
  el.sectionBtn.disabled = isTag;
  el.wheelToggle.classList.toggle('on', data.wheel);
  renderRefreshSeg();
}

function buildView() {
  const q = el.searchInput.value.trim().toUpperCase();
  const items = src.items;
  view = [];
  secCount = new Map();
  let collapsed = false, curSec = -1, symbols = 0;
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (it.sec) {
      curSec = i; secCount.set(i, 0); collapsed = !!it.c;
      if (!q) view.push(i);
      continue;
    }
    symbols++;
    if (curSec >= 0) secCount.set(curSec, secCount.get(curSec) + 1);
    if (q) {
      const n = meta(it.s).n;
      const nm = quoteCache.get(it.s)?.name;
      if (it.s.includes(q) || (n && n.toUpperCase().includes(q)) || (nm && nm.toUpperCase().includes(q))) view.push(i);
    } else if (!collapsed) view.push(i);
  }
  el.filterCount.hidden = !q;
  if (q) el.filterCount.textContent = `${view.length}`;
  if (activeIdx >= view.length) activeIdx = view.length - 1;
  tops = [0];
  for (const idx of view) tops.push(tops[tops.length - 1] + (items[idx].sec ? SEC_H : SYM_H));
  el.spacer.style.height = tops[tops.length - 1] + 'px';

  el.searchRow.hidden = !filterOpen;
  el.filterBtn.classList.toggle('on', filterOpen);
  el.filterBtn.disabled = symbols === 0 && !q;
  const title = el.empty.querySelector('.empty-title');
  const hint = el.empty.querySelector('.empty-hint');
  if (symbols === 0) {
    el.empty.hidden = false;
    if (src.kind === 'tag') {
      title.textContent = `${src.name} is empty`;
      hint.innerHTML = TAG_HINT(src.name);
    } else {
      title.textContent = 'This list is empty';
      hint.innerHTML = EMPTY_HINT;
    }
  } else if (view.length === 0) {
    el.empty.hidden = false;
    title.textContent = 'No matches';
    hint.innerHTML = `<button class="link-btn" data-act="searchTV">Search TradingView for “${esc(el.searchInput.value.trim())}”</button>`;
  } else {
    el.empty.hidden = true;
  }
  renderRows();
}

// First row index whose bottom edge is below y.
function rowAt(y) {
  let lo = 0, hi = view.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (tops[mid + 1] <= y) lo = mid + 1; else hi = mid; }
  return lo;
}

function renderRows() {
  const items = src.items;
  const vp = el.viewport;
  const start = Math.max(0, rowAt(vp.scrollTop) - 4);
  const end = Math.min(view.length, rowAt(vp.scrollTop + vp.clientHeight) + 5);
  const frag = document.createDocumentFragment();
  rendered = [];

  for (let vi = start; vi < end; vi++) {
    const idx = view[vi];
    const it = items[idx];
    const row = document.createElement('div');
    row.style.transform = `translateY(${tops[vi]}px)`;
    row.dataset.vi = vi;
    row.dataset.idx = idx;

    if (it.sec) {
      row.className = 'row sec' + (it.c ? ' collapsed' : '') + (vi === activeIdx ? ' active' : '');
      row.title = 'Click to collapse · double-click to rename';
      row.innerHTML = `${ICON.chev}<span class="sec-name">${esc(it.sec)}</span><span class="sec-count">${nf(0).format(secCount.get(idx) || 0)}</span><button class="del" data-act="del" title="Remove section (keeps its symbols)">${ICON.del}</button>`;
      frag.appendChild(row);
      continue;
    }

    const { exch, ticker } = splitSymbol(it.s);
    const m = meta(it.s);
    const q = quoteCache.get(it.s);
    rendered.push(it.s);
    row.className = 'row sym' + (vi === activeIdx ? ' active' : '') + (idx === currentItemIdx ? ' current' : '');
    row.dataset.sym = it.s;
    row.title = q && q.name ? `${it.s} · ${q.name}` : it.s;
    const tagColor = m.f ? TAG[m.f].color : null;
    const sub = editingSym === it.s
      ? `<input class="note-input" data-act="note" maxlength="120" placeholder="Add a note" value="${esc(noteDraft ?? m.n ?? '')}">`
      : m.n
        ? `<span class="name note">${esc(m.n)}</span>`
        : q && q.missing ? `<span class="name">No data from TradingView</span>` : '';
    row.innerHTML =
      `<button class="flag${m.f ? ' set' : ''}" data-act="flag" title="${m.f ? 'In ' + TAG[m.f].name + ' list · tag or add to a list' : 'Tag or add to a list'}">${bookmarkSvg(tagColor)}</button>` +
      avatarHtml(it.s, ticker, q) +
      `<span class="body">` +
        `<span class="left"><span class="sym-line"><span class="sym">${esc(ticker)}</span>${exch ? `<span class="ex-badge" title="${esc(exch)}">${esc(exch)}</span>` : ''}</span>${sub}</span>` +
        `<span class="right">${priceHtml(q)}${chgHtml(q)}</span>` +
      `</span>` +
      `<button class="del" data-act="del" title="${src.kind === 'tag' ? 'Remove from ' + esc(src.name) : 'Remove'}">${ICON.del}</button>`;
    frag.appendChild(row);
  }
  el.rows.replaceChildren(frag);
  markDrag();
  el.rows.querySelectorAll('.row.sym').forEach(fitRow);
  // A newly added symbol's first price; not while TradingView is failing or has asked us to wait.
  if (initialDone && !failStreak && !limited() && rendered.some((s) => s.includes(':') && !quoteCache.has(s))) scheduleQuotes(400);

  if (editingSym) {
    const inp = el.rows.querySelector('.note-input');
    if (!inp) {
      // The row scrolled out of view (or left the list): keep what was typed and stop editing.
      commitNote(noteDraft ?? meta(editingSym).n ?? '');
    } else if (document.activeElement !== inp) {
      inp.focus();
      if (noteDraft === null) inp.select();                                  // just opened: select the old note
      else inp.setSelectionRange(inp.value.length, inp.value.length);        // re-rendered mid-typing: keep going
    }
  }
}

/* ---------- bare tickers ----------
 A ticker saved without its exchange ("SSWL" instead of "NSE:SSWL") gets no
 price from TradingView. Match each one to its listing with symbol search,
 preferring the exchange the rest of the user's symbols (and chart) use. */
let resolving = false;
const resolveFailed = new Set();
function preferredExchange() {
  const n = new Map();
  const add = (sym, w = 1) => { const i = sym.indexOf(':'); if (i > 0) { const ex = sym.slice(0, i); n.set(ex, (n.get(ex) || 0) + w); } };
  for (const l of data.lists) for (const it of l.items) if (it.s) add(it.s);
  if (currentSym) add(currentSym, 3);
  let best = '', max = 0;
  for (const [ex, c] of n) if (c > max) { best = ex; max = c; }
  return best;
}
function renameSymbol(from, to, logo) {
  for (const l of data.lists) {
    if (!l.items.some((i) => i.s === from)) continue;
    const has = l.items.some((i) => i.s === to);
    l.items = l.items.filter((i) => !(has && i.s === from)).map((i) => (i.s === from ? { ...i, s: to } : i));
  }
  if (data.meta[from]) { data.meta[to] = { ...data.meta[from], ...(data.meta[to] || {}) }; delete data.meta[from]; }
  if (logo && !data.logos[to]) data.logos[to] = logo;
  delete data.logos[from];
  quoteCache.delete(from);
  if (currentSym === from) currentSym = to;
  if (flagPopSym === from) flagPopSym = to;
}
async function resolveBareSymbols() {
  if (resolving || limited()) return;
  const bare = [...new Set(data.lists.flatMap((l) => l.items.filter((i) => i.s && !i.s.includes(':') && !resolveFailed.has(i.s) && !validating.has(i.s)).map((i) => i.s)))];
  if (!bare.length) return;
  resolving = true;
  const pref = preferredExchange();
  bare.sort((a, b) => (rendered.includes(b) ? 1 : 0) - (rendered.includes(a) ? 1 : 0));   // on-screen first
  const progress = bare.length > 10
    ? toast(`Matching ${plural(bare.length, 'symbol')} to their exchange`, { type: 'info', description: 'This runs slowly to stay within TradingView limits', duration: Infinity })
    : null;
  let fixed = 0, done = 0, sinceRender = 0;
  for (const sym of bare) {
    if (limited()) break;
    let res;
    try { res = await TV.search(tvSpelling(sym), '', '', { session: data.session }); }
    catch (e) { if (e instanceof TV.RateLimited) hitLimit(); break; }   // try again later
    const pick = pickBare(sym, res, pref);
    if (pick) { renameSymbol(sym, pick.id, pick.logos[0]); fixed++; sinceRender++; }
    else {
      resolveFailed.add(sym);
      const miss = { sym, missing: true, logos: [] };
      quoteCache.set(sym, miss);
      patchRow(miss, null);
    }
    done++;
    if (progress) updateToast(progress, { description: `${nf(0).format(done)} of ${nf(0).format(bare.length)} done` });
    if (sinceRender >= 10) { sinceRender = 0; scheduleSave(); refresh(); }   // show progress on long lists
    await pause(SEARCH_GAP);
  }
  resolving = false;
  if (progress) dismissToast(progress);
  if (fixed) {
    scheduleSave();
    refresh();
    toast(`Matched ${plural(fixed, 'symbol')} to ${pref || 'their exchanges'}`, { type: 'success' });
  }
}

// When a row is too cramped to show the ticker, drop the point change for that row only.
function fitRow(row) {
  const sym = row.querySelector('.sym');
  if (!sym) return;
  // The ticker comes first: drop the point change, then the exchange badge, until it fits.
  // Compare exact widths: scrollWidth rounds, which hides a sub-pixel overflow that still ellipsizes.
  const range = document.createRange();
  range.selectNodeContents(sym);
  const cut = () => range.getBoundingClientRect().width > sym.getBoundingClientRect().width + 0.25;
  row.classList.remove('tight', 'no-badge');
  if (cut() && row.querySelector('.chg .abs')) row.classList.add('tight');
  if (cut() && row.querySelector('.sym-line .ex-badge')) row.classList.add('no-badge');
}

/* ---------- logos ---------- */
const badLogos = new Set();   // logo URLs that failed to load: show the letter instead
function avatarHtml(sym, ticker, q) {
  const urls = ((q && q.logos.length) ? q.logos : (data.logos[sym] ? [data.logos[sym]] : [])).filter((u) => !badLogos.has(u));
  const imgs = urls.map((u) => `<img src="${esc(u)}" alt="" loading="lazy">`).join('');
  return `<span class="av${urls.length > 1 ? ' pair' : ''}" style="--h:${hueOf(ticker)}">${esc(ticker[0] || '?')}${imgs}</span>`;
}

/* ---------- quotes ----------
 Prices for the rows on screen (plus a few either side) are fetched in one
 request and refreshed every few seconds while the dock is visible. Price
 cells are patched in place so a tick never re-renders the list. */
const quoteCache = new Map();
let rendered = [];
let quoteTimer = null;
let lastQuoteAt = 0;
let quoteStatus = { delayMin: 0, failed: false };

const numFmt = new Map();
function nf(dec) {
  if (!numFmt.has(dec)) numFmt.set(dec, new Intl.NumberFormat('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec }));
  return numFmt.get(dec);
}
const round = (v, dec) => Number(v.toFixed(dec));
const sign = (v) => (v > 0 ? '+' : v < 0 ? '\u2212' : '');
const dirOf = (q) => (q && q.ch != null ? Math.sign(round(q.ch, q.dec)) : 0);
const dirClass = (q) => ['down', 'flat', 'up'][dirOf(q) + 1];
// Billions and up (market caps, TOTAL2) in short form, as TradingView does: 1.523T.
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 3 });
const fmtNum = (v, dec) => (Math.abs(v) >= 1e9 ? compact.format(v) : nf(dec).format(v));
const fmtPrice = (q) => (q.price == null ? '\u2014' : fmtNum(q.price, q.dec));
function fmtChange(q) {
  if (q.ch == null || q.chp == null) return '';
  const ch = round(q.ch, q.dec), chp = round(q.chp, 2);
  const sg = sign(ch);   // percent takes the sign of the move even when it rounds to 0.00
  return `<span class="abs">${sg}${fmtNum(Math.abs(ch), q.dec)}</span><span class="pct">${sg}${nf(2).format(Math.abs(chp))}%</span>`;
}
// Placeholder bars until the first price arrives; a dash when there is no data.
function priceHtml(q) {
  if (!q) return '<span class="price"><span class="sk sk-price"></span></span>';
  if (q.missing) return '<span class="price muted" title="TradingView has no price for this symbol">\u2014</span>';
  return `<span class="price">${fmtPrice(q)}</span>`;
}
function chgHtml(q) {
  if (!q) return '<span class="chg"><span class="sk sk-chg"></span></span>';
  if (q.missing) return '<span class="chg"></span>';
  return `<span class="chg ${dirClass(q)}">${fmtChange(q)}</span>`;
}

/* Safeguards so the extension stays a light, polite client of TradingView:
   - one request at a time, only for rows on screen, only while visible;
   - every open dock shares what it fetched, so tabs don't repeat each other;
   - errors slow polling down; a "slow down" answer (429/503/blocked) pauses
     prices and symbol checks in every tab: 30s, then 1m, 2m ... up to 5m. */
const SEARCH_GAP = 400;                  // ms between symbol checks
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
let backoffUntil = 0, backoffMs = 0, failStreak = 0, lastLimitToast = 0;
const limited = () => Date.now() < backoffUntil;
const fmtWait = (ms) => { const s = Math.max(1, Math.ceil(ms / 1000)); return s < 60 ? `${s}s` : `${Math.ceil(s / 60)}m`; };
let quotePromise = null;
let shared = { at: 0, syms: new Set() };
const bc = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('wl-quotes') : null;

function hitLimit(fromPeer = false, peer = null) {
  if (peer) { backoffMs = peer.ms; backoffUntil = Math.max(backoffUntil, peer.until); }
  else {
    backoffMs = Math.min(300000, backoffMs ? backoffMs * 2 : 30000);
    backoffUntil = Date.now() + backoffMs;
  }
  if (!fromPeer) {
    bc?.postMessage({ type: 'limit', until: backoffUntil, ms: backoffMs });
    if (Date.now() - lastLimitToast > 60000) {
      lastLimitToast = Date.now();
      toast('TradingView asked us to slow down', { type: 'error', description: `Prices and symbol checks are paused for ${fmtWait(backoffMs)}. They resume on their own.` });
    }
  }
  updatePriceStatus();
  scheduleQuotes();
}

function scheduleQuotes(delay) {
  if (!data) return;   // still starting up: init schedules the first fetch
  clearTimeout(quoteTimer);
  if (delay == null) {
    if (!data.refresh) { if (limited()) quoteTimer = setTimeout(updatePriceStatus, backoffUntil - Date.now() + 250); return; }
    // After failures, wait longer each time (up to 5 minutes).
    delay = Math.min(300000, data.refresh * 1000 * Math.pow(2, Math.min(failStreak, 5)));
  }
  if (limited()) delay = Math.max(delay, backoffUntil - Date.now() + 250);
  quoteTimer = setTimeout(() => pullQuotes(), delay);
}

// At most one request in flight; callers (timer, sync button) share it.
function pullQuotes(force = false) {
  if (quotePromise) return quotePromise;
  quotePromise = fetchQuotes(force).finally(() => { quotePromise = null; });
  return quotePromise;
}

// Prices are fetched for every symbol once, when the TradingView tab (re)loads.
// After that they refresh only on the user's schedule (5s / 15s / 1m / Off).
let initialDone = false;
let dockHidden = false;
async function loadAllQuotes() {
  const all = new Set();
  for (const l of data.lists) for (const it of l.items) if (it.s && it.s.includes(':')) all.add(it.s);
  for (const s in data.meta) if (data.meta[s].f && s.includes(':')) all.add(s);
  for (const s of quoteCache.keys()) all.delete(s);   // already shared by another open dock
  const order = [...rendered.filter((s) => all.has(s)), ...[...all].filter((s) => !rendered.includes(s))];   // on-screen first
  for (let i = 0; i < order.length; i += 200) {
    if (limited()) break;
    const chunk = order.slice(i, i + 200);
    try {
      const res = await TV.quotes(chunk, { session: data.session });
      failStreak = 0;
      const at = Date.now();
      applyQuotes(res, chunk, at);
      bc?.postMessage({ type: 'quotes', at, want: chunk, quotes: res });   // other docks skip these
    } catch (e) {
      if (e instanceof TV.RateLimited) hitLimit();
      else { failStreak++; quoteStatus = { ...quoteStatus, failed: true }; }
      break;
    }
    updatePriceStatus();
    if (i + 200 < order.length) await pause(SEARCH_GAP);
  }
  initialDone = true;
  updatePriceStatus();
  if (rendered.some((s) => !s.includes(':'))) resolveBareSymbols();
  // A bare ticker matched to its exchange while this ran has no price yet: get it now.
  scheduleQuotes(rendered.some((s) => s.includes(':') && !quoteCache.has(s)) ? 400 : undefined);
}
window.addEventListener('message', (e) => {
  if (e.source !== window.parent || !e.data || e.data.wl !== 'dockVisible') return;
  // Opening or closing the dock never fetches or resets the schedule. The refresh
  // timer keeps its own rhythm; refreshes that fall while the dock is closed are skipped.
  dockHidden = !e.data.open;
  startLoading();
  if (!dockHidden) { if (src) renderRows(); scheduleSync(); }
});

// The one full price load (and bare-ticker matching) per TradingView tab load waits until
// this dock is actually on screen: opening the dock opens it in every TradingView tab, and
// background tabs shouldn't all fetch at once.
let loadStarted = false;
function startLoading() {
  if (loadStarted || !data || document.hidden || dockHidden) return;
  loadStarted = true;
  loadAllQuotes();
  setTimeout(resolveBareSymbols, 300);
}
document.addEventListener('visibilitychange', startLoading);

async function fetchQuotes(force) {
  if (!initialDone && !force) return;   // the load-time fetch is still running; it schedules the next one
  if (((document.hidden || dockHidden) && !force) || !rendered.length) { scheduleQuotes(); return; }
  if (limited()) { updatePriceStatus(); scheduleQuotes(); return; }
  const want = rendered.filter((s) => s.includes(':')).slice(0, 120);
  if (rendered.some((s) => !s.includes(':'))) resolveBareSymbols();
  if (!want.length) { scheduleQuotes(); return; }
  // Another open dock fetched these symbols moments ago: use its prices instead.
  const interval = (data.refresh || 15) * 1000;
  if (!force && Date.now() - shared.at < interval * 0.8 && want.every((s) => shared.syms.has(s))) { scheduleQuotes(); return; }
  try {
    const res = await TV.quotes(want, { session: data.session });
    failStreak = 0;
    backoffMs = 0;
    applyQuotes(res, want, Date.now());
    bc?.postMessage({ type: 'quotes', at: lastQuoteAt, want, quotes: res });
  } catch (e) {
    if (e instanceof TV.RateLimited) hitLimit();
    else { failStreak++; quoteStatus = { ...quoteStatus, failed: true }; }   // offline: keep the last prices
  }
  updatePriceStatus();
  scheduleQuotes();
}

function applyQuotes(res, want, at) {
  const got = new Set(res.map((q) => q.sym));
  lastQuoteAt = Math.max(lastQuoteAt, at);
  quoteStatus = { delayMin: res.reduce((m, q) => Math.max(m, q.delayMin || 0), 0), failed: false };
  for (const sym of want) {
    if (got.has(sym) || quoteCache.get(sym)?.missing) continue;
    const miss = { sym, missing: true, logos: [] };
    quoteCache.set(sym, miss);
    patchRow(miss, null);
  }
  for (const q of res) {
    const prev = quoteCache.get(q.sym);
    quoteCache.set(q.sym, q);
    if (q.logos[0] && data.logos[q.sym] !== q.logos[0]) { data.logos[q.sym] = q.logos[0]; scheduleSave(); }
    patchRow(q, prev);
  }
}

if (bc) {
  bc.onmessage = (e) => {
    if (!data) return;   // still starting up
    const m = e.data || {};
    if (m.type === 'quotes' && Array.isArray(m.quotes)) {
      shared = { at: m.at, syms: new Set(m.want || []) };
      applyQuotes(m.quotes, m.want || [], m.at);
      updatePriceStatus();
    } else if (m.type === 'limit') {
      hitLimit(true, m);
    }
  };
}

// Footer: live or delayed, when prices last updated, and a sync button.
function agoText(ms) {
  const s = Math.round(ms / 1000);
  if (s < 5) return 'just now';
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  return m < 60 ? `${m}m ago` : `${Math.round(m / 60)}h ago`;
}
function updatePriceStatus() {
  if (!el.priceState) return;
  const st = quoteStatus;
  let label, cls, tip;
  if (limited()) {
    label = 'Paused'; cls = 'delayed';
    tip = `TradingView asked us to slow down. Prices resume in ${fmtWait(backoffUntil - Date.now())}.`;
  } else if (st.failed) { label = 'Offline'; cls = 'off'; tip = "Couldn't reach TradingView. Showing the last prices; retrying less often until it's back."; }
  else if (!lastQuoteAt) { label = 'Loading'; cls = ''; tip = 'Fetching prices'; }
  else if (st.delayMin) {
    label = `Delayed ${st.delayMin}m`; cls = 'delayed';
    tip = `TradingView delays prices from some exchanges by ${st.delayMin} minutes unless your TradingView plan includes real-time data for them.` +
      (data.session ? '' : ' Turn on "Use my TradingView login" to get the prices your plan includes.');
  } else { label = 'Live'; cls = 'live'; tip = 'Real-time prices'; }
  el.priceState.textContent = label;
  el.priceState.title = tip;
  el.footDot.className = 'dot ' + cls;
  el.priceAgo.textContent = lastQuoteAt ? '· ' + agoText(Date.now() - lastQuoteAt) : '';
  el.priceAgo.title = lastQuoteAt ? 'Updated ' + new Date(lastQuoteAt).toLocaleTimeString() : '';
  el.syncBtn.disabled = limited();
  el.syncBtn.title = limited() ? `Paused for ${fmtWait(backoffUntil - Date.now())}: TradingView asked us to slow down` : 'Sync prices now';
}
setInterval(() => { if (!document.hidden) updatePriceStatus(); }, 1000);

async function syncNow() {
  if (limited()) return;
  const started = Date.now();
  el.syncBtn.classList.add('spinning');
  if (quotePromise) await quotePromise;                               // a refresh is running: that one is the latest
  else if (Date.now() - lastQuoteAt > 1500) await pullQuotes(true);   // anything newer than 1.5s is already current
  await pause(Math.max(0, 450 - (Date.now() - started)));             // keep the feedback visible for a beat
  el.syncBtn.classList.remove('spinning');
}

// Update one visible row's price cells without rebuilding the list.
function patchRow(q, prev) {
  const row = el.rows.querySelector(`.row[data-sym="${CSS.escape(q.sym)}"]`);
  if (!row) return;
  const price = row.querySelector('.price');
  const chg = row.querySelector('.chg');
  const name = row.querySelector('.name:not(.note)');
  if (q.name) row.title = `${q.sym} · ${q.name}`;
  const av = row.querySelector('.av');
  if (av && q.logos.some((u) => !badLogos.has(u)) && !av.querySelector('img')) av.outerHTML = avatarHtml(q.sym, splitSymbol(q.sym).ticker, q);
  if (q.missing) {
    if (price) price.outerHTML = priceHtml(q);
    if (chg) chg.outerHTML = chgHtml(q);
    if (name) name.textContent = 'No data from TradingView';
    else if (!row.querySelector('.name, .note-input')) row.querySelector('.left')?.insertAdjacentHTML('beforeend', '<span class="name">No data from TradingView</span>');
    return;
  }
  if (price) { price.className = 'price'; price.removeAttribute('title'); price.textContent = fmtPrice(q); }
  if (chg) { chg.className = 'chg ' + dirClass(q); chg.innerHTML = fmtChange(q); }
  fitRow(row);
  // A brief colour tick when the price moves, fading back on its own.
  if (price && prev && prev.price != null && q.price !== prev.price) {
    price.classList.remove('tick-up', 'tick-down');
    void price.offsetWidth;
    price.classList.add(q.price > prev.price ? 'tick-up' : 'tick-down');
    setTimeout(() => price.classList.remove('tick-up', 'tick-down'), 60);
  }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) scheduleQuotes(); });

/* ---------- list dropdown ---------- */
function renderListMenu() {
  const solo = data.lists.length === 1;
  let html = '<div class="lm-label">Watchlists</div>';
  data.lists.forEach((l) => {
    const key = 'list:' + l.id;
    const active = data.active === key;
    html +=
      `<div class="lm-item${active ? ' active' : ''}" role="option" tabindex="0" aria-selected="${active}" data-key="${key}">` +
      `<span class="lm-dot" style="background:${esc(l.color || LIST_COLORS[0])}"></span>` +
      `<span class="lm-name">${esc(l.name)}</span>` +
      `<span class="lm-count">${nf(0).format(symbolCount(l.items))}</span>` +
      `<span class="lm-actions">` +
        `<button class="lm-act" data-act="rename" data-id="${l.id}" title="Rename ${esc(l.name)}">${ico('pencil')}</button>` +
        (solo ? '' : `<button class="lm-act danger" data-act="delete" data-id="${l.id}" title="Delete ${esc(l.name)}">${ico('trash')}</button>`) +
      `</span>` +
      `</div>`;
  });
  html += `<button class="lm-item lm-new" data-act="newList">${ICON.plus}<span class="lm-name">Create new list</span></button>`;
  html += '<hr class="lm-sep"><div class="lm-label">Tags</div><div class="lm-tags">';
  for (const t of TAGS) {
    const n = tagCount(t.id);
    const key = 'tag:' + t.id;
    html +=
      `<button class="tag-btn${data.active === key ? ' active' : ''}" data-key="${key}" title="${t.name} list · ${n} symbol${n === 1 ? '' : 's'}">` +
      `${bookmarkSvg(t.color)}</button>`;
  }
  html += '</div>';
  el.listMenu.innerHTML = html;
}
function openListMenu() {
  closePops();
  renderListMenu();
  el.listMenu.hidden = false;
  el.listName.parentElement.classList.add('open');
}
function closeListMenu() {
  el.listMenu.hidden = true;
  el.listName.parentElement.classList.remove('open');
}
function switchTo(key) {
  if (data.active !== key) {
    data.active = key;
    activeIdx = -1;
    editingSym = null;
    el.searchInput.value = '';
    el.viewport.scrollTop = 0;
    scheduleSave();
    refresh();
  }
  closeListMenu();
  el.viewport.focus({ preventScroll: true });
}

/* ---------- tags and lists for a row ----------
 Opened by the bookmark on a row, or by right-clicking the row. Picking a tag
 or a list closes it; it stays open only when the list is full, to pick another. */
let flagPopSym = null;
function renderFlagPop() {
  const sym = flagPopSym;
  const cur = meta(sym).f || '';
  const focused = el.flagPop.contains(document.activeElement) ? document.activeElement.dataset.list : null;
  const scroll = el.flagPop.querySelector('.fp-lists')?.scrollTop || 0;
  el.flagPop.innerHTML =
    '<div class="fp-tags">' +
      TAGS.map((t) => `<button data-tag="${t.id}" class="${cur === t.id ? 'active' : ''}" title="${t.name} list">${bookmarkSvg(t.color)}</button>`).join('') +
      `<button data-tag="" title="Remove tag">${ICON.ban}</button>` +
    '</div><hr class="lm-sep">' +
    `<div class="lm-label">Add ${esc(tickerOf(sym))} to</div><div class="fp-lists">` +
    data.lists.map((l) => {
      const on = l.items.some((i) => i.s === sym);
      return `<button class="lm-item" role="menuitemcheckbox" aria-checked="${on}" data-list="${esc(l.id)}" title="${on ? 'Remove from' : 'Add to'} ${esc(l.name)}">` +
        `<span class="lm-dot" style="background:${esc(l.color || LIST_COLORS[0])}"></span><span class="lm-name">${esc(l.name)}</span>` +
        `<span class="lm-check">${on ? ICON.check : ''}</span></button>`;
    }).join('') +
    `</div><button class="lm-item lm-new" data-act="newList">${ICON.plus}<span class="lm-name">New list</span></button>`;
  el.flagPop.querySelector('.fp-lists').scrollTop = scroll;
  if (focused) [...el.flagPop.querySelectorAll('[data-list]')].find((b) => b.dataset.list === focused)?.focus({ preventScroll: true });
}
// `r` is what the popup opens from: the bookmark's box, or the pointer for a right-click.
function openFlagPop(sym, r) {
  closePops();
  flagPopSym = sym;
  renderFlagPop();
  el.flagPop.hidden = false;
  const w = el.flagPop.offsetWidth, h = el.flagPop.offsetHeight;
  const left = Math.min(Math.max(4, r.left - 4), Math.max(4, window.innerWidth - w - 4));
  let top = r.bottom + 4;
  if (top + h > window.innerHeight - 4) top = r.top - h - 4;
  if (top < 4) top = Math.max(4, window.innerHeight - h - 4);   // fits neither below nor above
  el.flagPop.style.left = left + 'px';
  el.flagPop.style.top = top + 'px';
}
// Put a symbol in a list, or take it out if it's already there. The list on screen stays put.
// False if the list is full.
function toggleInList(sym, id) {
  const l = data.lists.find((x) => x.id === id);
  if (!l) return true;
  if (l.items.some((i) => i.s === sym)) {
    l.items = l.items.filter((i) => i.s !== sym);
    scheduleSave();
    refresh();
    toast(`Removed ${tickerOf(sym)}`, { description: `from ${l.name}` });
    return true;
  }
  const res = addEntries([{ s: sym }], { quiet: true, target: 'list:' + id });
  if (res.overflow) toast(`${tickerOf(sym)} wasn't added`, { type: 'error', description: `${l.name} is full. A list holds up to ${nf(0).format(MAX_ITEMS)} symbols.` });
  else toast(`Added ${tickerOf(sym)}`, { type: 'success', description: `to ${l.name}` });
  return !res.overflow;
}
el.flagPop.addEventListener('click', async (e) => {
  const b = e.target.closest('button');
  if (!b || !flagPopSym) return;
  const sym = flagPopSym;
  if (b.dataset.list && !toggleInList(sym, b.dataset.list)) return;
  el.flagPop.hidden = true;
  flagPopSym = null;
  el.viewport.focus({ preventScroll: true });
  if (b.dataset.list) return;
  if (b.dataset.act === 'newList') {
    const l = await createList();
    if (l) toggleInList(sym, l.id);
    return;
  }
  setTag(sym, b.dataset.tag);
});

function closePops() {
  el.menu.hidden = true;
  closeListMenu();
  el.flagPop.hidden = true;
  closeSsMenu();
}

/* ---------- symbol search (TradingView style) ---------- */
let ssType = '';
let ssResults = [];
let ssHl = 0;
let ssSeq = 0;
let ssTimer = null;
let ssState = 'hint';         // hint | loading | ok | empty | error | bulk
let ssBulk = null;
let ssTo = '';                // key of the list that results are added to

// The list being added to. It starts as the one on screen; if it has since been deleted
// (from another window), fall back to the one on screen.
function ssDest() {
  if (!ssTo || !keyExists(ssTo)) ssTo = data.active;
  return computeSource(ssTo);
}
function renderSsTarget() {
  const to = ssDest();
  el.ssTargetName.textContent = 'to ' + to.name;
  el.ssTarget.title = `Adding to ${to.name} · choose another list`;
  if (!el.ssMenu.hidden) renderSsMenu();
}
function renderSsMenu() {
  const item = (key, name, mark, n) =>
    `<button class="lm-item${key === ssTo ? ' active' : ''}" role="menuitemradio" aria-checked="${key === ssTo}" data-key="${esc(key)}">` +
    `${mark}<span class="lm-name">${esc(name)}</span><span class="lm-count">${nf(0).format(n)}</span></button>`;
  el.ssMenu.innerHTML =
    '<div class="lm-label">Add to</div>' +
    data.lists.map((l) => item('list:' + l.id, l.name, `<span class="lm-dot" style="background:${esc(l.color || LIST_COLORS[0])}"></span>`, symbolCount(l.items))).join('') +
    `<button class="lm-item lm-new" data-act="newList">${ICON.plus}<span class="lm-name">New list</span></button>` +
    '<hr class="lm-sep"><div class="lm-label">Tags</div>' +
    TAGS.map((t) => item('tag:' + t.id, t.name + ' list', bookmarkSvg(t.color), tagCount(t.id))).join('');
}
function closeSsMenu() {
  el.ssMenu.hidden = true;
  el.ssTarget.setAttribute('aria-expanded', 'false');
}
function setSsTarget(key) {
  ssTo = key;
  closeSsMenu();
  renderSsTarget();
  renderResults();   // the ticks show what is already in the chosen list
  el.ssInput.focus();
}
el.ssTarget.addEventListener('click', () => {
  if (!el.ssMenu.hidden) { closeSsMenu(); el.ssInput.focus(); return; }
  renderSsMenu();
  el.ssMenu.hidden = false;
  el.ssTarget.setAttribute('aria-expanded', 'true');
  el.ssMenu.querySelector('.active')?.scrollIntoView({ block: 'nearest' });
});
el.ssMenu.addEventListener('click', async (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.key) { setSsTarget(b.dataset.key); return; }
  closeSsMenu();
  const l = await createList();
  if (l) setSsTarget('list:' + l.id); else el.ssInput.focus();
});

function openSearch(q = '', { instant = false } = {}) {
  el.ss.classList.toggle('instant', instant);   // keyboard-opened: no animation
  closePops();
  el.ss.hidden = false;
  ssTo = data.active;
  renderSsTarget();
  el.ssInput.value = q;
  renderTabs();
  updateTabArrows();
  runSearch();
  el.ssInput.focus();
  el.ssInput.setSelectionRange(q.length, q.length);
}
function closeSearch() {
  closeSsMenu();
  el.ss.hidden = true;
  el.viewport.focus({ preventScroll: true });
}
function renderTabs() {
  el.ssTabs.innerHTML = SEARCH_TYPES.map(([id, label]) => `<button class="chip${id === ssType ? ' on' : ''}" data-type="${id}">${label}</button>`).join('');
  updateTabArrows();
  requestAnimationFrame(updateTabArrows);
}

async function runSearch() {
  const q = el.ssInput.value.trim();
  el.ssClear.hidden = !q;
  const seq = ++ssSeq;
  const syms = parseEntries(q).filter((e) => e.s || e.name);
  ssBulk = syms.length > 1 ? syms : null;
  if (!q) { ssResults = []; ssState = 'hint'; renderResults(); return; }
  if (ssBulk) { ssResults = []; ssState = 'bulk'; renderResults(); return; }
  ssState = 'loading';
  el.ssBar.classList.add('loading');
  try {
    if (limited()) throw new TV.RateLimited('paused');
    const res = await TV.search(q, ssType, '', { session: data.session });
    if (seq !== ssSeq) return;
    ssResults = res;
    ssState = res.length ? 'ok' : 'empty';
  } catch (e) {
    if (seq !== ssSeq) return;
    ssResults = [];
    ssState = e instanceof TV.RateLimited ? 'limited' : 'error';
    if (e instanceof TV.RateLimited && e.message !== 'paused') hitLimit();
  }
  ssHl = 0;
  renderResults();
  el.ssResults.scrollTop = 0;
}

// Symbols already in the list being added to.
const inTarget = () => { ssDest(); return new Set(symbolsIn(ssTo)); };

function logoHtml(r) {
  const letter = esc((r.ticker || '?')[0]);
  const hue = `--h:${hueOf(r.ticker || '')}`;
  if (!r.logos.length) return `<span class="ss-logo" style="${hue}">${letter}</span>`;
  const imgs = r.logos.map((u) => `<img src="${esc(u)}" alt="" loading="lazy">`).join('');
  return `<span class="ss-logo${r.logos.length > 1 ? ' pair' : ''}" style="${hue}">${letter}${imgs}</span>`;
}

// Short exchange code for the badge: the symbol's prefix (NSE, BSE, NASDAQ, BINANCE...).
const exchCode = (r) => (r.id.includes(':') ? r.id.slice(0, r.id.indexOf(':')) : String(r.exch || '')).toUpperCase();

function renderResults() {
  if (ssState !== 'loading') el.ssBar.classList.remove('loading');
  const q = esc(el.ssInput.value.trim().toUpperCase());
  let html = '';
  if (ssState === 'hint') {
    html = '<div class="ss-empty">Search stocks, ETFs, crypto, forex, futures and indices.<small>Paste AAPL, MSFT, TSLA to add all three at once.</small></div>';
  } else if (ssState === 'bulk') {
    html = `<button class="ss-bulk" data-act="bulk"><strong>Add ${ssBulk.length} symbols</strong><span>${esc(ssBulk.map((e) => e.s || e.name).join(', '))}</span></button>`;
  } else if (ssState === 'error') {
    html = `<div class="ss-empty">Couldn't reach TradingView search.<small>Check your connection, or add the symbol exactly as typed.</small><br><button class="link-btn" data-act="raw">Add “${q}” as typed</button></div>`;
  } else if (ssState === 'limited') {
    html = `<div class="ss-empty">TradingView asked us to slow down.<small>Search is paused for ${fmtWait(backoffUntil - Date.now())}. Try again then.</small></div>`;
  } else if (ssState === 'empty') {
    html = `<div class="ss-empty">No symbols match “${q}”.<br><button class="link-btn" data-act="raw">Add “${q}” as typed</button></div>`;
  } else {
    const have = inTarget();
    html = ssResults.map((r, i) => {
      const added = have.has(r.id);
      const flag = r.flag ? `<img src="${esc(r.flag)}" alt="">` : '';
      return (
        `<div class="ss-row${i === ssHl ? ' hl' : ''}${added ? ' added' : ''}" data-i="${i}" title="${esc(r.id)}">` +
        logoHtml(r) +
        `<span class="ss-text"><span class="ss-line"><span class="ss-sym">${hlHtml(r.symHtml)}</span>` +
        `<span class="ex-badge" title="${esc(r.exch)}">${esc(exchCode(r))}</span></span>` +
        `<span class="ss-desc">${hlHtml(r.descHtml)}</span></span>` +
        `<span class="ss-meta">${flag ? `<span class="ss-ex">${flag}</span>` : ''}<span class="ss-type">${esc(TYPE_LABEL[r.type] || r.type)}</span></span>` +
        `<span class="ss-act">${added ? ICON.check : ICON.plus}</span></div>`
      );
    }).join('');
  }
  el.ssResults.innerHTML = html;
}

function addResult(i) {
  const r = ssResults[i];
  if (!r) return;
  const to = ssDest();
  if (inTarget().has(r.id)) { toast(`${r.ticker} is already in ${to.name}`, { type: 'info' }); return; }
  data.logos[r.id] = r.logos[0] || '';
  const res = addEntries([{ s: r.id }], { quiet: true, target: ssTo });
  if (res.overflow) toast(`${r.ticker} wasn't added`, { type: 'error', description: `${to.name} is full. A list holds up to ${nf(0).format(MAX_ITEMS)} symbols.` });
  else toast(`Added ${r.ticker}`, { type: 'success', description: `to ${to.name}` });
  renderResults();
  el.ssInput.focus();
  el.ssInput.select();
}

function addRaw() {
  const entries = parseEntries(el.ssInput.value);
  if (!entries.length) return toast('Enter a symbol like AAPL or NASDAQ:AAPL', { type: 'info' });
  ssDest();
  addAndValidate(entries, ssTo);
  el.ssInput.value = '';
  runSearch();
  el.ssInput.focus();
}

function moveHl(delta) {
  if (!ssResults.length) return;
  ssHl = Math.max(0, Math.min(ssResults.length - 1, ssHl + delta));
  el.ssResults.querySelectorAll('.ss-row').forEach((r) => r.classList.toggle('hl', Number(r.dataset.i) === ssHl));
  el.ssResults.querySelector(`.ss-row[data-i="${ssHl}"]`)?.scrollIntoView({ block: 'nearest' });
}

// Placeholder: the longest wording that fits the box, so it's never cut off.
const SS_PLACEHOLDERS = ['Symbol, ISIN, or CUSIP', 'Symbol or ISIN', 'Symbol', 'Search'];
const measureCtx = document.createElement('canvas').getContext('2d');
function fitSearchPlaceholder() {
  const inp = el.ssInput;
  const cs = getComputedStyle(inp);
  const room = inp.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - 2;
  if (room <= 0) return;
  // Placeholder text is regular weight even though typed text is bold.
  measureCtx.font = `400 ${cs.fontSize} ${cs.fontFamily}`;
  inp.placeholder = SS_PLACEHOLDERS.find((t) => measureCtx.measureText(t).width <= room) || '';
}
if (typeof ResizeObserver !== 'undefined') new ResizeObserver(fitSearchPlaceholder).observe(el.ssInput);

el.ssInput.addEventListener('input', () => {
  clearTimeout(ssTimer);
  ssTimer = setTimeout(() => { ssTimer = null; runSearch(); }, 160);
});
el.ssInput.addEventListener('keydown', async (e) => {
  if (e.key === 'ArrowDown') { e.preventDefault(); moveHl(1); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); moveHl(-1); }
  else if (e.key === 'Enter') {
    e.preventDefault();
    if (!el.ssInput.value.trim()) return;
    if (ssTimer) { clearTimeout(ssTimer); ssTimer = null; await runSearch(); }
    if (ssState === 'ok') addResult(ssHl);
    else if (ssState === 'bulk' || ssState === 'empty' || ssState === 'error') addRaw();
  } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (el.ssMenu.hidden) closeSearch(); else closeSsMenu(); }
});
// Multi-line pastes (TradingView exports) are added directly, keeping sections.
el.ssInput.addEventListener('paste', (e) => {
  const text = e.clipboardData.getData('text');
  if (!/[\r\n]/.test(text) && !text.includes('###')) return;
  const entries = parseEntries(text);
  if (!entries.length) return;
  e.preventDefault();
  ssDest();
  addAndValidate(entries, ssTo);
});
el.ssClear.addEventListener('click', () => { el.ssInput.value = ''; runSearch(); el.ssInput.focus(); });
el.ssClose.addEventListener('click', closeSearch);
/* Category slider: arrows and edge fades appear only when there's more to see
   in that direction; the wheel scrolls sideways; the row can be dragged. */
function updateTabArrows() {
  const t = el.ssTabs;
  const max = t.scrollWidth - t.clientWidth;
  el.ssTabsWrap.classList.toggle('can-prev', t.scrollLeft > 2);
  el.ssTabsWrap.classList.toggle('can-next', t.scrollLeft < max - 2);
}
function slideTabs(dir) {
  el.ssTabs.scrollBy({ left: dir * Math.max(80, el.ssTabs.clientWidth * 0.7), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}
el.ssTabsPrev.addEventListener('click', () => slideTabs(-1));
el.ssTabsNext.addEventListener('click', () => slideTabs(1));
el.ssTabs.addEventListener('scroll', updateTabArrows, { passive: true });
if (typeof ResizeObserver !== 'undefined') new ResizeObserver(updateTabArrows).observe(el.ssTabs);
el.ssTabs.addEventListener('wheel', (e) => {
  if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;   // trackpads already scroll sideways
  e.preventDefault();
  el.ssTabs.scrollLeft += e.deltaY;
  updateTabArrows();
}, { passive: false });
// Drag to scroll; a real drag (more than 4px) doesn't count as a chip click.
let tabDrag = null;
el.ssTabs.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || e.pointerType === 'touch') return;
  tabDrag = { x: e.clientX, left: el.ssTabs.scrollLeft, moved: false, id: e.pointerId };
});
el.ssTabs.addEventListener('pointermove', (e) => {
  if (!tabDrag) return;
  const dx = e.clientX - tabDrag.x;
  if (!tabDrag.moved && Math.abs(dx) > 4) { tabDrag.moved = true; el.ssTabs.setPointerCapture(tabDrag.id); el.ssTabs.classList.add('dragging'); }
  if (tabDrag.moved) { el.ssTabs.scrollLeft = tabDrag.left - dx; updateTabArrows(); }
});
const endTabDrag = () => {
  if (!tabDrag) return;
  if (tabDrag.moved) {
    el.ssTabs.classList.remove('dragging');
    // Swallow the click that follows a drag.
    el.ssTabs.addEventListener('click', (ev) => { ev.stopPropagation(); ev.preventDefault(); }, { capture: true, once: true });
  }
  tabDrag = null;
};
el.ssTabs.addEventListener('pointerup', endTabDrag);
el.ssTabs.addEventListener('pointercancel', endTabDrag);

el.ssTabs.addEventListener('click', (e) => {
  const b = e.target.closest('.chip');
  if (!b) return;
  ssType = b.dataset.type;
  renderTabs();
  el.ssTabs.querySelector('.chip.on')?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  runSearch();
  el.ssInput.focus();
});
el.ssResults.addEventListener('click', (e) => {
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (act === 'bulk' || act === 'raw') { addRaw(); return; }
  const row = e.target.closest('.ss-row');
  if (row) addResult(Number(row.dataset.i));
});
el.ssResults.addEventListener('mousemove', (e) => {
  const row = e.target.closest('.ss-row');
  if (row && Number(row.dataset.i) !== ssHl) { ssHl = Number(row.dataset.i); moveHl(0); }
});
// Broken logos fall back to the letter avatar underneath.
el.ssResults.addEventListener('error', (e) => { if (e.target.tagName === 'IMG') e.target.remove(); }, true);
el.rows.addEventListener('error', (e) => {
  if (e.target.tagName !== 'IMG') return;
  badLogos.add(e.target.getAttribute('src'));
  e.target.parentElement?.classList.remove('pair');
  e.target.remove();
}, true);

/* ---------- toasts ----------
 Modelled on Sonner (Emil Kowalski): stacked cards at the bottom, newest in
 front, older ones tucked behind and scaled down; hover fans the stack out and
 pauses the timers; swipe down or click × to dismiss. Transitions (not
 keyframes) so rapid toasts retarget smoothly. */
const TOAST_ICONS = {
  success: '<svg class="tst-ic" viewBox="0 0 20 20" fill="currentColor"><path fill-rule="evenodd" d="M10 18a8 8 0 1 0 0-16 8 8 0 0 0 0 16Zm3.86-9.3a.75.75 0 0 0-1.22-.88l-3.24 4.5-1.6-1.6a.75.75 0 1 0-1.06 1.06l2.22 2.22a.75.75 0 0 0 1.14-.09l3.76-5.2Z" clip-rule="evenodd"/></svg>',
  error: '<svg class="tst-ic" viewBox="0 0 20 20" fill="currentColor"><path fill-rule="evenodd" d="M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0Zm-8-5a.75.75 0 0 1 .75.75v4.5a.75.75 0 0 1-1.5 0v-4.5A.75.75 0 0 1 10 5Zm0 10a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z" clip-rule="evenodd"/></svg>',
  info: '<svg class="tst-ic" viewBox="0 0 20 20" fill="currentColor"><path fill-rule="evenodd" d="M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0Zm-7-4a1 1 0 1 1-2 0 1 1 0 0 1 2 0ZM9 9a.75.75 0 0 0 0 1.5h.25v3.25c0 .41.34.75.75.75h.75a.75.75 0 0 0 0-1.5h-.25V9.75A.75.75 0 0 0 10.75 9H9Z" clip-rule="evenodd"/></svg>',
};
const TOAST_GAP = 8;
const TOAST_VISIBLE = 3;
const toasts = [];             // newest first
let toastsExpanded = false;

function toast(title, { type = 'default', description = '', duration, items = null, action = null } = {}) {
  const t = {
    el: document.createElement('li'),
    remaining: duration ?? (type === 'error' ? 6000 : 2400),
    started: 0, timer: 0, height: 0,
  };
  t.el.className = `tst tst-${type}`;
  t.el.setAttribute('role', type === 'error' ? 'alert' : 'status');
  t.el.innerHTML =
    (TOAST_ICONS[type] || '') +
    '<div class="tst-body"><div class="tst-title"></div><div class="tst-desc"></div></div>' +
    `<button class="tst-x" aria-label="Dismiss">${ICON.del}</button>`;
  t.el.querySelector('.tst-title').textContent = title;
  const d = t.el.querySelector('.tst-desc');
  if (description) d.textContent = description; else d.remove();
  const body = t.el.querySelector('.tst-body');
  if (items && items.length) {
    // Every item, as chips; a long list scrolls inside the toast.
    const box = document.createElement('div');
    box.className = 'tst-items';
    for (const it of items) {
      const chip = document.createElement('span');
      chip.className = 'tst-chip';
      chip.textContent = it;
      box.appendChild(chip);
    }
    body.appendChild(box);
  }
  if (action) {
    const btn = document.createElement('button');
    btn.className = 'tst-btn';
    btn.innerHTML = `${action.icon ? ico(action.icon) : ''}<span>${esc(action.label)}</span>`;
    btn.addEventListener('click', (e) => { e.stopPropagation(); action.onClick(btn, t); });
    btn.addEventListener('pointerdown', (e) => e.stopPropagation());   // not a swipe
    body.appendChild(btn);
  }
  t.el.querySelector('.tst-x').addEventListener('click', () => dismissToast(t));
  swipeToDismiss(t);

  el.toast.appendChild(t.el);
  t.height = t.el.offsetHeight;
  toasts.unshift(t);
  while (toasts.length > TOAST_VISIBLE + 2) dismissToast(toasts[toasts.length - 1], true);
  requestAnimationFrame(() => { t.el.dataset.mounted = 'true'; layoutToasts(); });
  layoutToasts();
  if (!toastsExpanded && !document.hidden) startToastTimer(t);
  return t;
}

function updateToast(t, { title, description } = {}) {
  if (title != null) t.el.querySelector('.tst-title').textContent = title;
  if (description != null) {
    let d = t.el.querySelector('.tst-desc');
    if (!d) { d = document.createElement('div'); d.className = 'tst-desc'; t.el.querySelector('.tst-body').appendChild(d); }
    d.textContent = description;
  }
}

function startToastTimer(t) {
  clearTimeout(t.timer);
  if (!Number.isFinite(t.remaining)) return;   // stays until dismissed in code
  t.started = Date.now();
  t.timer = setTimeout(() => dismissToast(t), t.remaining);
}
function pauseToastTimer(t) {
  if (!t.started || !Number.isFinite(t.remaining)) return;
  clearTimeout(t.timer);
  t.remaining = Math.max(800, t.remaining - (Date.now() - t.started));
  t.started = 0;
}

function dismissToast(t, instant = false) {
  const i = toasts.indexOf(t);
  if (i < 0) return;
  toasts.splice(i, 1);
  clearTimeout(t.timer);
  if (instant) t.el.remove();
  else {
    t.el.dataset.removed = 'true';
    setTimeout(() => t.el.remove(), 200);
  }
  layoutToasts();
}

// Collapsed: a tidy stack. Expanded (hover): every toast fully visible.
function layoutToasts() {
  let offset = 0;
  toasts.forEach((t, i) => {
    const s = t.el.style;
    s.zIndex = String(100 - i);
    if (toastsExpanded) {
      s.transform = `translateY(${-offset}px)`;
      s.opacity = '1';
      offset += t.height + TOAST_GAP;
    } else {
      // Older toasts sit behind, same height as the front one so the stack looks even.
      s.transform = i === 0 ? 'translateY(0)' : `translateY(${-i * 10}px) scale(${1 - i * 0.05})`;
      s.opacity = i < TOAST_VISIBLE ? '1' : '0';
      t.el.classList.toggle('behind', i > 0);
    }
    if (toastsExpanded) t.el.classList.remove('behind');
    // Collapsed, the cards behind take the front card's height so the stack edges line up.
    s.height = !toastsExpanded && i > 0 && toasts[0] ? toasts[0].height + 'px' : '';
    s.overflow = s.height ? 'hidden' : '';
  });
}
el.toast.addEventListener('mouseenter', () => { toastsExpanded = true; toasts.forEach(pauseToastTimer); layoutToasts(); });
el.toast.addEventListener('mouseleave', () => { toastsExpanded = false; toasts.forEach(startToastTimer); layoutToasts(); });
document.addEventListener('visibilitychange', () => {
  if (document.hidden) toasts.forEach(pauseToastTimer);
  else if (!toastsExpanded) toasts.forEach(startToastTimer);
});

// Drag down to dismiss; a quick flick is enough.
function swipeToDismiss(t) {
  let startY = 0, startAt = 0, dy = 0, dragging = false;
  t.el.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.tst-x') || dragging) return;
    dragging = true; startY = e.clientY; startAt = Date.now(); dy = 0;
    t.el.setPointerCapture(e.pointerId);
    t.el.style.transition = 'none';
  });
  t.el.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const raw = e.clientY - startY;
    dy = raw > 0 ? raw : raw * 0.2;          // friction when dragged the wrong way
    t.el.style.transform = `translateY(${dy}px)`;
  });
  const end = () => {
    if (!dragging) return;
    dragging = false;
    t.el.style.transition = '';
    const velocity = Math.abs(dy) / Math.max(1, Date.now() - startAt);
    if (dy > 40 || (dy > 8 && velocity > 0.11)) dismissToast(t);
    else layoutToasts();
  };
  t.el.addEventListener('pointerup', end);
  t.el.addEventListener('pointercancel', end);
}

/* ---------- footer / TradingView status ---------- */
let tvStatus = { demo: true, connected: false, chart: false };
async function updateFooter() {
  tvStatus = await TV.status();
  updateFooterText();
}
function updateFooterText() {
  const st = tvStatus;
  const noTab = !st.demo && !st.chart && !st.connected;
  el.footBtn.hidden = !noTab;
  el.priceWrap.hidden = noTab;
  el.footText.hidden = !noTab && !st.demo;
  el.footText.textContent = st.demo ? 'Preview' : 'No TradingView tab';
  if (noTab) el.footDot.className = 'dot';
  else updatePriceStatus();
}
let syncTimer;
async function syncFromChart() {
  if (!data) return;
  const sym = await TV.currentSymbol();
  // Ignore stale reports while the user is stepping through the list
  if (sym && Date.now() - lastNavAt > 1500 && (!currentSym || tickerOf(sym) !== tickerOf(currentSym))) {
    setCurrent(sym);
    activeIdx = view.indexOf(currentItemIdx);
    renderRows();
  }
  updateFooter();
}
// Hidden (closed or minimized) docks don't follow the chart; opening the dock catches up.
const scheduleSync = () => { if (dockHidden) return; clearTimeout(syncTimer); syncTimer = setTimeout(syncFromChart, 400); };

/* ---------- import / export ---------- */
function exportList() {
  const text = src.items.map((it) => (it.sec ? '###' + it.sec : it.s)).join(',');
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `${src.name.replace(/[^\w\- ]+/g, '').trim() || 'watchlist'}.txt`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast(`Exported ${symbolCount(src.items)} symbols`);
}

async function copySymbols() {
  try {
    await navigator.clipboard.writeText(src.items.filter((i) => i.s).map((i) => i.s).join(', '));
    toast('Copied to clipboard');
  } catch { toast('Copy failed'); }
}

function importFile(file) {
  const reader = new FileReader();
  reader.onload = () => {
    const entries = parseEntries(reader.result);
    if (!entries.some((e) => e.s || e.name)) return toast('No symbols found in that file', { type: 'error' });
    addAndValidate(entries);
  };
  reader.readAsText(file);
}

/* ---------- list management ---------- */
// Ask for a name and create an empty list, without switching to it. Null if cancelled.
async function createList() {
  const name = await askText('New list', `List ${data.lists.length + 1}`, 'Create');
  if (!name) return null;
  const l = { id: uid(), name, color: LIST_COLORS[data.lists.length % LIST_COLORS.length], items: [] };
  data.lists.push(l);
  scheduleSave();
  return l;
}
async function newList() {
  closePops();
  const l = await createList();
  if (l) switchTo('list:' + l.id);
}

async function renameList(id) {
  const l = id ? data.lists.find((x) => x.id === id) : src.list;
  if (!l) return;
  const name = await askText('Rename list', l.name);
  if (!name || name === l.name) return;
  const cur = data.lists.find((x) => x.id === l.id);
  if (!cur) return;
  cur.name = name;
  scheduleSave();
  refresh();
}

async function deleteList(id) {
  const l = id ? data.lists.find((x) => x.id === id) : src.list;
  if (!l) return;
  if (data.lists.length === 1) return toast('Keep at least one list');
  const n = symbolCount(l.items);
  const ok = await askConfirm(`Delete "${l.name}"?`, n ? `This removes its ${n} symbol${n === 1 ? '' : 's'}. Their tags stay in your tag lists.` : 'This list is empty.');
  if (!ok) return;
  if (!data.lists.some((x) => x.id === l.id)) return;                  // already deleted elsewhere
  if (data.lists.length === 1) return toast('Keep at least one list');
  const wasActive = data.active === 'list:' + l.id;
  data.lists = data.lists.filter((x) => x.id !== l.id);
  scheduleSave();
  if (wasActive) switchTo('list:' + data.lists[0].id);
  else refresh();
  toast(`Deleted ${l.name}`);
}

function cycleListColor() {
  if (src.kind !== 'list') return;
  const l = src.list;
  const i = LIST_COLORS.indexOf(l.color || LIST_COLORS[0]);
  l.color = LIST_COLORS[(i + 1) % LIST_COLORS.length];
  scheduleSave();
  renderListBar();
}

async function addSection() {
  if (src.kind !== 'list') return toast('Sections are only available in watchlists');
  const name = await askText('Add section', '', 'Add');
  if (!name) return;
  src.list.items.push({ sec: name, c: false, t: Date.now() });
  scheduleSave();
  refresh();
  el.viewport.scrollTop = el.viewport.scrollHeight;
}

async function clearList() {
  const n = symbolCount(src.items);
  if (!n) return;
  const ok = await askConfirm(
    `Remove all ${n} symbols?`,
    src.kind === 'tag' ? `This clears the ${src.name}. The symbols stay in your watchlists.` : `This empties "${src.name}". Your tags stay.`,
    'Remove all',
  );
  if (!ok) return;
  if (src.kind === 'tag') src.items.forEach((it) => setMeta(it.s, { f: '' }));
  else src.list.items = [];
  activeIdx = -1;
  scheduleSave();
  refresh();
}

// Sorts symbols within each section; sections keep their order.
function sortList(mode) {
  const cmp = mode === 'az' ? (a, b) => a.s.localeCompare(b.s) : mode === 'new' ? (a, b) => b.t - a.t : (a, b) => a.t - b.t;
  if (src.kind === 'tag') {
    const base = Date.now();
    [...src.items].sort(cmp).forEach((it, i) => { data.meta[it.s].ft = base + i; });
  } else {
    const out = [];
    let group = [];
    const flush = () => { group.sort(cmp); out.push(...group); group = []; };
    for (const it of src.list.items) { if (it.sec) { flush(); out.push(it); } else group.push(it); }
    flush();
    src.list.items = out;
  }
  scheduleSave();
  refresh();
}

/* ---------- events ---------- */
el.closeBtn.addEventListener('click', () => TV.closePanel());
// Minimize: the dock collapses to a pill; ↑/↓ on TradingView keep switching this watchlist.
document.getElementById('miniBtn').addEventListener('click', () => window.parent.postMessage({ wl: 'minimize' }, '*'));
el.addBtn.addEventListener('click', () => openSearch());
el.listColor.addEventListener('click', cycleListColor);
el.listName.addEventListener('click', (e) => {
  e.stopPropagation();
  if (el.listMenu.hidden) openListMenu(); else closeListMenu();
});
el.listMenu.addEventListener('click', (e) => {
  const act = e.target.closest('[data-act]');
  if (act) {
    e.stopPropagation();
    if (act.dataset.act === 'newList') { newList(); return; }
    if (act.dataset.act === 'rename') { closeListMenu(); renameList(act.dataset.id); return; }
    if (act.dataset.act === 'delete') { closeListMenu(); deleteList(act.dataset.id); return; }
  }
  const item = e.target.closest('[data-key]');
  if (item) switchTo(item.dataset.key);
});
el.listMenu.addEventListener('keydown', (e) => {
  const item = e.target.closest('.lm-item[data-key]');
  if (item && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); switchTo(item.dataset.key); }
});

// Filter: narrows the current list by symbol, name or note. Hidden until asked for.
function setFilter(open) {
  filterOpen = open;
  if (!open && el.searchInput.value) el.searchInput.value = '';
  activeIdx = -1;
  buildView();
  if (open) el.searchInput.focus();
  else el.viewport.focus({ preventScroll: true });
}
el.filterBtn.addEventListener('click', () => setFilter(!filterOpen));

el.searchInput.addEventListener('input', () => {
  activeIdx = -1;
  el.viewport.scrollTop = 0;
  buildView();
});
el.searchInput.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown') { e.preventDefault(); el.viewport.focus(); moveSel(1); }
  if (e.key === 'Escape') { e.stopPropagation(); setFilter(false); }
});

el.viewport.addEventListener('scroll', renderRows, { passive: true });
window.addEventListener('resize', renderRows);
// Rows are only drawn for the visible height. A redraw while the dock is hidden (minimized
// or closed) sees a height of 0, and showing the dock again fires no window resize: redraw
// when the list's own size changes.
if (typeof ResizeObserver !== 'undefined') {
  let lastH = -1;
  new ResizeObserver(() => {
    const h = el.viewport.clientHeight;
    if (h !== lastH) { lastH = h; if (src) renderRows(); }
  }).observe(el.viewport);
}

// Optional: mouse wheel steps through symbols and switches the chart.
let wheelAcc = 0, wheelAt = 0;
el.viewport.addEventListener('wheel', (e) => {
  if (!data.wheel || e.ctrlKey) return;
  e.preventDefault();
  wheelAcc += e.deltaY;
  const now = Date.now();
  if (Math.abs(wheelAcc) >= 40 && now - wheelAt > 70) {
    moveSel(Math.sign(wheelAcc));
    wheelAcc = 0;
    wheelAt = now;
  }
}, { passive: false });

el.empty.addEventListener('click', (e) => {
  if (e.target.closest('[data-act="searchTV"]')) openSearch(el.searchInput.value.trim());
  if (e.target.closest('[data-act="openSearch"]')) openSearch();
});

el.rows.addEventListener('error', (e) => { if (e.target.tagName === 'IMG') e.target.remove(); }, true);

// Row interactions
function animateOut(row, done) {
  if (!row || matchMedia('(prefers-reduced-motion: reduce)').matches) { done(); return; }
  row.classList.add('removing');
  setTimeout(done, 140);
}

el.rows.addEventListener('click', (e) => {
  const row = e.target.closest('.row');
  if (!row || isDropClick(e)) return;
  const idx = Number(row.dataset.idx);
  const it = src.items[idx];
  const actEl = e.target.closest('[data-act]');
  const act = actEl?.dataset.act;
  if (act === 'flag') { e.stopPropagation(); openFlagPop(it.s, actEl.getBoundingClientRect()); return; }
  if (act === 'del') {
    e.stopPropagation();
    if (row.classList.contains('removing')) return;   // a second click on the same ×
    animateOut(row, () => removeItem(it));
    return;
  }
  if (act === 'note' || editingSym) return;
  activeIdx = Number(row.dataset.vi);
  el.viewport.focus({ preventScroll: true });
  if (it.sec) { toggleSection(idx); return; }
  showOnChart(it.s);
});
// Right-click a symbol: the same popup as its bookmark, at the pointer.
el.rows.addEventListener('contextmenu', (e) => {
  const row = e.target.closest('.row.sym');
  if (!row || e.target.closest('input')) return;   // a note keeps the browser's own menu
  e.preventDefault();
  openFlagPop(row.dataset.sym, { left: e.clientX, top: e.clientY, bottom: e.clientY });
});
el.rows.addEventListener('dblclick', (e) => {
  const row = e.target.closest('.row');
  if (!row || e.target.closest('[data-act]')) return;
  const idx = Number(row.dataset.idx);
  const it = src.items[idx];
  if (it.sec) { renameSection(idx); return; }
  editingSym = it.s;
  noteDraft = null;
  renderRows();
});
/* ---------- drag to reorder ----------
 Press on a row and move: the row lifts, a line shows where it will land, and the
 list scrolls near its edges. A section carries its symbols with it. Off while the
 filter is narrowing the view (its rows are not contiguous). Rows are re-rendered
 while scrolling, so the pointer is captured by the viewport, not the row. */
let drag = null;
// Where and when the last drag ended: the click the browser fires for the drop itself is
// ignored, but a new click anywhere else (or a moment later) still switches the chart.
let drop = { at: 0, x: 0, y: 0 };
const isDropClick = (e) => performance.now() - drop.at < 250 && Math.abs(e.clientX - drop.x) < 6 && Math.abs(e.clientY - drop.y) < 6;
const canReorder = () => !el.searchInput.value.trim() && !editingSym && (src.kind === 'list' || src.kind === 'tag');

// The item range a drag carries: a symbol alone, or a section header with its symbols.
function blockOf(idx) {
  const items = src.items;
  if (src.kind !== 'list' || !items[idx].sec) return [idx, idx + 1];
  let end = idx + 1;
  while (end < items.length && !items[end].sec) end++;
  return [idx, end];
}

// Move the block starting at `fromIdx` to just before item `beforeIdx` (or the end).
// Returns the block's new start index, or -1 if nothing moved.
function reorder(fromIdx, beforeIdx) {
  const [a, b] = blockOf(fromIdx);
  if (beforeIdx >= a && beforeIdx <= b) return -1;   // dropped onto itself
  const items = src.items;
  const block = items.slice(a, b);
  const rest = items.slice(0, a).concat(items.slice(b));
  const at = beforeIdx > a ? beforeIdx - (b - a) : beforeIdx;
  rest.splice(at, 0, ...block);
  if (src.kind === 'tag') {
    const base = Date.now();   // tag lists are ordered by when each symbol was tagged
    rest.forEach((it, i) => { data.meta[it.s].ft = base + i; });
  } else {
    src.list.items = rest;
  }
  scheduleSave();
  refresh();
  return at;
}

const contentY = (clientY) => clientY - el.viewport.getBoundingClientRect().top + el.viewport.scrollTop;

// The gap nearest to y: before view[vi], or after the last row when vi === view.length.
// A section only lands before another section (or at the end): dropped mid-section it
// would take over the symbols below it.
function dropTarget(y, isSection) {
  let vi = rowAt(y);
  if (vi < view.length && y > (tops[vi] + tops[vi + 1]) / 2) vi++;
  vi = Math.min(vi, view.length);
  if (isSection) while (vi < view.length && !src.items[view[vi]].sec) vi++;
  return { vi, before: vi < view.length ? view[vi] : src.items.length };
}

function updateDrag() {
  const y = contentY(drag.clientY);
  drag.ghost.style.transform = `translateY(${Math.round(y - drag.grab)}px)`;
  // The list may have changed under the drag (a sync from another tab): find the item again.
  const idx = indexOfItem(drag.item);
  if (idx < 0) { finishDrag(false); return; }
  drag.block = blockOf(idx);
  const t = dropTarget(y, drag.isSection);
  const valid = !(t.before >= drag.block[0] && t.before <= drag.block[1]);
  drag.target = valid ? t : null;
  drag.line.hidden = !valid;
  if (valid) drag.line.style.transform = `translateY(${tops[t.vi] - 1}px)`;
}

function startDrag(e) {
  try { el.viewport.setPointerCapture(drag.id); } catch (err) {}   // the pointer may already be gone
  drag.started = true;
  drag.item = src.items[drag.idx];
  drag.isSection = src.kind === 'list' && !!drag.item.sec;
  drag.block = blockOf(drag.idx);
  drag.grab = contentY(e.clientY) - tops[drag.vi];
  drag.ghost = drag.row.cloneNode(true);
  drag.ghost.classList.add('drag-ghost');
  drag.ghost.classList.remove('active', 'current');
  drag.line = document.createElement('div');
  drag.line.className = 'drop-line';
  el.viewport.append(drag.ghost, drag.line);
  el.viewport.classList.add('reordering');
  closePops();
  markDrag();
  // Scroll while the pointer is held near the top or bottom edge.
  const tick = () => {
    if (!drag || !drag.started) return;
    const r = el.viewport.getBoundingClientRect();
    const edge = 40;
    const over = drag.clientY < r.top + edge ? drag.clientY - (r.top + edge) : drag.clientY > r.bottom - edge ? drag.clientY - (r.bottom - edge) : 0;
    if (over) { el.viewport.scrollTop += Math.max(-18, Math.min(18, over / 2)); updateDrag(); }
    if (drag) drag.raf = requestAnimationFrame(tick);   // updateDrag may have ended the drag
  };
  drag.raf = requestAnimationFrame(tick);
}

function finishDrag(commit) {
  const d = drag;
  drag = null;
  if (!d || !d.started) return;
  cancelAnimationFrame(d.raf);
  d.ghost.remove();
  d.line.remove();
  el.viewport.classList.remove('reordering');
  try { el.viewport.releasePointerCapture(d.id); } catch (err) {}
  drop = { at: performance.now(), x: d.clientX, y: d.clientY };
  let at = -1;
  const idx = commit ? indexOfItem(d.item) : -1;
  if (idx >= 0) {
    const [a, b] = blockOf(idx);
    const t = dropTarget(contentY(d.clientY), d.isSection);
    if (!(t.before >= a && t.before <= b)) at = reorder(idx, t.before);
  }
  if (at >= 0) { activeIdx = view.indexOf(at); ensureVisible(activeIdx); }
  renderRows();
}

// Dim the rows being carried (they are re-created on every render).
function markDrag() {
  if (!drag || !drag.started) return;
  el.rows.querySelectorAll('.row').forEach((r) => {
    const i = Number(r.dataset.idx);
    r.classList.toggle('drag-src', i >= drag.block[0] && i < drag.block[1]);
  });
}

el.viewport.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || !canReorder()) return;
  const row = e.target.closest('.row');
  if (!row || e.target.closest('[data-act], input')) return;
  drag = { id: e.pointerId, startY: e.clientY, clientY: e.clientY, clientX: e.clientX, idx: Number(row.dataset.idx), vi: Number(row.dataset.vi), row, started: false };
});
el.viewport.addEventListener('pointermove', (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  if (!(e.buttons & 1)) { if (drag.started) finishDrag(true); else drag = null; return; }   // released outside the panel
  drag.clientY = e.clientY;
  drag.clientX = e.clientX;
  if (!drag.started) {
    if (Math.abs(e.clientY - drag.startY) < 6) return;   // still a click
    startDrag(e);
  }
  updateDrag();
});
el.viewport.addEventListener('pointerup', (e) => { if (drag && e.pointerId === drag.id) finishDrag(true); });
el.viewport.addEventListener('pointercancel', () => finishDrag(false));
el.viewport.addEventListener('lostpointercapture', () => { if (drag && drag.started) finishDrag(false); });
window.addEventListener('keydown', (e) => {
  if (drag && drag.started && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finishDrag(false); }
}, true);

el.rows.addEventListener('keydown', (e) => {
  if (!e.target.classList.contains('note-input')) return;
  e.stopPropagation();
  if (e.key === 'Enter') commitNote(e.target.value);
  if (e.key === 'Escape') { editingSym = null; noteDraft = null; renderRows(); el.viewport.focus(); }
});
el.rows.addEventListener('input', (e) => {
  if (e.target.classList.contains('note-input')) noteDraft = e.target.value;
});
el.rows.addEventListener('focusout', (e) => {
  if (e.target.classList.contains('note-input')) commitNote(e.target.value);
});
function commitNote(value) {
  if (!editingSym) return;
  const sym = editingSym;
  editingSym = null;
  noteDraft = null;
  setMeta(sym, { n: value.trim() });
  buildView();
  el.viewport.focus({ preventScroll: true });
}

// Keyboard: arrows / space step through the list and switch the chart.
el.viewport.addEventListener('keydown', (e) => {
  if (editingSym || !view.length) return;
  const k = e.key;
  const page = Math.max(1, Math.floor(el.viewport.clientHeight / SYM_H) - 1);
  const base = activeIdx < 0 ? Math.max(0, view.indexOf(currentItemIdx)) : activeIdx;
  // Alt+↑ / Alt+↓ move the selected symbol one row (the keyboard way to reorder).
  if (e.altKey && (k === 'ArrowDown' || k === 'ArrowUp')) {
    e.preventDefault();
    if (activeIdx < 0 || !canReorder() || src.items[view[activeIdx]].sec) return;
    const before = k === 'ArrowUp' ? view[activeIdx - 1] : activeIdx + 1 < view.length ? (view[activeIdx + 2] ?? src.items.length) : undefined;
    if (before === undefined) return;
    const at = reorder(view[activeIdx], before);
    if (at >= 0) { activeIdx = view.indexOf(at); ensureVisible(activeIdx); renderRows(); }
    return;
  }
  if (k === 'ArrowDown' || k === 'ArrowUp') { e.preventDefault(); moveSel(k === 'ArrowDown' ? 1 : -1); }
  else if (k === ' ') { e.preventDefault(); moveSel(e.shiftKey ? -1 : 1); }
  else if (k === 'PageDown') { e.preventDefault(); selectAt(base + page, 1); }
  else if (k === 'PageUp') { e.preventDefault(); selectAt(base - page, -1); }
  else if (k === 'Home') { e.preventDefault(); selectAt(0, 1); }
  else if (k === 'End') { e.preventDefault(); selectAt(view.length - 1, -1); }
  else if (k === 'Enter' && activeIdx >= 0) {
    const idx = view[activeIdx];
    if (src.items[idx].sec) toggleSection(idx); else showOnChart(src.items[idx].s);
  } else if ((k === 'Delete' || k === 'Backspace') && activeIdx >= 0) { e.preventDefault(); removeItem(src.items[view[activeIdx]]); }
});

// Theme: system -> light -> dark
// Price refresh interval
el.refreshSeg.addEventListener('click', (e) => {
  const b = e.target.closest('button[data-refresh]');
  if (!b) return;
  data.refresh = Number(b.dataset.refresh);
  renderRefreshSeg();
  scheduleSave();
  scheduleQuotes();
});
function renderRefreshSeg() {
  el.refreshSeg.querySelectorAll('button').forEach((b) => b.classList.toggle('on', Number(b.dataset.refresh) === data.refresh));
  el.sessionToggle.classList.toggle('on', data.session);
}
el.syncBtn.addEventListener('click', syncNow);

// Theme: Auto (match TradingView) / Light / Dark
el.themeSeg.addEventListener('click', (e) => {
  const b = e.target.closest('button[data-theme]');
  if (b) setTheme(b.dataset.theme);
});

// Settings menu
el.menuBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  const open = el.menu.hidden;
  closePops();
  el.menu.hidden = !open;
});
el.menu.addEventListener('click', (e) => {
  const act = e.target.closest('button')?.dataset.act;
  if (!act) return;
  if (act === 'session') {
    data.session = !data.session;
    el.sessionToggle.classList.toggle('on', data.session);
    scheduleSave();
    toast(data.session ? 'Using your TradingView login for prices' : 'Using public prices', { type: 'info' });
    return;
  }
  if (act === 'wheel') {
    data.wheel = !data.wheel;
    el.wheelToggle.classList.toggle('on', data.wheel);
    scheduleSave();
    toast(data.wheel ? 'Mouse wheel now switches the chart' : 'Mouse wheel scrolls the list');
    return;
  }
  el.menu.hidden = true;
  ({
    newList, renameList, deleteList, addSection, clear: clearList,
    import: () => el.fileInput.click(),
    export: exportList,
    copy: copySymbols,
    sortAZ: () => sortList('az'),
    sortNew: () => sortList('new'),
    sortOld: () => sortList('old'),
  })[act]?.();
});

// Click outside closes popovers
document.addEventListener('mousedown', (e) => {
  if (!el.menu.hidden && !e.target.closest('.menu-wrap')) el.menu.hidden = true;
  if (!el.listMenu.hidden && !e.target.closest('#listMenu, #listName')) closeListMenu();
  if (!el.flagPop.hidden && !e.target.closest('#flagPop, .flag')) el.flagPop.hidden = true;
  if (!el.ssMenu.hidden && !e.target.closest('#ssMenu, #ssTarget')) closeSsMenu();
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (!el.dlg.hidden) { closeDialog(dlgCancelValue()); return; }
    if (!el.flagPop.hidden || !el.menu.hidden || !el.listMenu.hidden || !el.ssMenu.hidden) { closePops(); return; }
    if (!el.ss.hidden) closeSearch();
    return;
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') { e.preventDefault(); setFilter(true); return; }
  // Typing a letter anywhere opens symbol search, like on TradingView
  const inField = e.target instanceof Element && e.target.matches('input, textarea, select');
  if (!inField && el.ss.hidden && el.dlg.hidden && e.key.length === 1 && /[a-z0-9]/i.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
    e.preventDefault();
    openSearch(e.key.toUpperCase(), { instant: true });
  }
});

el.fileInput.addEventListener('change', () => {
  if (el.fileInput.files[0]) importFile(el.fileInput.files[0]);
  el.fileInput.value = '';
});

el.footBtn.addEventListener('click', async () => { await TV.open(); scheduleSync(); });

// Paste a block of symbols anywhere (outside inputs)
document.addEventListener('paste', (e) => {
  if (e.target instanceof Element && e.target.matches('input, textarea')) return;
  const entries = parseEntries(e.clipboardData.getData('text'));
  if (entries.some((x) => x.s || x.name)) { e.preventDefault(); addAndValidate(entries); }
});

// Drag & drop a .txt file onto the panel
document.addEventListener('dragover', (e) => e.preventDefault());
document.addEventListener('drop', (e) => {
  e.preventDefault();
  const f = e.dataTransfer.files?.[0];
  if (f) importFile(f);
});

// Stay in sync with the panel in other windows
if (hasChromeStorage) {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes.wl || !changes.wl.newValue) return;
    if (JSON.stringify(changes.wl.newValue) === lastSaved) return;
    data = migrate(changes.wl.newValue);
    refresh();   // a note being typed stays open, with its draft, on top of the new data
  });
}

// Follow the chart: highlight whatever symbol TradingView shows
TV.onTabsChanged(scheduleSync);
document.addEventListener('visibilitychange', () => { if (!document.hidden) scheduleSync(); });

/* ---------- init ---------- */
(async function init() {
  data = migrate(await store.load());
  setTheme(data.theme);
  refresh();
  el.viewport.focus({ preventScroll: true });
  syncFromChart();
  startLoading();
  if (TV.embedded) window.parent.postMessage({ wl: 'ready' }, '*');
})();
