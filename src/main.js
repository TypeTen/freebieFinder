import './styles.css';

const $ = (sel) => document.querySelector(sel);
const API_URL = `${import.meta.env.BASE_URL}api/freebies`;
const PREFS_URL = `${import.meta.env.BASE_URL}api/preferences`;

const STORE_COLORS = {
  'Epic Games': '#e7e7e7',
  Steam: '#66c0f4',
  GOG: '#b05cd6',
  Twitch: '#9146ff',
  'itch.io': '#fa5c5c',
  IndieGala: '#e8443a',
  'Prime Gaming': '#00a8e1',
  Stove: '#ff7a00',
  Ubisoft: '#2f7bff',
  'Battle.net': '#148eff',
  EA: '#ff4747',
  'Meta Quest': '#4c8bf5',
  VR: '#4c8bf5',
  'DRM-Free': '#5ee6a8',
  Mobile: '#f5b74e',
  Console: '#c0c6d2',
};

const TABS = [
  { id: 'games', label: 'Free games', match: (i) => i.kind === 'game' && i.status === 'active' },
  { id: 'upcoming', label: 'Upcoming', match: (i) => i.status === 'upcoming' && i.kind !== 'drop' },
  { id: 'loot', label: 'Loot & DLC', match: (i) => i.kind === 'loot' && i.status === 'active' },
  { id: 'beta', label: 'Betas & playtests', match: (i) => i.kind === 'beta' },
  { id: 'drops', label: 'Twitch drops', match: (i) => i.kind === 'drop' },
];

// ---------- persisted state ----------
const store = {
  get(key, fallback) {
    try { return JSON.parse(localStorage.getItem(`ff.${key}`)) ?? fallback; } catch { return fallback; }
  },
  set(key, value) { localStorage.setItem(`ff.${key}`, JSON.stringify(value)); },
};

const prefs = store.get('prefs', { tab: 'games', sort: 'ending', hideClaimed: false });
const hashTab = location.hash.slice(1);
if (TABS.some((t) => t.id === hashTab)) prefs.tab = hashTab;
const claimed = new Set(store.get('claimed', []));
const storedSeen = store.get('seen', null);
const firstVisit = storedSeen === null;
const seen = new Set(storedSeen ?? []);
const newIds = new Set();

const state = { data: null, query: '' };

// Stores hidden on every tab. Kept in localStorage for everyone; for logged-in
// users the server copy (api/preferences) wins and changes are saved back to it.
const hidden = new Set(store.get('hiddenStores', []));
// Whether the local list is a copy of an account's saved list (vs. made while logged out).
let hiddenFromAccount = store.get('hiddenFromAccount', false);

const account = {
  status: 'unknown', // unknown | out | in | error
  user: null,
  authBaseUrl: 'https://23.zone',
  save: 'idle', // idle | saving | saved | error
};

// ---------- helpers ----------
const time = (s) => (s ? Date.parse(s) : NaN);
const worthNum = (w) => parseFloat(String(w ?? '').replace(/[^0-9.]/g, '')) || 0;

function duration(ms) {
  const m = Math.max(0, Math.round(ms / 60000));
  const d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mm = m % 60;
  if (d >= 2) return `${d}d ${h}h`;
  if (d === 1) return `1d ${h}h`;
  if (h) return `${h}h ${mm}m`;
  return `${mm}m`;
}

function ago(iso) {
  const mins = Math.round((Date.now() - time(iso)) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  return `${Math.round(mins / 60)} h ago`;
}

function timerFor(item) {
  const now = Date.now();
  if (item.status === 'upcoming' && item.startsAt) {
    return { text: `Starts in ${duration(time(item.startsAt) - now)}`, cls: '' };
  }
  if (item.endsAt) {
    const left = time(item.endsAt) - now;
    const date = new Date(item.endsAt).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    return {
      text: `Ends in ${duration(left)}`,
      title: `Ends ${date}`,
      cls: left < 864e5 ? 'urgent' : left < 3 * 864e5 ? 'soon' : '',
    };
  }
  if (item.endsText) return { text: item.endsText, cls: 'soon' };
  return { text: 'No end date listed', cls: '' };
}

function sortItems(items, tab) {
  const by = {
    ending: (a, b) => {
      const key = (i) => time(tab === 'upcoming' ? i.startsAt : i.endsAt);
      const ka = key(a), kb = key(b);
      return (Number.isNaN(ka) ? Infinity : ka) - (Number.isNaN(kb) ? Infinity : kb);
    },
    newest: (a, b) => (time(b.startsAt) || 0) - (time(a.startsAt) || 0),
    worth: (a, b) => worthNum(b.worth) - worthNum(a.worth),
    title: (a, b) => a.title.localeCompare(b.title),
  }[prefs.sort];
  // Unclaimed first, then the chosen order.
  return items.sort((a, b) => claimed.has(a.id) - claimed.has(b.id) || by(a, b));
}

function savePrefs() { store.set('prefs', prefs); }

// ---------- rendering ----------
function tabItems(tabId, { includeHidden = false } = {}) {
  const tab = TABS.find((t) => t.id === tabId);
  if (!state.data) return [];
  return state.data.items.filter((i) => tab.match(i) && (includeHidden || !hidden.has(i.store)));
}

function renderSummary() {
  const items = (state.data?.items ?? []).filter((i) => !hidden.has(i.store));
  const open = items.filter((i) => i.status === 'active' && !claimed.has(i.id));
  const games = open.filter((i) => i.kind === 'game');
  const soon = open.filter((i) => i.kind !== 'drop' && i.endsAt && time(i.endsAt) - Date.now() < 2 * 864e5);
  const stats = [
    { n: games.length, label: 'free games left to claim' },
    { n: soon.length, label: 'ending in the next 48h', cls: soon.length ? 'hot' : '' },
    { n: newIds.size, label: firstVisit ? 'new since last visit (first visit)' : 'new since last visit', cls: newIds.size ? 'new' : '' },
    {
      n: state.data?.sources.find((s) => s.id === 'twitch')?.count === 0 &&
        !state.data.sources.find((s) => s.id === 'twitch').ok ? '?' : items.filter((i) => i.kind === 'drop').length,
      label: 'games with Twitch drops',
    },
  ];
  $('#summary').replaceChildren(...stats.map((s) => {
    const el = document.createElement('div');
    el.className = `stat ${s.cls ?? ''}`;
    el.innerHTML = '<b></b><span></span>';
    el.querySelector('b').textContent = s.n;
    el.querySelector('span').textContent = s.label;
    return el;
  }));
}

function renderTabs() {
  $('#tabs').replaceChildren(...TABS.map((t) => {
    const items = tabItems(t.id);
    const fresh = items.filter((i) => newIds.has(i.id)).length;
    const btn = document.createElement('button');
    btn.className = 'tab';
    btn.type = 'button';
    btn.role = 'tab';
    btn.setAttribute('aria-selected', String(prefs.tab === t.id));
    btn.append(t.label);
    const count = document.createElement('span');
    count.className = 'count';
    count.textContent = items.filter((i) => !claimed.has(i.id)).length;
    btn.append(count);
    if (fresh) {
      const dot = document.createElement('span');
      dot.className = 'dot';
      dot.textContent = `${fresh} new`;
      btn.append(dot);
    }
    btn.onclick = () => {
      prefs.tab = t.id;
      savePrefs();
      history.replaceState(null, '', `#${t.id}`);
      render();
    };
    return btn;
  }));
}

function renderStoreChips(items) {
  const counts = new Map();
  for (const i of items) counts.set(i.store, (counts.get(i.store) ?? 0) + 1);
  const stores = [...counts].sort((a, b) => b[1] - a[1]);
  const anyHidden = stores.some(([name]) => hidden.has(name));
  const box = $('#stores');
  if (stores.length < 2 && !anyHidden) {
    box.replaceChildren();
    return;
  }

  const chips = stores.map(([name, n]) => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'chip';
    chip.style.setProperty('--c', STORE_COLORS[name] ?? '#8b93a3');
    chip.setAttribute('aria-pressed', String(!hidden.has(name)));
    chip.title = hidden.has(name) ? `Show ${name}` : `Hide ${name}`;
    chip.innerHTML = '<i></i>';
    chip.append(`${name} `);
    const c = document.createElement('span');
    c.className = 'muted';
    c.textContent = n;
    chip.append(c);
    chip.onclick = () => {
      hidden.has(name) ? hidden.delete(name) : hidden.add(name);
      hiddenChanged();
    };
    return chip;
  });

  const bulk = (label, fn) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip-action';
    b.textContent = label;
    b.onclick = () => { fn(); hiddenChanged(); };
    return b;
  };
  const actions = [];
  if (anyHidden) actions.push(bulk('Show all', () => stores.forEach(([name]) => hidden.delete(name))));
  if (stores.some(([name]) => !hidden.has(name))) {
    actions.push(bulk('Hide all', () => stores.forEach(([name]) => hidden.add(name))));
  }

  const status = document.createElement('span');
  status.className = 'save-status';
  renderSaveStatus(status);

  box.replaceChildren(...chips, ...actions, status);
}

/** "Saved to your account" / "Saving…" / "Log in to save" next to the store chips. */
function renderSaveStatus(el) {
  el.replaceChildren();
  if (account.status === 'in') {
    const text = {
      idle: 'Hidden stores are saved to your account',
      saving: 'Saving…',
      saved: '✓ Saved to your account',
      error: "Couldn't save. Your changes are kept on this device for now.",
    }[account.save];
    el.textContent = text;
    el.classList.toggle('error', account.save === 'error');
    if (account.save === 'error') {
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.className = 'chip-action';
      retry.textContent = 'Retry';
      retry.onclick = () => saveHidden();
      el.append(' ', retry);
    }
  } else if (account.status === 'out') {
    el.append('Hidden stores are only remembered on this device. ');
    const a = document.createElement('a');
    a.href = authLink('login');
    a.textContent = 'Log in to save';
    el.append(a);
  } else if (account.status === 'error') {
    el.textContent = "Couldn't reach your account. Changes are kept on this device.";
  }
}

function authLink(action) {
  return `${account.authBaseUrl}/${action}?redirect=${encodeURIComponent(window.location.href)}`;
}

function renderAccount() {
  const el = $('#account');
  el.replaceChildren();
  if (account.status === 'in') {
    const who = document.createElement('span');
    who.className = 'muted';
    who.textContent = `Signed in as ${account.user?.name || 'you'}`;
    const out = document.createElement('a');
    out.href = authLink('logout');
    out.textContent = 'Log out';
    el.append(who, ' · ', out);
  } else if (account.status === 'out' || account.status === 'error') {
    const login = document.createElement('a');
    login.className = 'btn';
    login.href = authLink('login');
    login.textContent = 'Log in to save';
    el.append(login);
  }
}

function buildCard(item) {
  const node = $('#card-tpl').content.firstElementChild.cloneNode(true);
  const isClaimed = claimed.has(item.id);
  node.classList.toggle('drop', item.kind === 'drop');
  node.classList.toggle('is-claimed', isClaimed);

  const thumb = node.querySelector('.thumb');
  thumb.href = item.url;
  const img = thumb.querySelector('img');
  thumb.dataset.initial = item.title.trim()[0]?.toUpperCase() ?? '?';
  if (item.image) {
    img.src = item.image;
    img.onerror = () => { img.remove(); thumb.classList.add('placeholder'); };
  } else {
    img.remove();
    thumb.classList.add('placeholder');
  }
  const pill = thumb.querySelector('.store-pill');
  pill.textContent = item.store;
  pill.style.setProperty('--c', STORE_COLORS[item.store] ?? '#8b93a3');
  thumb.querySelector('.badge-new').hidden = !newIds.has(item.id);

  const titleLink = node.querySelector('.title a');
  titleLink.href = item.url;
  titleLink.textContent = item.title;

  const price = node.querySelector('.price');
  if (item.kind === 'drop') {
    price.textContent = item.publisher ?? '';
  } else if (item.worth) {
    price.innerHTML = '<s></s><strong>Free</strong>';
    price.querySelector('s').textContent = item.worth;
  } else {
    price.innerHTML = '<strong>Free</strong>';
  }

  const t = timerFor(item);
  const timer = node.querySelector('.timer');
  timer.textContent = t.text;
  timer.className = `timer ${t.cls}`;
  if (t.title) timer.title = t.title;

  const desc = node.querySelector('.desc');
  desc.textContent = item.kind === 'drop' ? '' : item.description ?? '';

  const rewards = node.querySelector('.rewards');
  if (item.kind === 'drop') {
    for (const r of item.rewards ?? []) {
      const li = document.createElement('li');
      if (r.image) {
        const ri = document.createElement('img');
        ri.src = r.image; ri.alt = ''; ri.loading = 'lazy';
        li.append(ri);
      }
      const name = document.createElement('span');
      name.textContent = r.name;
      const mins = document.createElement('span');
      mins.className = 'mins';
      mins.textContent = r.subs ? `${r.subs} sub${r.subs > 1 ? 's' : ''}` : r.minutes ? `${r.minutes >= 60 ? `${+(r.minutes / 60).toFixed(1)}h` : `${r.minutes}m`} watched` : '';
      li.append(name, mins);
      rewards.append(li);
    }
    if (item.restricted) {
      const note = document.createElement('div');
      note.className = 'note';
      note.textContent = 'Only on participating channels';
      rewards.after(note);
    }
  }

  const get = node.querySelector('.get');
  get.href = item.url;
  get.textContent = item.kind === 'drop' ? 'Watch on Twitch' : item.status === 'upcoming' ? 'View' : 'Get it';

  const claim = node.querySelector('.claim');
  claim.textContent = isClaimed ? '✓ Claimed' : item.kind === 'drop' ? 'Mark done' : 'Mark claimed';
  claim.classList.toggle('claimed', isClaimed);
  claim.onclick = () => {
    claimed.has(item.id) ? claimed.delete(item.id) : claimed.add(item.id);
    store.set('claimed', [...claimed]);
    render();
  };

  const more = node.querySelector('.more');
  if (item.kind === 'drop' && item.linkUrl) {
    more.hidden = false; more.href = item.linkUrl; more.textContent = 'Link account ↗';
  } else if (item.infoUrl) {
    more.hidden = false; more.href = item.infoUrl; more.textContent = 'How to claim ↗';
    if (item.instructions) more.title = item.instructions;
  }
  return node;
}

function renderSources() {
  const d = state.data;
  if (!d) return;
  $('#sources').replaceChildren(...d.sources.map((s) => {
    const el = document.createElement('span');
    el.className = `src ${s.ok ? '' : s.stale ? 'stale' : 'err'}`;
    el.innerHTML = '<i></i>';
    el.append(`${s.name}: ${s.ok ? `${s.count} found` : s.stale ? `using cached data (${s.error})` : `unavailable (${s.error})`}`);
    el.title = `Checked ${ago(s.fetchedAt)}`;
    return el;
  }));
  $('#updated').textContent = `Updated ${ago(d.generatedAt)} · region ${d.country}`;
}

function render() {
  renderSummary();
  renderTabs();
  renderAccount();
  const all = tabItems(prefs.tab, { includeHidden: true });
  const items = all.filter((i) => !hidden.has(i.store));
  renderStoreChips(all);

  const q = state.query.trim().toLowerCase();
  const visible = sortItems(items.filter((i) =>
    (!prefs.hideClaimed || !claimed.has(i.id)) &&
    (!q || i.title.toLowerCase().includes(q) || i.store.toLowerCase().includes(q)),
  ), prefs.tab);

  $('#grid').replaceChildren(...visible.map(buildCard));
  const empty = $('#empty');
  empty.hidden = visible.length > 0;
  empty.textContent = !state.data
    ? 'Loading freebies…'
    : all.length && !items.length
      ? 'Every store on this tab is hidden. Use the store buttons above to show some again.'
      : items.length
      ? 'Nothing matches your filters.'
      : 'Nothing here right now. Check back later!';
  renderSources();
}

// ---------- data ----------
async function load() {
  const btn = $('#refresh');
  btn.classList.add('loading');
  btn.disabled = true;
  try {
    const res = await fetch(API_URL);
    if (!res.ok) throw new Error(`Server returned ${res.status}`);
    state.data = await res.json();

    const ids = state.data.items.map((i) => i.id);
    if (!firstVisit) for (const id of ids) if (!seen.has(id)) newIds.add(id);
    for (const id of ids) seen.add(id);
    // Prune ids that no longer exist so storage doesn't grow forever, but only when
    // every source answered (a source being down shouldn't wipe its claimed state).
    if (state.data.sources.every((s) => s.ok)) {
      const live = new Set(ids);
      store.set('seen', ids);
      store.set('claimed', [...claimed].filter((id) => live.has(id)));
    } else {
      store.set('seen', [...seen]);
    }
  } catch (err) {
    $('#updated').textContent = `Couldn't load: ${err.message}`;
  } finally {
    btn.classList.remove('loading');
    btn.disabled = false;
    render();
  }
}

// ---------- account (23.zone login) ----------
function hiddenChanged() {
  store.set('hiddenStores', [...hidden]);
  render();
  if (account.status === 'in') scheduleSave();
}

let saveTimer;
function scheduleSave() {
  clearTimeout(saveTimer);
  account.save = 'saving';
  saveTimer = setTimeout(saveHidden, 600); // batch quick successive clicks
}

async function saveHidden() {
  clearTimeout(saveTimer);
  account.save = 'saving';
  render();
  try {
    const res = await fetch(PREFS_URL, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ hiddenStores: [...hidden] }),
    });
    if (res.status === 401) {
      // Logged out elsewhere: fall back to this device only.
      account.status = 'out';
      account.user = null;
      account.save = 'idle';
    } else if (!res.ok) {
      throw new Error(`Server returned ${res.status}`);
    } else {
      account.save = 'saved';
      hiddenFromAccount = true;
      store.set('hiddenFromAccount', true);
    }
  } catch (err) {
    console.warn('Saving hidden stores failed:', err);
    account.save = 'error';
  }
  render();
}

async function loadAccount() {
  try {
    const res = await fetch(PREFS_URL, { credentials: 'same-origin', cache: 'no-store' });
    const data = await res.json().catch(() => ({}));
    if (data.authBaseUrl) account.authBaseUrl = data.authBaseUrl;
    if (!res.ok) throw new Error(data.error || `Server returned ${res.status}`);

    if (!data.user) {
      account.status = 'out';
    } else {
      account.status = 'in';
      account.user = data.user;
      if (data.saved) {
        // The account's saved list wins over whatever this device had.
        hidden.clear();
        for (const s of data.hiddenStores) hidden.add(s);
        store.set('hiddenStores', [...hidden]);
        hiddenFromAccount = true;
        store.set('hiddenFromAccount', true);
      } else if (hidden.size && !hiddenFromAccount) {
        // First login: keep the choices made while logged out by saving them.
        await saveHidden();
      } else if (hiddenFromAccount) {
        // This device's list belongs to another account; start this one clean.
        hidden.clear();
        store.set('hiddenStores', []);
      }
    }
  } catch (err) {
    console.warn('Checking login failed:', err);
    account.status = 'error';
  }
  render();
}

// ---------- wiring ----------
$('#sort').value = prefs.sort;
$('#hideClaimed').checked = prefs.hideClaimed;
$('#sort').onchange = (e) => { prefs.sort = e.target.value; savePrefs(); render(); };
$('#hideClaimed').onchange = (e) => { prefs.hideClaimed = e.target.checked; savePrefs(); render(); };
$('#search').oninput = (e) => { state.query = e.target.value; render(); };
$('#refresh').onclick = () => load();

render();
load();
loadAccount();
setInterval(render, 60_000);            // keep countdowns ticking
setInterval(load, 30 * 60_000); // pick up new freebies
