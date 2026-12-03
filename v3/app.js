/* ============================ ХРАНИЛИЩЕ ============================ */
const APP_V = 12;
const KEY = 'starosta-o26-ist-sii-b';
const store = {
  async get(k) {
    if (window.storage) { try { const r = await window.storage.get(k); return r && r.value; } catch (_) {} }
    try { return localStorage.getItem(k); } catch (_) { return null; }
  },
  async set(k, v) {
    if (window.storage) { try { await window.storage.set(k, v); return; } catch (_) {} }
    try { localStorage.setItem(k, v); } catch (_) { toast('Память заполнена'); }
  },
  async remove(k) {
    if (window.storage && typeof window.storage.delete === 'function') await window.storage.delete(k);
    try { localStorage.removeItem(k); } catch (_) {}
  }
};

/* ============================ НАЧАЛЬНЫЕ ДАННЫЕ ============================ */
const NAMES = [];
const SUBJ = [
  'Языки программирования', 'Дискретная математика', 'Математический анализ',
  'Алгебра и геометрия', 'Информатика', 'Основы системного анализа'
];
const KINDS = ['лекция', 'практика', 'лаба', 'семинар', 'Лекции', 'Практические занятия', 'Лабораторные работы', 'Электронные лекции'];
const DOW = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота'];
const DOW_SHORT = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
const PAIR_SLOTS = {
  1: ['08:00', '09:35'], 2: ['09:45', '11:20'], 3: ['11:30', '13:05'], 4: ['13:20', '14:55'],
  5: ['15:05', '16:40'], 6: ['16:50', '18:25'], 7: ['18:40', '20:05'], 8: ['20:10', '21:35']
};

function fresh() {
  return {
    v: 1,
    group: '',
    students: NAMES.map((n, i) => ({ id: 's' + i, fio: n, phone: '', tg: '', note: '' })),
    teachers: [],
    subjects: SUBJ.map((n, i) => ({ id: 'p' + i, name: n, control: '', teacherId: '' })),
    lessons: [],
    att: {},
    works: [],
    subs: {},
    funds: [],
    pays: {},
    tpl: [],
    duty: { idx: 0, log: [] },
    schedule: {
      source: 'БГТУ', year: '2026-2027', semester: 1, form: 'Очное',
      faculty: 'Факультет информационных технологий', education: 'бакалавр',
      code: '09.03.02', profile: 'Системы искусственного интеллекта и обработка больших данных',
      group: '', week: 'odd', importedAt: ''
    },
    bgtuSkipped: {},
    limit: 3
  };
}

const BANNED_OBJ_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
function stripUnsafeKeys(val) {
  if (!val || typeof val !== 'object') return val;
  if (Array.isArray(val)) return val.map(stripUnsafeKeys);
  const out = {};
  for (const k of Object.keys(val)) {
    if (BANNED_OBJ_KEYS.has(k)) continue;
    out[k] = stripUnsafeKeys(val[k]);
  }
  return out;
}
function sanitizeJournalState(raw) {
  const base = fresh();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base;
  const src = stripUnsafeKeys(raw);
  if (typeof src.group === 'string') base.group = src.group;
  if (Number.isFinite(+src.limit) && +src.limit >= 1) base.limit = Math.min(100, Math.round(+src.limit));
  for (const k of ['students', 'teachers', 'subjects', 'lessons', 'works', 'funds', 'tpl']) {
    if (Array.isArray(src[k])) base[k] = src[k].filter(x => x && typeof x === 'object' && !Array.isArray(x));
  }
  for (const k of ['att', 'subs', 'pays']) {
    if (src[k] && typeof src[k] === 'object' && !Array.isArray(src[k])) base[k] = src[k];
  }
  if (src.duty && typeof src.duty === 'object' && !Array.isArray(src.duty)) {
    base.duty = { idx: Number.isInteger(src.duty.idx) ? src.duty.idx : 0, log: Array.isArray(src.duty.log) ? src.duty.log : [] };
  }
  if (src.schedule && typeof src.schedule === 'object' && !Array.isArray(src.schedule)) {
    base.schedule = Object.assign(base.schedule, src.schedule);
  }
  if (src.bgtuSkipped && typeof src.bgtuSkipped === 'object' && !Array.isArray(src.bgtuSkipped)) {
    base.bgtuSkipped = src.bgtuSkipped;
  }
  return base;
}
window.sanitizeJournalState = sanitizeJournalState;

let S = fresh();
let tab = 'pairs', view = null, ctx = {};
let todayMode = 'day'; // 'day' | 'week'
let weekFilter = 'auto'; // 'auto' | 'odd' | 'even' | 'both'
let curDate = todayISO();

/* ============================ УТИЛИТЫ ============================ */
const $ = id => document.getElementById(id);
const uid = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
const cssEsc = v => (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') ? CSS.escape(String(v)) : String(v).replace(/[^a-zA-Z0-9_-]/g, '\\$&');
function safeTeacherUrl(raw) {
  try {
    const u = new URL(String(raw || ''));
    return (u.protocol === 'https:' || u.protocol === 'http:') ? u.href : '';
  } catch { return ''; }
}
function todayISO() { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); }
function validISO(iso) { return /^\d{4}-\d{2}-\d{2}$/.test(String(iso || '')) && Number.isFinite(Date.parse(iso + 'T12:00:00Z')); }
function fmtDate(iso) {
  const s = String(iso || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const [y, m, d] = s.split('-');
  return `${d}.${m}.${y}`;
}
function dowOf(iso) { return new Date(iso + 'T12:00:00Z').getUTCDay(); }
function isoDowOf(iso) { return dowOf(iso) || 7; }
function addDaysISO(iso, delta) { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + delta); return d.toISOString().slice(0, 10); }
function mondayOfISO(iso) { const dw = dowOf(iso); const diff = dw === 0 ? -6 : 1 - dw; return addDaysISO(iso, diff); }
function subjName(id) { const s = S.subjects.find(x => x.id === id); return s ? s.name : 'без предмета'; }
function teachName(id) { const t = S.teachers.find(x => x.id === id); return t ? t.fio : ''; }
function stud(id) { return S.students.find(x => x.id === id); }
function plural(n, a, b, c) { const m = Math.abs(n) % 100, k = m % 10; return n + ' ' + (m > 10 && m < 20 ? c : k > 1 && k < 5 ? b : k === 1 ? a : c); }
function surname(fio) { return String(fio).trim().split(/\s+/)[0] || ''; }
function initials(fio) { const p = String(fio).trim().split(/\s+/); return p[0] + (p[1] ? ' ' + p[1][0] + '.' : '') + (p[2] ? p[2][0] + '.' : ''); }
function norm(s) { return String(s).toLowerCase().replace(/ё/g, 'е').replace(/[^a-zа-я]/g, ''); }
function lev(a, b) {
  const m = a.length, n = b.length; if (!m) return n; if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, i) => i), cur = new Array(n + 1);
  for (let i = 1; i <= m; i++) {
    cur[0] = i;
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    [prev, cur] = [cur, prev];
  }
  return prev[n];
}
function matchStudent(fio) {
  const q = norm(surname(fio));
  if (!q) return null;
  const exact = S.students.find(s => norm(surname(s.fio)) === q);
  if (exact) return exact;
  let best = null, bd = 99;
  S.students.forEach(s => { const d = lev(q, norm(surname(s.fio))); if (d < bd) { bd = d; best = s; } });
  return bd <= 2 ? best : null;
}

const THEME_KEY = 'starosta-v3-theme';
const VALID_THEMES = ['light', 'dark', 'oled'];
function resolveSystemTheme() {
  return (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light';
}
function currentTheme() {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (VALID_THEMES.includes(saved)) return saved;
  } catch {}
  return resolveSystemTheme();
}
function applyTheme(mode, persist = false) {
  const next = VALID_THEMES.includes(mode) ? mode : resolveSystemTheme();
  window.__v3Theme = next;
  if (document.documentElement) document.documentElement.dataset.theme = next;
  if (persist) { try { localStorage.setItem(THEME_KEY, next); } catch {} }
  const color = next === 'oled' ? '#000000' : next === 'dark' ? '#0b0c0e' : '#f4f5f7';
  const metas = document.querySelectorAll ? document.querySelectorAll('meta[name="theme-color"]') : [];
  if (metas.length) metas.forEach(m => m.setAttribute('content', color));
}
applyTheme(currentTheme(), false);

const prefersReducedMotion = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
function pulseClass(el, cls, fallbackMs = 420) {
  if (!el || prefersReducedMotion()) return;
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
  const clear = () => el.classList.remove(cls);
  el.addEventListener('animationend', clear, { once: true });
  setTimeout(clear, fallbackMs);
}
function flipFromRect(el, prevRect, duration = 220) {
  if (!el || !prevRect || prefersReducedMotion() || typeof el.animate !== 'function') return;
  const nextRect = el.getBoundingClientRect();
  const dx = prevRect.left - nextRect.left;
  const dy = prevRect.top - nextRect.top;
  const sx = nextRect.width ? prevRect.width / nextRect.width : 1;
  if (Math.abs(dx) < 1 && Math.abs(dy) < 1 && Math.abs(sx - 1) < 0.02) return;
  el.animate([
    { transform: `translate(${dx}px, ${dy}px) scaleX(${sx})` },
    { transform: 'translate(0, 0) scaleX(1)' }
  ], { duration, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
}

let _t;
function toast(m) {
  const t = $('toast');
  if (!t) return;
  const wasShown = t.classList.contains('show');
  t.textContent = m;
  t.classList.add('show');
  if (wasShown) pulseClass(t, 'bump', 240);
  clearTimeout(_t);
  _t = setTimeout(() => t.classList.remove('show'), 2400);
}
let _sv;
function save() {
  if (window.cloudSave) window.cloudSave();
  else { clearTimeout(_sv); _sv = setTimeout(() => store.set(KEY, JSON.stringify(S)), 120); }
}
function copy(txt, msg) {
  const ok = () => toast(msg || 'Скопировано');
  if (navigator.clipboard) navigator.clipboard.writeText(txt).then(ok, () => askText('Скопируй вручную:', txt));
  else askText('Скопируй вручную:', txt);
}

/* ============================ ИКОНКИ (INLINE SVG) ============================ */
const ICONS = {
  edit: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4.2L19.3 8.9a2.1 2.1 0 0 0-3-3L5.2 17 4 20z"/><path d="M14.5 7.5l2 2"/></svg>',
  trash: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M9.5 7V5.5A1.5 1.5 0 0 1 11 4h2a1.5 1.5 0 0 1 1.5 1.5V7M7 7l1 12.2A1.8 1.8 0 0 0 9.8 21h4.4A1.8 1.8 0 0 0 16 19.2L17 7"/></svg>',
  back: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>',
  prev: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>',
  next: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18l6-6-6-6"/></svg>',
  plus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
  copy: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
  search: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="8"/><path d="M21 21l-4.35-4.35"/></svg>',
  note: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M16 13H8M16 17H8"/></svg>',
  cal: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="3"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>',
  refresh: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M23 4v6h-6"/><path d="M1 20v-6h6"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/></svg>',
  key: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4"/></svg>',
  alert: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>'
};
const icon = n => ICONS[n] || '';
let scheduleLoading = false;

/* ============================ РОЛИ И НАВИГАЦИЯ ============================ */
const isSession = () => !!(window.cloudHasSession && window.cloudHasSession());
const isEditor = () => !!(window.cloudCanEdit && window.cloudCanEdit());
const isDesktopSplit = () => window.innerWidth >= 900;

const NAV_SVGS = {
  pairs: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="3"/><path d="M16 2v4M8 2v4M3 10h18"/><path d="M8 14h.01M12 14h.01M16 14h.01"/></svg>',
  semester: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>',
  works: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>',
  money: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/></svg>',
  group: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
  more: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/><circle cx="5" cy="12" r="1.3"/></svg>'
};

const NAV_TABS = {
  reader: [
    { id: 'pairs', label: 'Сегодня', icon: NAV_SVGS.pairs },
    { id: 'semester', label: 'Семестр', icon: NAV_SVGS.semester },
    { id: 'more', label: 'Ещё', icon: NAV_SVGS.more }
  ],
  editor: [
    { id: 'pairs', label: 'Сегодня', icon: NAV_SVGS.pairs },
    { id: 'works', label: 'Сдачи', icon: NAV_SVGS.works },
    { id: 'money', label: 'Деньги', icon: NAV_SVGS.money },
    { id: 'group', label: 'Группа', icon: NAV_SVGS.group },
    { id: 'more', label: 'Ещё', icon: NAV_SVGS.more }
  ]
};

function syncPillMarkup() {
  const st = window.cloudSyncState?.() || { kind: 'guest', label: 'Войти', detail: '' };
  const act = st.kind === 'guest' ? 'cloudlogin' : st.kind === 'conflict' ? 'cloudconflict' : 'cloudtools';
  const lead = st.kind === 'guest' ? icon('key') : st.kind === 'conflict' ? icon('alert') : '<span class="dot" aria-hidden="true"></span>';
  const sig = `${st.kind}|${st.label}|${st.detail}`;
  return `<button type="button" class="sync-pill ${esc(st.kind)}" data-cloud-pill data-sync-sig="${esc(sig)}" data-act="${act}" title="${esc(st.detail)}">${lead}<span>${esc(st.label)}</span></button>`;
}

window.updateCloudPills = () => {
  const st = window.cloudSyncState?.() || { kind: 'guest', label: 'Войти', detail: '' };
  const act = st.kind === 'guest' ? 'cloudlogin' : st.kind === 'conflict' ? 'cloudconflict' : 'cloudtools';
  const lead = st.kind === 'guest' ? icon('key') : st.kind === 'conflict' ? icon('alert') : '<span class="dot" aria-hidden="true"></span>';
  const sig = `${st.kind}|${st.label}|${st.detail}`;
  document.querySelectorAll('[data-cloud-pill]').forEach(el => {
    if (el.dataset.syncSig === sig) return;
    el.dataset.syncSig = sig;
    el.className = 'sync-pill ' + st.kind;
    el.dataset.act = act;
    el.title = st.detail || '';
    el.innerHTML = `${lead}<span>${esc(st.label)}</span>`;
  });
  const brandSub = document.querySelector('#nav .rail-brand span');
  const nextGroup = S.group || 'Журнал БГТУ';
  if (brandSub && brandSub.textContent !== nextGroup) brandSub.textContent = nextGroup;
};

let navSig = '';
function renderNav() {
  const nav = $('nav'); if (!nav) return;
  const role = isSession() ? 'editor' : 'reader';
  const tabs = NAV_TABS[role];
  const sig = role + ':' + tabs.map(t => t.id).join(',');
  if (sig !== navSig) {
    navSig = sig;
    nav.innerHTML = `<div class="rail-brand"><b>Староста</b><span>${esc(S.group || 'Журнал БГТУ')}</span></div>`
      + `<div class="nav-links">${tabs.map(t => `<button type="button" data-tab="${t.id}"><i>${t.icon}</i><span>${t.label}</span></button>`).join('')}</div>`
      + `<div class="rail-footer">${syncPillMarkup()}</div>`;
  }
  const activeId = tabs.some(t => t.id === tab) ? tab : (tab === 'semester' ? 'more' : 'pairs');
  nav.querySelectorAll('button[data-tab]').forEach(b => {
    const on = b.dataset.tab === activeId;
    b.classList.toggle('on', on);
    if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
}

/* ============================ ПОДСЧЁТЫ ============================ */
function lessonsOn(date) { return S.lessons.filter(l => l.date === date).sort((a, b) => a.pair - b.pair); }
function attOf(lid) { S.att[lid] = S.att[lid] || {}; return S.att[lid]; }
function subsOf(wid) { S.subs[wid] = S.subs[wid] || {}; return S.subs[wid]; }
function paysOf(fid) { S.pays[fid] = S.pays[fid] || {}; return S.pays[fid]; }
function missCount(sid, subjectId) {
  let n = 0, u = 0;
  S.lessons.forEach(l => {
    if (subjectId && l.subjectId !== subjectId) return;
    const v = (S.att[l.id] || {})[sid];
    if (v === 'n') n++; else if (v === 'u') u++;
  });
  return { n, u };
}
function debtWorks(sid) {
  return S.works.filter(w => { const c = (S.subs[w.id] || {})[sid]; return !c || c.s !== 'y'; });
}
function fundDebt(sid) {
  let d = 0;
  S.funds.forEach(f => { const p = (S.pays[f.id] || {})[sid] || 0; if (p < (f.per || 0)) d += (f.per || 0) - p; });
  return d;
}

function lessonTimes(lesson) {
  const m = String(lesson.time || '').match(/(\d{1,2}:\d{2})\s*[-–—]\s*(\d{1,2}:\d{2})/);
  if (m) return { start: m[1].padStart(5, '0'), end: m[2].padStart(5, '0') };
  const s = String(lesson.time || '').match(/(\d{1,2}:\d{2})/);
  if (s) return { start: s[1].padStart(5, '0'), end: '' };
  const slot = PAIR_SLOTS[lesson.pair];
  return slot ? { start: slot[0], end: slot[1] } : { start: '№' + (lesson.pair || '?'), end: '' };
}

function roomPillHtml(roomRaw, subj = '') {
  const room = String(roomRaw || '').trim();
  if (/^Физическая культура/i.test(subj)) {
    const label = room || 'Спортзал';
    return `<a class="room-pill" href="https://yandex.ru/maps/org/dom_sporta_bgtu/16992735690/" target="_blank" rel="noopener noreferrer">${esc(label)} ↗</a>`;
  }
  if (!room) return '';
  const building = room === 'ауд.Д' ? 3 : /^\d{2}$/.test(room) ? 1 : /^[АA]\d{3}$/i.test(room) ? 3 : /^[БB]\d{3}$/i.test(room) ? 4 : /^\d{3}$/.test(room) ? 2 : null;
  const maps = { 1: 'CTt2u8jQ', 2: 'CTt2uLzr', 3: 'CTt2uTpr', 4: 'CTt2u-zk' };
  if (building) {
    return `<a class="room-pill" href="https://yandex.ru/maps/-/${maps[building]}" target="_blank" rel="noopener noreferrer" title="${building} корпус БГТУ">${esc(room)} ↗</a>`;
  }
  return `<span class="room-pill">${esc(room)}</span>`;
}

function lessonRoomRightHtml(lesson) {
  return roomPillHtml(lesson.room, subjName(lesson.subjectId));
}

/* ============================ РЕНДЕР ============================ */
let curriculum = [];
let _prevRoute = null;
let _dayStripRange = null;
const ROUTE_ANIM_CLASSES = ['v3-enter-tab', 'v3-enter-forward', 'v3-enter-back'];
function render() {
  renderNav();
  const app = $('app');
  if (!app) return;

  // Capture FLIP origin rects & continuous daystrip scroll state before DOM update
  const prevSegEl = app.querySelector('.seg button.on');
  const prevSegRect = prevSegEl ? prevSegEl.getBoundingClientRect() : null;
  const prevDayEl = app.querySelector('.daypill.on');
  const prevDayRect = prevDayEl ? prevDayEl.getBoundingClientRect() : null;
  const prevStrip = $('daystrip');
  const prevStripState = prevStrip
    ? { scrollLeft: prevStrip.scrollLeft, start: prevStrip.dataset.start || '', end: prevStrip.dataset.end || '' }
    : null;

  const splitActive = view === null && tab === 'pairs' && todayMode === 'day' && isEditor() && isDesktopSplit();
  const effectiveWeek = weekFilter === 'auto' ? (window.innerWidth >= 700 ? 'both' : bgtuCurrentWeekForDate(todayISO())) : weekFilter;
  const isMatrixScreen = view === 'bgtu' || (view === null && tab === 'pairs' && todayMode === 'week' && effectiveWeek === 'both');
  const screen = isMatrixScreen ? 'bgtu' : splitActive ? 'pairs-split' : (view || tab);

  let html = '';
  if (view === 'att') html = viewAtt();
  else if (view === 'work') html = viewWork();
  else if (view === 'fund') html = viewFund();
  else if (view === 'student') html = viewStudent();
  else if (view === 'import') html = viewImport();
  else if (view === 'dir') html = viewDir();
  else if (view === 'tpl') html = viewTpl();
  else if (view === 'bgtu') html = viewBGTU();
  else if (view === 'tsched') html = viewTeacherSchedule();
  else if (tab === 'pairs') html = viewPairs();
  else if (tab === 'works') html = viewWorks();
  else if (tab === 'money') html = viewMoney();
  else if (tab === 'group') html = viewGroup();
  else if (tab === 'semester') html = viewSemester();
  else if (tab === 'more') html = viewMore();

  if (document.body.dataset.screen !== screen) document.body.dataset.screen = screen;
  app.innerHTML = html;

  const prev = _prevRoute;
  const next = { tab, view, todayMode, weekFilter, curDate, theme: window.__v3Theme || 'dark' };
  _prevRoute = next;
  const dateChanged = !!(prev && prev.curDate !== next.curDate);

  // Restore & wire continuous day ribbon before FLIP/transitions
  mountDayStrip(prevStripState, dateChanged);

  // Apply spatially meaningful transitions only when navigation state changes
  if (prev && !prefersReducedMotion()) {
    ROUTE_ANIM_CLASSES.forEach(c => app.classList.remove(c));
    if (!prev.view && next.view) {
      pulseClass(app, 'v3-enter-forward', 260);
    } else if (prev.view && !next.view) {
      pulseClass(app, 'v3-enter-back', 240);
    } else if (prev.tab !== next.tab || prev.view !== next.view) {
      pulseClass(app, 'v3-enter-tab', 240);
    } else if (next.tab === 'pairs' && !next.view && prev.todayMode === 'day' && next.todayMode === 'day' && dateChanged) {
      const stage = app.querySelector('[data-day-stage]');
      if (stage) pulseClass(stage, next.curDate > prev.curDate ? 'v3-enter-day-next' : 'v3-enter-day-prev', 240);
      if (prevDayRect && prevStripState && $('daystrip')?.dataset.start === prevStripState.start) {
        flipFromRect(app.querySelector('.daypill.on'), prevDayRect, 210);
      }
    } else if (prev.todayMode !== next.todayMode || prev.weekFilter !== next.weekFilter) {
      const stage = app.querySelector('[data-day-stage]') || app.querySelector('.bwframe') || app.querySelector('.bwscroll') || app.querySelector('.week-day-card');
      if (stage) pulseClass(stage, 'v3-enter-pane', 240);
    }
    if (prevSegRect && (prev.todayMode !== next.todayMode || prev.weekFilter !== next.weekFilter || prev.theme !== next.theme)) {
      flipFromRect(app.querySelector('.seg button.on'), prevSegRect, 220);
    }
  }
}

function topbar(title, sub, segmented) {
  return `<header class="topbar">
    <div class="topbar-row">
      <div style="min-width:0;flex:1">
        <h1 class="topbar-title">${esc(title)}</h1>
        ${sub ? `<div class="topbar-sub">${esc(sub)}</div>` : ''}
      </div>
      ${syncPillMarkup()}
    </div>
    ${segmented || ''}
  </header>`;
}

function subheadBack(title, meta, rightActions = '') {
  return `<div class="subhead-top">
    <button type="button" class="iconbtn" data-act="back" aria-label="Назад">${icon('back')}</button>
    <div class="subhead-info">
      <h1 class="subhead-title">${esc(title)}</h1>
      ${meta ? `<div class="subhead-meta">${meta}</div>` : ''}
    </div>
    ${rightActions}
  </div>`;
}

/* ---------- СЕГОДНЯ: ДЕНЬ И НЕДЕЛЯ ---------- */
function renderLessonRow(l, editable, selectedId, clickable = editable) {
  const tm = lessonTimes(l);
  const a = S.att[l.id] || {};
  let ln = 0, lu = 0;
  if (S.students.length) {
    S.students.forEach(s => { const v = a[s.id]; if (v === 'n') ln++; else if (v === 'u') lu++; });
  } else {
    Object.values(a).forEach(v => { if (v === 'n') ln++; else if (v === 'u') lu++; });
  }
  const who = l.teacherId ? formatTeacherName(teachName(l.teacherId)) : '';
  const metaParts = [esc(l.kind || ''), l.subgroup ? `<span class="chip accent">${esc(l.subgroup)}</span>` : ''].filter(Boolean);
  const chipsHtml = clickable
    ? `<div class="chips-inline" data-lesson-chips="${esc(l.id)}">
        ${ln ? `<span class="chip bad">${ln} Н</span>` : ''}
        ${lu ? `<span class="chip warn">${lu} У</span>` : ''}
        ${!ln && !lu ? `<span class="chip">Отм. ›</span>` : ''}
      </div>`
    : '';
  const centerBody = `
    <span class="l-time tnum" aria-hidden="true">
      <span class="l-pair">${esc(l.pair)} пара</span>
      <span class="l-start">${esc(tm.start)}</span>
      ${tm.end ? `<span class="l-end">${esc(tm.end)}</span>` : ''}
    </span>
    <span class="l-body">
      <span class="l-subj">${esc(subjName(l.subjectId))}</span>
      ${metaParts.length ? `<span class="l-meta">${metaParts.join('')}</span>` : ''}
      ${who ? `<span class="l-teacher">${esc(who)}</span>` : ''}
    </span>`;

  const roomHtml = lessonRoomRightHtml(l);
  const selCls = selectedId && selectedId === l.id ? ' is-selected' : '';

  if (clickable) {
    return `<li class="lesson-li${selCls}" data-lesson-id="${esc(l.id)}">
      <button type="button" class="lesson-main" data-act="openatt" data-id="${esc(l.id)}">${centerBody}</button>
      <div class="l-right" style="padding:10px 14px 10px 4px" data-act="openatt" data-id="${esc(l.id)}">
        ${roomHtml}
        ${chipsHtml}
      </div>
    </li>`;
  }
  return `<li class="lesson-li" data-lesson-id="${esc(l.id)}">
    <div class="lesson-main">${centerBody}</div>
    <div class="l-right" style="padding:10px 14px 10px 4px">${roomHtml}</div>
  </li>`;
}

function dayLessonCount(iso) {
  const saved = lessonsOn(iso).length;
  if (saved) return saved;
  const dw = isoDowOf(iso);
  return bgtuTpls(bgtuCurrentWeekForDate(iso)).filter(t => t.dow === dw).length;
}

function renderDayPillHtml(iso, today) {
  const cnt = dayLessonCount(iso);
  const isSel = iso === curDate;
  const isTod = iso === today;
  const dayNum = iso.slice(8, 10).replace(/^0/, '');
  const dw = dowOf(iso);
  const dots = cnt ? Array.from({ length: Math.min(4, cnt) }, () => '<i></i>').join('') : '';
  const cls = `daypill${isSel ? ' on' : ''}${isTod ? ' is-today' : ''}${dw === 1 ? ' is-week-start' : ''}${dw === 0 ? ' is-sun' : ''}`;
  return `<button type="button" class="${cls}" data-act="pickday" data-date="${iso}" aria-pressed="${isSel}" aria-label="${DOW[dw]}, ${fmtDate(iso)}">
    <span class="dw">${DOW_SHORT[dw]}</span>
    <span class="dd tnum">${dayNum}</span>
    <span class="dots" aria-hidden="true">${dots}</span>
  </button>`;
}

function daysBetweenISO(a, b) {
  return Math.round((new Date(b + 'T12:00:00Z') - new Date(a + 'T12:00:00Z')) / 86400000);
}

function mountDayStrip(prevState, smoothCenter) {
  const strip = $('daystrip');
  if (!strip) return;
  const active = strip.querySelector('.daypill.on');
  const centerTarget = el => Math.max(0, el.offsetLeft + el.offsetWidth / 2 - strip.clientWidth / 2);

  if (prevState && prevState.start === strip.dataset.start) {
    strip.scrollLeft = prevState.scrollLeft;
    if (active && smoothCenter) {
      const target = centerTarget(active);
      if (typeof strip.scrollTo === 'function') {
        strip.scrollTo({ left: target, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
      } else {
        strip.scrollLeft = target;
      }
    }
  } else if (active) {
    strip.scrollLeft = centerTarget(active);
  }

  // Continuously extend the day ribbon when swiping near either edge (up to ±180 days)
  const today = todayISO();
  const minLimit = addDaysISO(today, -180);
  const maxLimit = addDaysISO(today, 180);
  let extending = false;
  strip.addEventListener('scroll', () => {
    if (extending) return;
    if (strip.scrollLeft < 180 && strip.dataset.start > minLimit) {
      extending = true;
      const oldStart = strip.dataset.start;
      const newStart = addDaysISO(oldStart, -14);
      const clampedStart = newStart < minLimit ? minLimit : newStart;
      const n = daysBetweenISO(clampedStart, oldStart);
      if (n > 0) {
        const frag = Array.from({ length: n }, (_, i) => renderDayPillHtml(addDaysISO(clampedStart, i), today)).join('');
        const prevW = strip.scrollWidth;
        strip.insertAdjacentHTML('afterbegin', frag);
        strip.scrollLeft += strip.scrollWidth - prevW;
        strip.dataset.start = clampedStart;
        _dayStripRange = { start: clampedStart, end: strip.dataset.end };
      }
      extending = false;
    } else if (strip.scrollLeft + strip.clientWidth > strip.scrollWidth - 180 && strip.dataset.end < maxLimit) {
      extending = true;
      const oldEnd = strip.dataset.end;
      const newEnd = addDaysISO(oldEnd, 14);
      const clampedEnd = newEnd > maxLimit ? maxLimit : newEnd;
      const n = daysBetweenISO(oldEnd, clampedEnd);
      if (n > 0) {
        const frag = Array.from({ length: n }, (_, i) => renderDayPillHtml(addDaysISO(oldEnd, i + 1), today)).join('');
        strip.insertAdjacentHTML('beforeend', frag);
        strip.dataset.end = clampedEnd;
        _dayStripRange = { start: strip.dataset.start, end: clampedEnd };
      }
      extending = false;
    }
  }, { passive: true });

  // Allow mouse wheel scrolling on the continuous ribbon on desktop
  strip.addEventListener('wheel', e => {
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      strip.scrollLeft += e.deltaY;
      e.preventDefault();
    }
  }, { passive: false });
}

function viewPairs() {
  const seg = `<div class="seg" role="tablist" aria-label="Вид расписания">
    <button type="button" role="tab" aria-selected="${todayMode === 'day'}" class="${todayMode === 'day' ? 'on' : ''}" data-act="settodaymode" data-v="day">День</button>
    <button type="button" role="tab" aria-selected="${todayMode === 'week'}" class="${todayMode === 'week' ? 'on' : ''}" data-act="settodaymode" data-v="week">Неделя</button>
  </div>`;

  let h = topbar(S.group || 'Сегодня', '', seg);

  if (todayMode === 'week') {
    return h + renderWeekSection(false);
  }

  ensureBGTULessonsForDate(curDate);
  const ls = lessonsOn(curDate);
  const d = dowOf(curDate);
  const today = todayISO();
  const session = isSession();
  const editable = isEditor();
  const mon = mondayOfISO(curDate);

  // Continuous multi-week day ribbon (reuse active window while curDate stays comfortably inside)
  if (!_dayStripRange || daysBetweenISO(_dayStripRange.start, curDate) < 7 || daysBetweenISO(curDate, _dayStripRange.end) < 7) {
    _dayStripRange = { start: addDaysISO(mon, -21), end: addDaysISO(mon, 27) };
  }
  const totalDays = daysBetweenISO(_dayStripRange.start, _dayStripRange.end) + 1;
  const stripHtml = Array.from({ length: totalDays }, (_, i) => renderDayPillHtml(addDaysISO(_dayStripRange.start, i), today)).join('');

  const weekLbl = `${bgtuWeekLabel(bgtuCurrentWeekForDate(curDate))} неделя · ${ls.length ? plural(ls.length, 'пара', 'пары', 'пар') : 'пар нет'}`;
  const dayNav = `
    <div class="daystrip-wrap">
      <button type="button" class="day-nav-btn" data-act="dshift" data-v="-7" aria-label="Предыдущая неделя">${icon('prev')}</button>
      <div class="daystrip-shell">
        <div class="daystrip" id="daystrip" data-start="${_dayStripRange.start}" data-end="${_dayStripRange.end}" role="region" aria-label="Лента дней">${stripHtml}</div>
      </div>
      <button type="button" class="day-nav-btn" data-act="dshift" data-v="7" aria-label="Следующая неделя">${icon('next')}</button>
    </div>
    <div class="daymeta">
      <div class="daymeta-left">
        <div class="daymeta-date">${DOW[d][0].toUpperCase() + DOW[d].slice(1)}, ${fmtDate(curDate)}</div>
        <div class="daymeta-sub">${esc(weekLbl)}</div>
      </div>
      <div class="daymeta-right">
        ${curDate !== today ? `<button type="button" class="btn sm ghost" data-act="today">Сегодня</button>` : `<span class="chip accent">Сегодня</span>`}
        <label class="date-trigger" title="Выбрать дату">${icon('cal')}<input type="date" id="curDate" value="${esc(curDate)}" aria-label="Дата"></label>
      </div>
    </div>`;

  if (S.schedule?.lastError) {
    h += `<div class="state-error" role="alert"><b>Расписание не обновилось</b>${esc(S.schedule.lastError)} Показаны сохранённые занятия.</div>`;
  }

  const activeSplitId = session && isDesktopSplit()
    ? (ls.some(x => x.id === ctx.lesson) ? ctx.lesson : (ls[0]?.id || null))
    : null;
  if (activeSplitId && ctx.lesson !== activeSplitId) ctx.lesson = activeSplitId;

  let stageHtml = '';
  if (!ls.length) {
    stageHtml += scheduleLoading
      ? `<div class="skeleton-list" role="status" aria-label="Загружаю расписание"><span class="sr-only">Загружаю расписание…</span>${[0, 1, 2].map(() => `<div class="skeleton-row"><div class="skel skel-time"></div><div class="skel-body"><div class="skel skel-title"></div><div class="skel skel-sub"></div></div><div class="skel skel-pill"></div></div>`).join('')}</div>`
      : `<div class="empty">На этот день пар нет.<br>Выбери другой день выше или добавь пару вручную.</div>`;
  } else {
    stageHtml += `<ul class="grouplist">${ls.map(l => renderLessonRow(l, editable, activeSplitId, session)).join('')}</ul>`;
  }

  if (editable) {
    stageHtml += `<div class="row">
      ${ls.length ? `<button type="button" class="btn ghost grow" data-act="daysum">${icon('copy')}<span>Отчёт дня</span></button>` : ''}
      <button type="button" class="btn ghost grow" data-act="fromtpl">Из шаблона</button>
      <button type="button" class="btn grow" data-act="addlesson">${icon('plus')}<span>Пара</span></button>
    </div>`;
  } else if (!session) {
    stageHtml += `<button type="button" class="login-cta" data-act="cloudlogin">
      <span><b>Ты староста или заместитель?</b><span>Войди по ключу для отметок, сдач и сборов</span></span>
      <span class="cta-tag">Войти →</span>
    </button>`;
  }

  const listPane = dayNav + `<div data-day-stage>${stageHtml}</div>`;

  if (session && isDesktopSplit()) {
    const detailHtml = activeSplitId
      ? renderAttPane(activeSplitId, false)
      : `<div class="empty">Выбери дату с парами или создай новую пару, чтобы отмечать посещаемость.</div>`;
    return h + `<div class="split-grid"><div>${listPane}</div><div class="split-detail" id="split-att">${detailHtml}</div></div>`;
  }
  return h + listPane;
}

/* ---------- ПОСЕЩАЕМОСТЬ (VIEW + SPLIT PANE) ---------- */
function renderAttPane(lessonId, withBack = true) {
  const l = S.lessons.find(x => x.id === lessonId);
  if (!l) return '';
  const a = attOf(l.id);
  let n = 0, u = 0;
  S.students.forEach(s => { const v = a[s.id]; if (v === 'n') n++; else if (v === 'u') u++; });
  const tot = S.students.length || 1, was = Math.max(0, S.students.length - n - u);
  const tm = lessonTimes(l);
  const filter = ctx.attFilter || 'all';
  const qNorm = norm(ctx.aq || '');

  const rightActs = `<div class="row nowrap" style="margin:0;gap:6px">
    <button type="button" class="iconbtn" data-act="editlesson" data-id="${esc(l.id)}" aria-label="Изменить пару">${icon('edit')}</button>
    <button type="button" class="iconbtn" data-act="dellesson" data-id="${esc(l.id)}" aria-label="Удалить пару">${icon('trash')}</button>
  </div>`;

  const meta = `${esc(fmtDate(l.date))} · ${esc(l.pair)} пара (${esc(tm.start)}${tm.end ? '–' + esc(tm.end) : ''})${l.room ? ' · ' + esc(l.room) : ''}`;
  const headHtml = withBack
    ? subheadBack(subjName(l.subjectId), meta, rightActs)
    : `<div class="subhead-top"><div class="subhead-info"><h2 class="subhead-title">${esc(subjName(l.subjectId))}</h2><div class="subhead-meta">${meta}</div></div>${rightActs}</div>`;

  let h = `<div class="subhead" data-att-lesson="${esc(l.id)}">
    ${headHtml}
    <div class="stats-row tnum" data-att-stats>
      <span class="s-ok">Были ${was}</span>
      <span style="display:flex;gap:10px"><span class="s-bad">${n} Н</span><span class="s-warn">${u} У</span></span>
    </div>
    <div class="bartrack" data-att-bar>
      <div class="barfill" style="width:${was / tot * 100}%"></div>
      <div class="barfill warn" style="width:${u / tot * 100}%"></div>
      <div class="barfill bad" style="width:${n / tot * 100}%"></div>
    </div>
    <div class="filter-bar">
      <div class="search-wrap">${icon('search')}<input type="search" id="aq" placeholder="Фамилия…" aria-label="Поиск по фамилии" value="${esc(ctx.aq || '')}"></div>
      <div class="filter-pills" data-att-pills>
        <button type="button" class="fpill${filter === 'all' ? ' on' : ''}" data-act="attfilter" data-v="all">Все</button>
        <button type="button" class="fpill tnum${filter === 'n' ? ' on' : ''}" data-act="attfilter" data-v="n">Н (${n})</button>
        <button type="button" class="fpill tnum${filter === 'u' ? ' on' : ''}" data-act="attfilter" data-v="u">У (${u})</button>
      </div>
    </div>
  </div>`;

  if (!S.students.length) {
    return h + `<div class="empty">Список группы пуст. Добавь студентов во вкладке «Группа» или через импорт в «Ещё».</div>`;
  }

  h += `<ul class="grouplist" id="att-list">`;
  S.students.forEach((s, i) => {
    const v = a[s.id] || '';
    const matchF = filter === 'all' || v === filter;
    const matchQ = !qNorm || norm(s.fio).includes(qNorm);
    const hiddenCls = (!matchF || !matchQ) ? ' is-hidden' : '';
    const stCls = v === 'n' ? ' is-bad' : v === 'u' ? ' is-warn' : '';
    const stText = v === 'n' ? 'Не был(а)' : v === 'u' ? 'Уважительная' : 'На паре';
    const subCls = v === 'n' ? ' bad' : v === 'u' ? ' warn' : '';
    h += `<li class="stu-li${stCls}${hiddenCls}" data-id="${esc(s.id)}" data-fio="${esc(norm(s.fio))}">
      <div class="stu-top">
        <span class="stu-num tnum">${i + 1}</span>
        <div class="stu-info">
          <div class="stu-name">${esc(s.fio)}</div>
          <div class="stu-sub${subCls}">${stText}</div>
        </div>
        <span class="marks">
          <button type="button" class="mark n" data-act="mark" data-v="n" aria-pressed="${v === 'n'}" aria-label="${esc(initials(s.fio))}: прогул">Н</button>
          <button type="button" class="mark u" data-act="mark" data-v="u" aria-pressed="${v === 'u'}" aria-label="${esc(initials(s.fio))}: уважительная">У</button>
        </span>
      </div>
    </li>`;
  });
  h += `</ul><div class="action-dock">
    <button type="button" class="btn ghost" data-act="clearatt">Снять все</button>
    <button type="button" class="btn grow" data-act="attreport">${icon('copy')}<span>Отчёт в буфер</span></button>
  </div>`;
  return h;
}

function viewAtt() {
  if (!S.lessons.some(x => x.id === ctx.lesson)) { view = null; return viewPairs(); }
  return renderAttPane(ctx.lesson, true);
}

function patchAttDOM(lessonId, studentId) {
  const a = attOf(lessonId);
  let n = 0, u = 0;
  S.students.forEach(s => { const v = a[s.id]; if (v === 'n') n++; else if (v === 'u') u++; });
  const tot = S.students.length || 1, was = Math.max(0, S.students.length - n - u);

  const statsEl = document.querySelector('[data-att-stats]');
  if (statsEl) {
    statsEl.innerHTML = `<span class="s-ok">Были ${was}</span><span style="display:flex;gap:10px"><span class="s-bad">${n} Н</span><span class="s-warn">${u} У</span></span>`;
  }
  const barEl = document.querySelector('[data-att-bar]');
  if (barEl) {
    const fills = barEl.children;
    if (fills[0]) fills[0].style.width = (was / tot * 100) + '%';
    if (fills[1]) fills[1].style.width = (u / tot * 100) + '%';
    if (fills[2]) fills[2].style.width = (n / tot * 100) + '%';
  }
  const pillsEl = document.querySelector('[data-att-pills]');
  if (pillsEl) {
    const bN = pillsEl.querySelector('[data-v="n"]');
    const bU = pillsEl.querySelector('[data-v="u"]');
    if (bN) bN.textContent = `Н (${n})`;
    if (bU) bU.textContent = `У (${u})`;
  }
  const lessonChips = document.querySelector(`[data-lesson-chips="${cssEsc(lessonId)}"]`);
  if (lessonChips) {
    lessonChips.innerHTML = `${n ? `<span class="chip bad">${n} Н</span>` : ''}${u ? `<span class="chip warn">${u} У</span>` : ''}${!n && !u ? '<span class="chip">Отм. ›</span>' : ''}`;
  }
  if (studentId) {
    const li = document.querySelector(`#att-list li[data-id="${cssEsc(studentId)}"]`);
    if (li) {
      const v = a[studentId] || '';
      li.classList.toggle('is-bad', v === 'n');
      li.classList.toggle('is-warn', v === 'u');
      const sub = li.querySelector('.stu-sub');
      if (sub) {
        sub.className = 'stu-sub' + (v === 'n' ? ' bad' : v === 'u' ? ' warn' : '');
        sub.textContent = v === 'n' ? 'Не был(а)' : v === 'u' ? 'Уважительная' : 'На паре';
      }
      const bn = li.querySelector('.mark.n'); if (bn) bn.setAttribute('aria-pressed', String(v === 'n'));
      const bu = li.querySelector('.mark.u'); if (bu) bu.setAttribute('aria-pressed', String(v === 'u'));
      const activeBtn = v === 'n' ? bn : v === 'u' ? bu : null;
      if (activeBtn) pulseClass(activeBtn, 'is-pop', 280);
      pulseClass(li, 'just-marked', 400);
    }
  }
  applyAttListFilter(lessonId);
}

function applyAttListFilter(lessonId) {
  const list = $('att-list'); if (!list) return;
  const a = attOf(lessonId);
  const filter = ctx.attFilter || 'all';
  const qNorm = norm(ctx.aq || '');
  list.querySelectorAll('li[data-id]').forEach(li => {
    const sid = li.dataset.id;
    const v = a[sid] || '';
    const okF = filter === 'all' || v === filter;
    const okQ = !qNorm || (li.dataset.fio || '').includes(qNorm);
    li.classList.toggle('is-hidden', !okF || !okQ);
  });
}

/* ---------- СДАЧИ ---------- */
function viewWorks() {
  let h = topbar('Сдачи и дедлайны', S.works.length ? plural(S.works.length, 'работа', 'работы', 'работ') : '');
  if (!S.works.length) {
    h += `<div class="empty">Работ пока нет.<br>Добавь лабу, РГР или контрольную — и отмечай, кто сдал.</div>`;
  } else {
    const today = todayISO();
    const sorted = S.works.slice().sort((a, b) => String(a.due || '9999').localeCompare(String(b.due || '9999')));
    h += `<ul class="grouplist">`;
    sorted.forEach(w => {
      const m = S.subs[w.id] || {};
      let y = 0; S.students.forEach(s => { if ((m[s.id] || {}).s === 'y') y++; });
      const late = w.due && w.due < today;
      const pct = S.students.length ? (y / S.students.length) * 100 : 0;
      h += `<li>
        <button class="nav-item" type="button" data-act="openwork" data-id="${esc(w.id)}">
          <span class="nav-item-body">
            <span class="nav-item-title">${esc(w.name)}</span>
            <span class="nav-item-sub">${esc(subjName(w.subjectId))}${w.due ? ' · до ' + esc(fmtDate(w.due)) : ''}</span>
            <span class="bartrack" style="margin-top:8px"><span class="barfill" style="width:${pct}%"></span></span>
          </span>
          <span class="chip tnum ${y === S.students.length && S.students.length ? 'ok' : late ? 'bad' : 'accent'}">${y}/${S.students.length}</span>
          <span class="nav-item-go" aria-hidden="true">›</span>
        </button>
      </li>`;
    });
    h += `</ul>`;
  }
  h += `<div class="row"><button type="button" class="btn wide" data-act="addwork">${icon('plus')}<span>Работа</span></button></div>`;
  return h;
}

function viewWork() {
  const w = S.works.find(x => x.id === ctx.work);
  if (!w) { view = null; return viewWorks(); }
  const m = subsOf(w.id);
  let y = 0, n = 0;
  S.students.forEach(s => { const v = (m[s.id] || {}).s; if (v === 'y') y++; else if (v === 'n') n++; });
  const tot = S.students.length || 1;
  const qNorm = norm(ctx.q || '');

  const rightActs = `<div class="row nowrap" style="margin:0;gap:6px">
    <button type="button" class="iconbtn" data-act="editwork" data-id="${esc(w.id)}" aria-label="Изменить работу">${icon('edit')}</button>
    <button type="button" class="iconbtn" data-act="delwork" aria-label="Удалить работу">${icon('trash')}</button>
  </div>`;

  let h = `<div class="subhead">
    ${subheadBack(w.name, `${esc(subjName(w.subjectId))}${w.due ? ' · до ' + esc(fmtDate(w.due)) : ''}`, rightActs)}
    <div class="stats-row tnum" data-work-stats>
      <span class="s-ok">Сдали ${y}</span>
      <span style="display:flex;gap:10px"><span class="s-bad">Не сдали ${n}</span><span class="s-muted">Без отм. ${Math.max(0, S.students.length - y - n)}</span></span>
    </div>
    <div class="bartrack" data-work-bar>
      <div class="barfill" style="width:${y / tot * 100}%"></div>
      <div class="barfill bad" style="width:${n / tot * 100}%"></div>
    </div>
    <div class="filter-bar">
      <div class="search-wrap">${icon('search')}<input type="search" id="q" placeholder="Поиск по фамилии…" aria-label="Поиск по фамилии" value="${esc(ctx.q || '')}"></div>
    </div>
  </div>`;

  h += `<ul class="grouplist" id="work-list">`;
  S.students.forEach((s, i) => {
    const c = m[s.id] || { s: null, mark: '', note: '' };
    const noteText = [c.mark, c.note].filter(Boolean).join(' · ');
    const stCls = c.s === 'y' ? ' is-ok' : c.s === 'n' ? ' is-bad' : '';
    const hiddenCls = qNorm && !norm(s.fio).includes(qNorm) ? ' is-hidden' : '';
    const isOpen = ctx.openNote === s.id;
    h += `<li class="stu-li${stCls}${hiddenCls}" data-id="${esc(s.id)}" data-fio="${esc(norm(s.fio))}">
      <div class="stu-top">
        <span class="stu-num tnum">${i + 1}</span>
        <div class="stu-info">
          <div class="stu-name">${esc(s.fio)}</div>
          <div class="stu-sub${noteText ? ' accent' : ''}">${esc(noteText || (c.s === 'y' ? 'Сдал(а)' : c.s === 'n' ? 'Долг' : 'Без отметки'))}</div>
        </div>
        <span class="marks">
          <button type="button" class="note-toggle${noteText ? ' has' : ''}${isOpen ? ' open' : ''}" data-act="opennote" aria-label="Оценка или заметка для ${esc(initials(s.fio))}">${icon('note')}</button>
          <button type="button" class="mark y" data-act="smark" data-v="y" aria-pressed="${c.s === 'y'}" aria-label="${esc(initials(s.fio))}: сдал">✓</button>
          <button type="button" class="mark n" data-act="smark" data-v="n" aria-pressed="${c.s === 'n'}" aria-label="${esc(initials(s.fio))}: не сдал">✕</button>
        </span>
      </div>
      <div class="noteline${isOpen ? ' open' : ''}"><div class="noteline-inner"><input type="text" data-act="note" value="${esc(noteText)}" placeholder="Оценка, дата, комментарий…" aria-label="Оценка и заметка для ${esc(initials(s.fio))}"></div></div>
    </li>`;
  });
  h += `</ul><div class="action-dock">
    <button type="button" class="btn wide" data-act="workreport">${icon('copy')}<span>Отчёт в буфер</span></button>
  </div>`;
  return h;
}

function patchWorkDOM(workId, studentId, animate = false) {
  const m = subsOf(workId);
  let y = 0, n = 0;
  S.students.forEach(s => { const v = (m[s.id] || {}).s; if (v === 'y') y++; else if (v === 'n') n++; });
  const tot = S.students.length || 1;
  const stats = document.querySelector('[data-work-stats]');
  if (stats) stats.innerHTML = `<span class="s-ok">Сдали ${y}</span><span style="display:flex;gap:10px"><span class="s-bad">Не сдали ${n}</span><span class="s-muted">Без отм. ${Math.max(0, S.students.length - y - n)}</span></span>`;
  const bar = document.querySelector('[data-work-bar]');
  if (bar) {
    if (bar.children[0]) bar.children[0].style.width = (y / tot * 100) + '%';
    if (bar.children[1]) bar.children[1].style.width = (n / tot * 100) + '%';
  }
  const li = document.querySelector(`#work-list li[data-id="${cssEsc(studentId)}"]`);
  if (li) {
    const c = m[studentId] || { s: null, mark: '', note: '' };
    const noteText = [c.mark, c.note].filter(Boolean).join(' · ');
    li.classList.toggle('is-ok', c.s === 'y');
    li.classList.toggle('is-bad', c.s === 'n');
    const sub = li.querySelector('.stu-sub');
    if (sub) {
      sub.className = 'stu-sub' + (noteText ? ' accent' : '');
      sub.textContent = noteText || (c.s === 'y' ? 'Сдал(а)' : c.s === 'n' ? 'Долг' : 'Без отметки');
    }
    const nt = li.querySelector('.note-toggle');
    if (nt) nt.classList.toggle('has', !!noteText);
    const by = li.querySelector('.mark.y'); if (by) by.setAttribute('aria-pressed', String(c.s === 'y'));
    const bn = li.querySelector('.mark.n'); if (bn) bn.setAttribute('aria-pressed', String(c.s === 'n'));
    if (animate) {
      const activeBtn = c.s === 'y' ? by : c.s === 'n' ? bn : null;
      if (activeBtn) pulseClass(activeBtn, 'is-pop', 280);
      pulseClass(li, 'just-marked', 400);
    }
  }
}

/* ---------- ДЕНЬГИ ---------- */
function viewMoney() {
  let h = topbar('Сборы', S.funds.length ? plural(S.funds.length, 'сбор', 'сбора', 'сборов') : '');
  if (!S.funds.length) {
    h += `<div class="empty">Сборов пока нет.<br>Создай сбор — например, на подарок или печать — и отмечай оплаты.</div>`;
  } else {
    h += `<ul class="grouplist">`;
    S.funds.forEach(f => {
      const p = S.pays[f.id] || {};
      let got = 0, cnt = 0;
      S.students.forEach(s => { const v = p[s.id] || 0; got += v; if (v >= (f.per || 0) && (f.per || 0) > 0) cnt++; });
      const goal = (f.per || 0) * S.students.length;
      const pct = goal ? Math.min(100, got / goal * 100) : 0;
      h += `<li>
        <button class="nav-item" type="button" data-act="openfund" data-id="${esc(f.id)}">
          <span class="nav-item-body">
            <span class="nav-item-title">${esc(f.title || f.name)}</span>
            <span class="nav-item-sub tnum">По ${esc(f.per || 0)} ₽ · собрано ${got} из ${goal} ₽</span>
            <span class="bartrack" style="margin-top:8px"><span class="barfill" style="width:${pct}%"></span></span>
          </span>
          <span class="chip tnum ${cnt === S.students.length && S.students.length ? 'ok' : ''}">${cnt}/${S.students.length}</span>
          <span class="nav-item-go" aria-hidden="true">›</span>
        </button>
      </li>`;
    });
    h += `</ul>`;
  }
  h += `<div class="row"><button type="button" class="btn wide" data-act="addfund">${icon('plus')}<span>Сбор</span></button></div>`;
  return h;
}

function viewFund() {
  const f = S.funds.find(x => x.id === ctx.fund);
  if (!f) { view = null; return viewMoney(); }
  const p = paysOf(f.id);
  let got = 0, cnt = 0;
  S.students.forEach(s => { const v = p[s.id] || 0; got += v; if (v >= (f.per || 0) && (f.per || 0) > 0) cnt++; });
  const goal = (f.per || 0) * S.students.length;
  const pct = goal ? Math.min(100, got / goal * 100) : 0;

  const rightActs = `<div class="row nowrap" style="margin:0;gap:6px">
    <button type="button" class="iconbtn" data-act="editfund" data-id="${esc(f.id)}" aria-label="Изменить сбор">${icon('edit')}</button>
    <button type="button" class="iconbtn" data-act="delfund" aria-label="Удалить сбор">${icon('trash')}</button>
  </div>`;

  let h = `<div class="subhead">
    ${subheadBack(f.name, `По ${esc(f.per || 0)} ₽ · собрано ${got} из ${goal} ₽`, rightActs)}
    <div class="stats-row tnum" data-fund-stats>
      <span class="s-ok">Сдали ${cnt}</span>
      <span class="s-muted">Осталось ${Math.max(0, S.students.length - cnt)}</span>
    </div>
    <div class="bartrack" data-fund-bar><div class="barfill" style="width:${pct}%"></div></div>
  </div>`;

  h += `<p class="hint">Нажми ₽ — оплатил полностью. Для частичной суммы открой поле ввода справа.</p><ul class="grouplist" id="fund-list">`;
  S.students.forEach((s, i) => {
    const v = p[s.id] || 0;
    const full = (f.per || 0) > 0 && v >= (f.per || 0);
    const part = v > 0 && !full;
    const isOpen = ctx.openPay === s.id;
    const subTxt = full ? `Сдал(а) ${v} ₽` : part ? `Частично: ${v} из ${f.per} ₽` : `Долг ${f.per || 0} ₽`;
    h += `<li class="stu-li${full ? ' is-ok' : part ? ' is-warn' : ''}" data-id="${esc(s.id)}">
      <div class="stu-top">
        <span class="stu-num tnum">${i + 1}</span>
        <div class="stu-info">
          <div class="stu-name">${esc(s.fio)}</div>
          <div class="stu-sub tnum${full ? ' ok' : part ? ' warn' : ''}">${esc(subTxt)}</div>
        </div>
        <span class="marks">
          <button type="button" class="btn sm ghost" data-act="openpay" style="min-height:44px">Часть</button>
          <button type="button" class="mark y" data-act="pay" aria-pressed="${full}" aria-label="${esc(initials(s.fio))}: оплатил полностью">₽</button>
        </span>
      </div>
      <div class="noteline${isOpen ? ' open' : ''}"><div class="noteline-inner"><input type="number" inputmode="numeric" data-act="paysum" value="${v || ''}" placeholder="Сумма, ₽" aria-label="Сумма для ${esc(initials(s.fio))}, ₽" min="0"></div></div>
    </li>`;
  });
  h += `</ul><div class="action-dock">
    <button type="button" class="btn wide" data-act="fundreport">${icon('copy')}<span>Кто должен — в буфер</span></button>
  </div>`;
  return h;
}

function patchFundDOM(fundId, studentId, animate = false) {
  const f = S.funds.find(x => x.id === fundId);
  if (!f) return;
  const p = paysOf(f.id);
  let got = 0, cnt = 0;
  S.students.forEach(s => { const v = p[s.id] || 0; got += v; if (v >= (f.per || 0) && (f.per || 0) > 0) cnt++; });
  const goal = (f.per || 0) * S.students.length;
  const pct = goal ? Math.min(100, got / goal * 100) : 0;

  const meta = document.querySelector('.subhead-meta');
  if (meta) meta.textContent = `По ${f.per || 0} ₽ · собрано ${got} из ${goal} ₽`;
  const stats = document.querySelector('[data-fund-stats]');
  if (stats) stats.innerHTML = `<span class="s-ok">Сдали ${cnt}</span><span class="s-muted">Осталось ${Math.max(0, S.students.length - cnt)}</span>`;
  const bar = document.querySelector('[data-fund-bar]');
  if (bar && bar.children[0]) bar.children[0].style.width = pct + '%';

  const li = document.querySelector(`#fund-list li[data-id="${cssEsc(studentId)}"]`);
  if (li) {
    const v = p[studentId] || 0;
    const full = (f.per || 0) > 0 && v >= (f.per || 0);
    const part = v > 0 && !full;
    li.classList.toggle('is-ok', full);
    li.classList.toggle('is-warn', part);
    const sub = li.querySelector('.stu-sub');
    if (sub) {
      sub.className = 'stu-sub tnum' + (full ? ' ok' : part ? ' warn' : '');
      sub.textContent = full ? `Сдал(а) ${v} ₽` : part ? `Частично: ${v} из ${f.per} ₽` : `Долг ${f.per || 0} ₽`;
    }
    const by = li.querySelector('.mark.y'); if (by) by.setAttribute('aria-pressed', String(full));
    const inp = li.querySelector('input[data-act="paysum"]');
    if (inp && document.activeElement !== inp) inp.value = v || '';
    if (animate) {
      if (full && by) pulseClass(by, 'is-pop', 280);
      pulseClass(li, 'just-marked', 400);
    }
  }
}

/* ---------- ГРУППА ---------- */
function viewGroup() {
  const order = S.students;
  const dutyNow = order.length ? order[S.duty.idx % order.length] : null;
  let h = topbar('Группа', plural(S.students.length, 'человек', 'человека', 'человек'));

  if (!S.students.length) {
    h += `<div class="empty">Группы пока нет.<br>Отсканируй список в разделе «Ещё» или добавь людей вручную.</div>`;
  } else {
    h += `<div class="card duty-card">
      <div style="min-width:0">
        <div class="duty-kicker">Дежурный сегодня</div>
        <div class="duty-who">${dutyNow ? esc(initials(dutyNow.fio)) : '—'}</div>
        <div class="duty-next">Следующий — ${order.length ? esc(initials(order[(S.duty.idx + 1) % order.length].fio)) : '—'}</div>
      </div>
      <button type="button" class="btn sm subtle" data-act="dutynext">Отдежурил</button>
    </div>
    <div class="row">
      <div class="search-wrap">${icon('search')}<input type="search" id="gq" placeholder="Найти студента…" aria-label="Поиск по фамилии" value="${esc(ctx.gq || '')}"></div>
    </div>`;
  }

  const qNorm = norm(ctx.gq || '');
  if (S.students.length) {
    h += `<ul class="grouplist" id="group-list">`;
    S.students.forEach((s, i) => {
      const { n, u } = missCount(s.id);
      const dw = debtWorks(s.id).length;
      const fd = fundDebt(s.id);
      const hiddenCls = qNorm && !norm(s.fio).includes(qNorm) ? ' is-hidden' : '';
      h += `<li class="${hiddenCls}" data-id="${esc(s.id)}" data-fio="${esc(norm(s.fio))}">
        <button type="button" class="nav-item" data-act="openstud" data-id="${esc(s.id)}">
          <span class="stu-num tnum">${i + 1}</span>
          <span class="nav-item-body">
            <span class="nav-item-title">${esc(s.fio)}</span>
            <span class="nav-item-sub">${esc(s.phone || s.tg || 'контактов нет')}</span>
            <span class="chips tnum">
              <span class="chip ${n >= S.limit ? 'bad-solid' : n ? 'bad' : ''}">${n} Н</span>
              ${u ? `<span class="chip warn">${u} У</span>` : ''}
              <span class="chip ${dw ? 'bad' : 'ok'}">${dw ? plural(dw, 'долг', 'долга', 'долгов') : 'всё сдано'}</span>
              ${fd ? `<span class="chip bad">${fd} ₽</span>` : ''}
            </span>
          </span>
          <span class="nav-item-go" aria-hidden="true">›</span>
        </button>
      </li>`;
    });
    h += `</ul>`;
  }
  h += `<div class="row">
    <button type="button" class="btn ghost grow" data-act="risk">Кто под угрозой</button>
    <button type="button" class="btn grow" data-act="addstud">${icon('plus')}<span>Человек</span></button>
  </div>`;
  return h;
}

function viewStudent() {
  const s = stud(ctx.stud);
  if (!s) { view = null; return viewGroup(); }
  const { n, u } = missCount(s.id);
  let h = `<div class="subhead">${subheadBack(s.fio, `${n} прогулов · ${u} по уважительной`)}</div>
    <div class="card">
      <div class="field"><label for="st-phone">Телефон</label><input id="st-phone" type="tel" data-act="fphone" value="${esc(s.phone)}" placeholder="+7 900 000-00-00" autocomplete="off"></div>
      <div class="field"><label for="st-tg">Телеграм</label><input id="st-tg" type="text" data-act="ftg" value="${esc(s.tg)}" placeholder="@username" autocomplete="off"></div>
      <div class="field" style="margin-bottom:0"><label for="st-note">Заметка</label><input id="st-note" type="text" data-act="fnote" value="${esc(s.note)}" placeholder="подгруппа, особенности…"></div>
    </div>
    <div class="section-label">Пропуски по предметам</div>`;

  const missRows = [];
  S.subjects.forEach(p => {
    const c = missCount(s.id, p.id);
    if (c.n || c.u) missRows.push({ p, c });
  });
  if (!missRows.length) h += `<div class="empty">Пропусков нет.</div>`;
  else {
    h += `<ul class="grouplist">${missRows.map(({ p, c }) => `<li class="card-pad-item" style="display:flex;align-items:center;justify-content:space-between;gap:8px">
      <span>${esc(p.name)}</span>
      <span style="display:flex;gap:4px" class="tnum"><span class="chip ${c.n >= S.limit ? 'bad-solid' : 'bad'}">${c.n} Н</span>${c.u ? `<span class="chip warn">${c.u} У</span>` : ''}</span>
    </li>`).join('')}</ul>`;
  }

  h += `<div class="section-label">Несданные работы</div>`;
  const dw = debtWorks(s.id);
  if (!dw.length) h += `<div class="empty">Всё сдано.</div>`;
  else h += `<ul class="grouplist">${dw.map(w => `<li class="card-pad-item"><div><b>${esc(w.name)}</b></div><div class="nav-item-sub">${esc(subjName(w.subjectId))}${w.due ? ' · до ' + esc(fmtDate(w.due)) : ''}</div></li>`).join('')}</ul>`;

  h += `<div class="section-label">Сборы</div>`;
  const unpaid = S.funds.filter(f => { const paid = (S.pays[f.id] || {})[s.id] || 0; const per = f.per || 0; return !(paid >= per && per > 0); });
  if (!unpaid.length) h += `<div class="empty">Долгов нет.</div>`;
  else h += `<ul class="grouplist">${unpaid.map(f => `<li class="card-pad-item" style="display:flex;justify-content:space-between;align-items:center"><span>${esc(f.name)}</span><span class="chip bad tnum">${esc((f.per || 0) - ((S.pays[f.id] || {})[s.id] || 0))} ₽</span></li>`).join('')}</ul>`;

  h += `<div class="row">
    <button type="button" class="btn ghost grow" data-act="msgstud">${icon('copy')}<span>Сводка</span></button>
    <button type="button" class="btn danger grow" data-act="delstud">Удалить</button>
  </div>`;
  return h;
}

/* ---------- СЕМЕСТР И ЕЩЁ ---------- */
let curriculumPending = true, curriculumError = '';
async function loadCurriculum() {
  try {
    const response = await fetch('../data/curriculum.json', { cache: 'no-store' });
    if (!response.ok || response.status === 204) throw new Error('empty');
    const rows = await response.json();
    if (!Array.isArray(rows) || !rows.length || !rows.every(r => r && typeof r.name === 'string' && typeof r.code === 'string' && ['Экзамен', 'Зачёт', 'ЗачётСОценкой'].includes(r.control) && [null, 'КП', 'КР'].includes(r.extra) && ['lek', 'lab', 'pr', 'ze'].every(k => Number.isFinite(r[k]) && r[k] >= 0))) {
      throw new Error('invalid');
    }
    curriculum = rows;
  } catch {
    curriculumError = 'Рабочая программа не загрузилась: проверь соединение и обнови страницу.';
  } finally {
    curriculumPending = false;
    if (view == null && tab === 'semester') render();
  }
}

function viewSemester() {
  const n = control => curriculum.filter(r => r.control === control).length;
  let h = topbar('Семестр', `1 курс · ${esc(S.schedule.semester || 1)} семестр${S.group ? ' · ' + esc(S.group) : ''}`);
  if (curriculumPending) return h + `<div class="card"><p class="hint" role="status">Рабочая программа загружается…</p></div>`;
  if (curriculumError || !curriculum.length) return h + `<div class="card"><p class="hint" role="status">${esc(curriculumError || 'Рабочая программа пуста, показать нечего.')}</p></div>`;

  h += `<div class="sem-grid tnum">
    <div class="sem-stat"><b>${n('Экзамен')}</b><span>экзаменов</span></div>
    <div class="sem-stat"><b>${n('Зачёт') + n('ЗачётСОценкой')}</b><span>зачётов</span></div>
    <div class="sem-stat"><b>${curriculum.filter(r => r.extra).length}</b><span>курсовых</span></div>
    <div class="sem-stat"><b>${curriculum.reduce((s, r) => s + r.ze, 0)}</b><span>ЗЕ всего</span></div>
  </div>
  <p class="hint">Часы: лекции / лабораторные / практические.</p>
  <ul class="grouplist">`;
  for (const r of curriculum) {
    const chipCls = r.control === 'Экзамен' ? 'bad' : r.control === 'ЗачётСОценкой' ? 'warn' : 'ok';
    h += `<li class="card-pad-item">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px">
        <div style="min-width:0">
          <div style="font-weight:600;font-size:14.5px">${esc(r.name)}</div>
          <div class="nav-item-sub tnum">${esc(r.code)} · Лек ${r.lek} / Лаб ${r.lab} / Пр ${r.pr} ч.</div>
          <div class="nav-item-sub">Кафедра ${esc(r.kafedra)}</div>
        </div>
        <div style="display:flex;flex-direction:column;align-items:flex-end;gap:4px;flex-shrink:0">
          <span class="chip ${chipCls}">${r.control === 'ЗачётСОценкой' ? 'Зачёт с оценкой' : esc(r.control)}</span>
          <span class="chip tnum">${r.ze} ЗЕ${r.extra ? ' · ' + esc(r.extra) : ''}</span>
        </div>
      </div>
    </li>`;
  }
  return h + `</ul>`;
}

function viewMore() {
  const guest = !window.cloudHasSession?.();
  const editor = isEditor();
  return topbar('Ещё', S.group || 'Настройки и справочники') + `
    ${guest ? `<button type="button" class="login-cta" style="margin-bottom:12px" data-act="cloudlogin">
      <span><b>Войти как староста</b><span>Ключ доступа открывает полный журнал группы</span></span>
      <span class="cta-tag">Войти →</span>
    </button>` : ''}

    <div class="section-label">Справочники и учебный план</div>
    <ul class="grouplist">
      <li><button class="nav-item" type="button" data-act="gobgtu"><span class="nav-item-body"><span class="nav-item-title">Расписание БГТУ</span><span class="nav-item-sub">${esc((S.schedule && S.schedule.group) || S.group || 'Группа')} · ${bgtuWeekLabel(bgtuCurrentWeekForDate(todayISO()))} неделя</span></span><span class="nav-item-go" aria-hidden="true">›</span></button></li>
      <li><button class="nav-item" type="button" data-act="goteacherschedule"><span class="nav-item-body"><span class="nav-item-title">Расписание преподавателей</span><span class="nav-item-sub">${window.__v3TeacherCount ? window.__v3TeacherCount + ' преподавателей · все группы БГТУ' : 'Преподаватель, пара, время и кабинет'}</span></span><span class="nav-item-go" aria-hidden="true">›</span></button></li>
      ${editor ? `<li><button class="nav-item" type="button" data-act="gosemester"><span class="nav-item-body"><span class="nav-item-title">Семестр</span><span class="nav-item-sub">Учебный план: экзамены, зачёты, часы</span></span><span class="nav-item-go" aria-hidden="true">›</span></button></li>` : ''}
      <li><button class="nav-item" type="button" data-act="godir" data-v="subjects"><span class="nav-item-body"><span class="nav-item-title">Предметы</span><span class="nav-item-sub">${S.subjects.length} шт.</span></span><span class="nav-item-go" aria-hidden="true">›</span></button></li>
      <li><button class="nav-item" type="button" data-act="godir" data-v="teachers"><span class="nav-item-body"><span class="nav-item-title">Преподаватели</span><span class="nav-item-sub">${S.teachers.length} шт.</span></span><span class="nav-item-go" aria-hidden="true">›</span></button></li>
      <li><button class="nav-item" type="button" data-act="gotpl"><span class="nav-item-body"><span class="nav-item-title">Шаблон недели</span><span class="nav-item-sub">${S.tpl.length} пар в шаблоне</span></span><span class="nav-item-go" aria-hidden="true">›</span></button></li>
    </ul>

    ${window.cloudHasSession?.() ? `
      <div class="section-label">Инструменты старосты</div>
      <ul class="grouplist">
        <li><a class="nav-item" href="../club/?from=v3"><span class="nav-item-body"><span class="nav-item-title">Игровой клуб</span><span class="nav-item-sub">Искры, бесплатные награды и личная коллекция</span></span><span class="nav-item-go" aria-hidden="true">›</span></a></li>
        <li><button class="nav-item" type="button" data-act="goimport"><span class="nav-item-body"><span class="nav-item-title">Сканировать и импортировать</span><span class="nav-item-sub">OCR, списки студентов, преподавателей, отметок</span></span><span class="nav-item-go" aria-hidden="true">›</span></button></li>
      </ul>
      <div class="section-label">Выгрузка и бэкап</div>
      <div class="row">
        <button type="button" class="btn ghost grow" data-act="csvatt">Посещаемость CSV</button>
        <button type="button" class="btn ghost grow" data-act="csvworks">Сдачи CSV</button>
      </div>
      <div class="row">
        <button type="button" class="btn ghost grow" data-act="backup">Сохранить JSON</button>
        <button type="button" class="btn ghost grow" data-act="restore">Загрузить JSON</button>
      </div>
      <div class="section-label">Настройки</div>
      <div class="card">
        <div class="field" style="margin-bottom:4px"><label for="limit-input">Порог пропусков</label>
        <input type="number" inputmode="numeric" id="limit-input" data-act="limit" value="${esc(S.limit)}" min="1" max="50" aria-describedby="limit-hint"></div>
        <p class="hint" id="limit-hint" style="margin-bottom:0">Сколько прогулов по предмету, чтобы подсветить студента красным.</p>
      </div>
    ` : ''}

    <p class="hint">Журнал хранится в облаке. Копия на устройстве сохраняется только с твоего согласия и удаляется при выходе. Версия ${esc(APP_V)}.</p>
    <div class="row"><button class="btn ghost wide" type="button" data-whats-new>Что нового</button></div>

    <div class="section-label">Тема оформления</div>
    <div class="seg" role="radiogroup" aria-label="Тема оформления" style="margin-top:0;margin-bottom:12px">
      ${[['light', 'Светлая'], ['dark', 'Тёмная'], ['oled', 'OLED']].map(([k, lbl]) => {
        const activeTheme = window.__v3Theme || 'dark';
        return `<button type="button" role="radio" aria-checked="${activeTheme === k}" class="${activeTheme === k ? 'on' : ''}" data-act="settheme" data-v="${k}">${lbl}</button>`;
      }).join('')}
    </div>

    <div class="section-label">Режим интерфейса</div>
    <div class="mode-pills">
      <a data-ui-mode="old" href="../">Classic</a>
      <a data-ui-mode="new" href="../v2/">V2 Carbon</a>
      <span class="on" aria-current="true">V3 Utility</span>
    </div>`;
}

/* ============================ БГТУ РАСПИСАНИЕ И НЕДЕЛЬНАЯ МАТРИЦА ============================ */
function pairFromTime(time) {
  const m = String(time || '').match(/^(\d{1,2}):(\d{2})/);
  if (!m) return 0;
  const mins = (+m[1]) * 60 + (+m[2]);
  const starts = [480, 585, 690, 800, 905, 1010, 1120, 1210];
  const ix = starts.indexOf(mins);
  return ix >= 0 ? ix + 1 : 0;
}
function bgtuWeekLabel(w) { return w === 'even' ? 'чётная' : 'нечётная'; }
function bgtuTpls(week) {
  return (S.tpl || [])
    .filter(t => t && t.source === 'bgtu' && (t.week || 'odd') === week)
    .map(t => ({ ...t, dow: +t.dow, pair: +t.pair }))
    .filter(t => Number.isInteger(t.dow) && t.dow >= 1 && t.dow <= 7 && Number.isInteger(t.pair) && t.pair >= 1 && t.pair <= 24);
}
function bgtuCurrentWeekForDate(iso) {
  const anchor = S.schedule?.weekAnchor || todayISO();
  const monday = d => { const t = new Date(d + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7)); return t.getTime(); };
  const weeks = Math.round((monday(iso) - monday(anchor)) / 604800000);
  const base = S.schedule?.currentWeek || S.schedule?.week || 'odd';
  return Math.abs(weeks) % 2 ? (base === 'odd' ? 'even' : 'odd') : base;
}

function skipBgtuLesson(iso, lesson) {
  if (!iso || !lesson || lesson.source !== 'bgtu') return;
  S.bgtuSkipped = S.bgtuSkipped || {};
  const list = S.bgtuSkipped[iso] || (S.bgtuSkipped[iso] = []);
  const key = bgtuLessonKey(lesson);
  if (!list.includes(key)) list.push(key);
}

function ensureBGTULessonsForDate(iso) {
  const week = bgtuCurrentWeekForDate(iso);
  const dow = isoDowOf(iso);
  const rows = bgtuTpls(week).filter(t => t.dow === dow).sort((a, b) => (a.pair || 99) - (b.pair || 99));
  if (!rows.length) return 0;
  const skipped = new Set((S.bgtuSkipped && S.bgtuSkipped[iso]) || []);
  let made = 0;
  for (const t of rows) {
    const tKey = bgtuLessonKey(t);
    if (skipped.has(tKey)) continue;
    const exists = S.lessons.some(l => l.date === iso && l.source === 'bgtu' && l.week === week && bgtuLessonKey(l) === tKey);
    if (exists) continue;
    S.lessons.push({ id: uid('l'), date: iso, pair: t.pair, subjectId: t.subjectId, kind: t.kind || '', room: t.room || '', teacherId: t.teacherId || '', week, time: t.time || '', subgroup: t.subgroup || '', source: 'bgtu' });
    made++;
  }
  if (made) save();
  return made;
}

let publicBgtuSnapshot = null;
function validateBGTUSnapshot(data) {
  const rows = data?.lessons;
  const validTime = value => typeof value === 'string' && /^([01]?\d|2[0-3]):[0-5]\d\s*[-–—]\s*([01]?\d|2[0-3]):[0-5]\d$/.test(value.trim()) && bgtuSlot(value).e > bgtuSlot(value).s;
  if (!Array.isArray(rows) || !rows.length || !Number.isFinite(Date.parse(data.fetchedAt))
    || !['odd', 'even'].includes(data.currentWeek)
    || rows.some(r => !r || typeof r.subject !== 'string' || !r.subject.trim()
      || !Number.isInteger(+r.dow) || +r.dow < 1 || +r.dow > 7
      || !validTime(r.time) || !['odd', 'even'].includes(r.week)
      || (r.pair != null && (!Number.isInteger(+r.pair) || +r.pair < 1 || +r.pair > 24))
      || ['kind', 'room', 'teacher', 'subgroup'].some(k => r[k] != null && typeof r[k] !== 'string'))) {
    throw new Error('Снимок расписания непригоден. Старые данные сохранены.');
  }
  if (data.period != null && typeof data.period !== 'string') throw new Error('Период обучения не распознан');
  return data;
}
function applyBGTUSchedule(data) {
  const result = importBGTUSchedule(data, S);
  publicBgtuSnapshot = JSON.parse(JSON.stringify(data));
  ensureBGTULessonsForDate(curDate); save(); render();
  return result;
}
window.restorePublicBGTU = next => {
  if (!publicBgtuSnapshot) return next;
  if (next.group && next.group !== publicBgtuSnapshot.group) return next;
  importBGTUSchedule(publicBgtuSnapshot, next);
  next.schedule.contentHash = publicBgtuSnapshot.contentHash || null;
  return next;
};

function importBGTUSchedule(data, state) {
  validateBGTUSnapshot(data);
  const rows = Array.isArray(data?.lessons) ? data.lessons : [];
  if (!rows.length) throw new Error('БГТУ вернуло пустое расписание');
  if (typeof data.group === 'string' && data.group.trim()) state.group = state.schedule.group = data.group.trim();
  state.tpl = (state.tpl || []).filter(t => t.source !== 'bgtu');
  const today = todayISO();
  state.lessons = (state.lessons || []).filter(l => {
    if (l.source !== 'bgtu' || l.date < today) return true;
    return Object.keys(state.att[l.id] || {}).length > 0;
  });

  const labelKey = value => String(value ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
  const subjectMap = new Map();
  const teacherMap = new Map();
  for (const p of (state.subjects || [])) subjectMap.set(labelKey(p.name), p);
  for (const t of (state.teachers || [])) teacherMap.set(labelKey(t.fio), t);

  let made = 0, addedSubjects = 0, addedTeachers = 0;
  const seen = new Set();
  for (const r of rows) {
    const week = r.week === 'even' ? 'even' : 'odd';
    const subject = String(r.subject || '').trim();
    if (!subject || !r.dow || !r.time) continue;
    let p = subjectMap.get(labelKey(subject));
    if (!p) {
      p = { id: uid('p'), name: subject, control: '', teacherId: '' };
      state.subjects.push(p); subjectMap.set(labelKey(subject), p); addedSubjects++;
    }
    let t = null;
    const teacher = String(r.teacher || '').trim();
    if (teacher) {
      t = teacherMap.get(labelKey(teacher));
      if (!t) {
        t = { id: uid('t'), fio: teacher, dept: '', contact: '', note: '' };
        state.teachers.push(t); teacherMap.set(labelKey(teacher), t); addedTeachers++;
      }
    }
    const key = JSON.stringify([week, +r.dow, r.time, subject, r.kind || '', teacher, r.room || '', r.subgroup || '', +r.pair || '']);
    if (seen.has(key)) continue;
    seen.add(key);
    const pair = +r.pair || pairFromTime(r.time) || 1;
    state.tpl.push({
      id: uid('x'), source: 'bgtu', group: state.schedule.group, week, dow: +r.dow, pair,
      subjectId: p.id, kind: String(r.kind || '').trim(), room: String(r.room || '').trim(),
      teacherId: t ? t.id : '', time: String(r.time || '').trim(), subgroup: String(r.subgroup || '').trim()
    });
    made++;
  }

  state.schedule.lastSyncAt = new Date(data.fetchedAt).toLocaleString('ru-RU');
  state.schedule.fetchedAt = data.fetchedAt;
  if (data.period) { const parts = data.period.split('_'); state.schedule.year = parts[0]; state.schedule.semester = Number(parts[1]) || 1; }
  state.schedule.currentWeek = data.currentWeek === 'even' ? 'even' : 'odd';
  state.schedule.week = state.schedule.currentWeek;
  state.schedule.weekAnchor = new Date(data.fetchedAt).toLocaleDateString('sv-SE', { timeZone: 'Europe/Moscow' });
  state.schedule.lastError = '';
  state.schedule.remote = data.source || 'БГТУ';

  return { made, addedSubjects, addedTeachers };
}

const PUBLIC_SCHEDULE_KEY = 'starosta-public-schedule-v1';
function sanitizePublicSchedule(data) {
  const valid = validateBGTUSnapshot(data);
  return {
    ok: true,
    source: typeof valid.source === 'string' ? valid.source : 'БГТУ',
    group: String(valid.group || '').trim(),
    currentWeek: valid.currentWeek === 'even' ? 'even' : 'odd',
    ...(valid.period ? { period: String(valid.period) } : {}),
    fetchedAt: valid.fetchedAt,
    ...(valid.contentHash ? { contentHash: String(valid.contentHash) } : {}),
    lessons: valid.lessons.slice(0, 200).map(r => ({
      week: r.week === 'even' ? 'even' : 'odd',
      dow: +r.dow,
      ...(r.pair != null ? { pair: +r.pair } : {}),
      time: String(r.time || '').trim(),
      subject: String(r.subject || '').trim(),
      kind: String(r.kind || '').trim(),
      teacher: String(r.teacher || '').trim(),
      room: String(r.room || '').trim(),
      ...(r.subgroup ? { subgroup: String(r.subgroup).trim() } : {})
    }))
  };
}
function readPublicScheduleCache() {
  try {
    if (typeof localStorage !== 'object' || !localStorage) return null;
    const raw = localStorage.getItem(PUBLIC_SCHEDULE_KEY);
    if (!raw || raw.length > 262144) return null;
    return validateBGTUSnapshot(JSON.parse(raw));
  } catch {
    try { localStorage.removeItem(PUBLIC_SCHEDULE_KEY); } catch {}
    return null;
  }
}
function writePublicScheduleCache(data) {
  try {
    if (typeof localStorage !== 'object' || !localStorage) return;
    const clean = sanitizePublicSchedule(data);
    const json = JSON.stringify(clean);
    if (json.length <= 262144) localStorage.setItem(PUBLIC_SCHEDULE_KEY, json);
  } catch {}
}

let scheduleRequestId = 0;
async function loadScheduleSnapshot() {
  if (window.cloudScheduleBlocked?.()) return;
  const targetState = S, requestId = ++scheduleRequestId;
  const cached = readPublicScheduleCache();
  if (cached && !(Date.parse(cached.fetchedAt) < Date.parse(S.schedule?.fetchedAt || ''))) {
    const sameCached = cached.contentHash ? cached.contentHash === S.schedule?.contentHash : cached.fetchedAt === S.schedule?.fetchedAt;
    if (typeof cached.group === 'string' && cached.group.trim()) S.group = S.schedule.group = cached.group.trim();
    publicBgtuSnapshot = JSON.parse(JSON.stringify(cached));
    if (!sameCached || !(S.tpl || []).some(t => t.source === 'bgtu')) applyBGTUSchedule(cached);
    S.schedule.fetchedAt = cached.fetchedAt;
    S.schedule.lastSyncAt = new Date(cached.fetchedAt).toLocaleString('ru-RU');
    S.schedule.contentHash = cached.contentHash || null;
    S.schedule.lastError = '';
    render();
  }
  async function load(url, viaSupabase = false) {
    const ac = new AbortController();
    const timer = viaSupabase ? null : setTimeout(() => ac.abort(), 20000);
    try {
      const options = { cache: 'no-store', headers: { Accept: 'application/json' }, signal: ac.signal };
      const res = await (viaSupabase ? window.starostaSupabaseFetch(url, options) : fetch(url, options));
      const data = await res.json();
      if (!res.ok || !data?.ok || !Array.isArray(data.lessons) || !data.lessons.length || !Number.isFinite(Date.parse(data.fetchedAt))) throw new Error('Invalid schedule');
      return validateBGTUSnapshot(data);
    } finally { clearTimeout(timer); }
  }
  let data;
  scheduleLoading = true;
  try {
    if (window.STAROSTA_SUPABASE_URL) {
      try { data = await load('/functions/v1/fetch-schedule', true); }
      catch { data = await load('../schedule.json'); }
    } else {
      data = await load('../schedule.json');
    }
    if (S !== targetState || requestId !== scheduleRequestId || window.cloudScheduleBlocked?.()) return;
    if (Date.parse(data.fetchedAt) < Date.parse(S.schedule?.fetchedAt || '')) return;
    const same = data.contentHash ? data.contentHash === S.schedule?.contentHash : data.fetchedAt === S.schedule?.fetchedAt;
    if (typeof data.group === 'string' && data.group.trim()) S.group = S.schedule.group = data.group.trim();
    publicBgtuSnapshot = JSON.parse(JSON.stringify(data));
    writePublicScheduleCache(data);
    if (!same) applyBGTUSchedule(data);
    S.schedule.fetchedAt = data.fetchedAt;
    S.schedule.lastSyncAt = new Date(data.fetchedAt).toLocaleString('ru-RU');
    S.schedule.contentHash = data.contentHash || null;
    S.schedule.lastError = '';
    if (!same) save();
  } catch {
    if (S === targetState && requestId === scheduleRequestId) {
      const hasSaved = (S.tpl || []).some(t => t.source === 'bgtu') && S.schedule?.fetchedAt;
      S.schedule.lastError = hasSaved ? 'Нет сети. Показаны сохранённые данные.' : 'Нет публичного расписания. Показываю сохранённое.';
    }
  } finally {
    if (S === targetState && requestId === scheduleRequestId) { scheduleLoading = false; render(); }
  }
}

async function refreshBGTU() {
  if (window.cloudScheduleBlocked?.()) return toast('Обновление публичного расписания недоступно для этой сессии');
  if (ctx.bgtuBusy) return;
  const targetState = S;
  ctx.bgtuBusy = true; ctx.bgtuMessage = ''; ctx.bgtuFailed = false; render();
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 65000);
  try {
    const refreshUrl = window.STAROSTA_YANDEX_FUNCTION_URL || (!window.STAROSTA_STATIC_SCHEDULE ? '../api/bgtu/schedule' : '');
    if (!refreshUrl) throw new Error('Адрес функции расписания не настроен.');
    const res = await fetch(refreshUrl, { cache: 'no-store', headers: { Accept: 'application/json' }, signal: ac.signal });
    let data; try { data = await res.json(); } catch { throw new Error('Сервис расписания вернул некорректный ответ.'); }
    if (!res.ok || !data.ok) throw new Error(data.error || data.errorMessage || `Сервис расписания недоступен (${res.status}).`);
    if (!Array.isArray(data.lessons) || data.lessons.length < 10 || !Number.isFinite(Date.parse(data.fetchedAt))) throw new Error('Получен неполный снимок расписания. Старые данные сохранены.');
    if (S !== targetState || window.cloudScheduleBlocked?.()) return;
    validateBGTUSnapshot(data);
    if (!(Date.parse(data.fetchedAt) < Date.parse(S.schedule?.fetchedAt || ''))) {
      publicBgtuSnapshot = JSON.parse(JSON.stringify(data));
      writePublicScheduleCache(data);
      if (!data.contentHash || data.contentHash !== S.schedule?.contentHash) applyBGTUSchedule(data);
      S.schedule.fetchedAt = data.fetchedAt; S.schedule.contentHash = data.contentHash || null;
      S.schedule.lastSyncAt = new Date(data.fetchedAt).toLocaleString('ru-RU'); S.schedule.lastError = ''; save();
    }
    ctx.bgtuMessage = data.cached ? 'Проверено недавно, попробуй через минуту' : data.changed ? 'Расписание изменилось' : 'Обновлено только что';
  } catch (error) {
    if (S !== targetState) return;
    ctx.bgtuFailed = true;
    ctx.bgtuMessage = error.name === 'AbortError'
      ? 'Ответ не получен за 65 секунд. Проверка на сервере может продолжаться. Попробуй позже.'
      : error instanceof TypeError
        ? 'Не удалось связаться с Yandex. Проверь интернет и доступность функции.'
        : error.message;
  } finally {
    clearTimeout(timer);
    if (S === targetState) { ctx.bgtuBusy = false; render(); }
  }
}

function renderWeekDayCards(selectedWeek, currentWeek) {
  const rows = bgtuTpls(selectedWeek);
  const has = (dow, pair) => atPair(rows, dow, pair).length > 0;
  const cols = [...new Set(rows.map(t => t.dow))].sort((a, b) => a - b);
  const days = cols.length ? cols : [1, 2, 3, 4, 5, 6];
  const maxPair = rows.reduce((m, t) => Math.max(m, t.pair), 0);
  const todayDow = isoDowOf(todayISO());

  return days.map(dow => {
    const dayRows = rows.filter(t => t.dow === dow).sort((a, b) => a.pair - b.pair || a.subjectId.localeCompare(b.subjectId));
    if (!dayRows.length) return '';
    const isToday = dow === todayDow && selectedWeek === currentWeek;
    const minP = dayRows[0].pair;
    const maxP = dayRows[dayRows.length - 1].pair;
    const pairCount = new Set(dayRows.map(r => r.pair)).size;
    let itemsHtml = '';
    for (let p = minP; p <= maxP; p++) {
      const at = atPair(rows, dow, p);
      if (!at.length) {
        const win = bgtuWindow(rows, dow, p, maxPair, (list, d, pr) => atPair(list, d, pr).length > 0);
        if (win && p === win.prev + 1) {
          itemsHtml += `<div class="week-win-row tnum"><span>Окно</span><span>${bgtuHm(win.from)}–${bgtuHm(win.to)}</span></div>`;
        }
        continue;
      }
      at.forEach(row => {
        const tm = lessonTimes(row);
        const who = row.teacherId ? formatTeacherName(teachName(row.teacherId)) : '';
        const metaParts = [esc(bgtuKindLabel(row.kind) || row.kind || ''), row.subgroup ? `<span class="chip accent">${esc(row.subgroup)}</span>` : ''].filter(Boolean);
        itemsHtml += `<li class="lesson-li">
          <div class="lesson-main">
            <span class="l-time tnum" aria-hidden="true">
              <span class="l-pair">${esc(row.pair)} пара</span>
              <span class="l-start">${esc(tm.start)}</span>
              ${tm.end ? `<span class="l-end">${esc(tm.end)}</span>` : ''}
            </span>
            <span class="l-body">
              <span class="l-subj">${esc(subjName(row.subjectId))}</span>
              ${metaParts.length ? `<span class="l-meta">${metaParts.join('')}</span>` : ''}
              ${who ? `<span class="l-teacher">${esc(who)}</span>` : ''}
            </span>
          </div>
          <div class="l-right" style="padding:10px 14px 10px 4px">${lessonRoomRightHtml(row)}</div>
        </li>`;
      });
    }
    const dayName = DOW[dow % 7];
    return `<section class="week-day-card${isToday ? ' is-today' : ''}">
      <div class="week-day-head">
        <span>${dayName[0].toUpperCase() + dayName.slice(1)}${isToday ? ' · сегодня' : ''}</span>
        <small class="tnum">${plural(pairCount, 'пара', 'пары', 'пар')}</small>
      </div>
      <ul class="grouplist" style="border:0;border-radius:0;box-shadow:none;margin:0">${itemsHtml}</ul>
    </section>`;
  }).join('');
}

function renderWeekSection(showMetaCard = true) {
  const m = S.schedule || {};
  const hasData = bgtuTpls('odd').length || bgtuTpls('even').length;
  const currentWeek = bgtuCurrentWeekForDate(todayISO());
  const effectiveFilter = weekFilter === 'auto' ? (window.innerWidth >= 700 ? 'both' : currentWeek) : weekFilter;
  const stale = m.fetchedAt && Date.now() - Date.parse(m.fetchedAt) > 21600000;

  let h = `<div class="card">
    <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">
      <div style="min-width:0">
        <div style="font-weight:700;font-size:15px">${esc(m.group || S.group || 'Группа')} · ${bgtuWeekLabel(currentWeek)} неделя</div>
        <div class="nav-item-sub ${stale ? 'schedule-stale' : ''}">Обновлено: ${m.fetchedAt ? esc(new Date(m.fetchedAt).toLocaleString('ru-RU')) : 'нет снимка'}</div>
      </div>
      <button type="button" class="btn sm ghost" data-act="syncbgtu" ${ctx.bgtuBusy ? 'disabled aria-busy="true"' : ''}>
        ${ctx.bgtuBusy ? '<span class="schedule-spinner" aria-hidden="true"></span><span>Обновляю…</span>' : icon('refresh') + '<span>Обновить</span>'}
      </button>
    </div>
    ${showMetaCard ? `<p class="hint" style="margin:8px 0 0">${esc(m.profile || 'Системы искусственного интеллекта и обработка больших данных')} · ${esc(m.code || '09.03.02')} · ${esc(m.form || 'Очное')} · ${esc(m.semester || 1)} семестр</p>` : ''}
    ${ctx.bgtuMessage ? `<p class="hint ${ctx.bgtuFailed ? 'schedule-error' : ''}" role="status" style="margin-bottom:0">${esc(ctx.bgtuMessage)}</p>` : ''}
    ${m.lastError ? `<p class="hint schedule-error" role="status" style="margin-bottom:0">${esc(m.lastError)} Показаны сохранённые данные.</p>` : ''}
    ${stale ? `<p class="hint schedule-stale" role="status" style="margin-bottom:0">Снимок старше 6 часов. Возможны изменения.</p>` : ''}
  </div>`;

  h += `<div class="seg" style="margin-top:0;margin-bottom:12px" role="group" aria-label="Фильтр недель">
    <button type="button" class="${effectiveFilter === 'odd' ? 'on' : ''}" data-act="setweekfilter" data-v="odd">Нечётная${currentWeek === 'odd' ? ' · тек.' : ''}</button>
    <button type="button" class="${effectiveFilter === 'even' ? 'on' : ''}" data-act="setweekfilter" data-v="even">Чётная${currentWeek === 'even' ? ' · тек.' : ''}</button>
    <button type="button" class="${effectiveFilter === 'both' ? 'on' : ''}" data-act="setweekfilter" data-v="both">Обе (сетка)</button>
  </div>`;

  if (!hasData) {
    h += `<div class="card"><p class="hint" role="status" style="margin:0">${esc(bgtuEmptyText())}</p></div>`;
  } else if (effectiveFilter === 'both') {
    h += bgtuWeekTable(currentWeek);
  } else {
    h += renderWeekDayCards(effectiveFilter, currentWeek);
  }

  h += `<div class="row"><button type="button" class="btn ghost wide" data-act="openbgtu">Открыть официальный сайт БГТУ ↗</button></div>`;
  return h;
}

function viewBGTU() {
  return `<div class="subhead">${subheadBack('Расписание БГТУ', 'Официальный недельный шаблон')}</div>` + renderWeekSection(true);
}

/* ============================ РАСПИСАНИЕ ПРЕПОДАВАТЕЛЕЙ ============================ */
let teacherScheduleData = null;
let teacherScheduleLoading = false;
let teacherScheduleRefreshing = false;
let teacherScheduleError = '';
let teacherSchedulePromise = null;
const TSCHED_DOW_LABELS = { 1: 'Пн', 2: 'Вт', 3: 'Ср', 4: 'Чт', 5: 'Пт', 6: 'Сб' };

function defaultTschedDow() {
  const d = dowOf(todayISO());
  return d >= 1 && d <= 6 ? String(d) : '1';
}

function ensureTschedCtx() {
  if (typeof ctx.tsq !== 'string') ctx.tsq = '';
  if (!ctx.tsdow) ctx.tsdow = defaultTschedDow();
  if (!ctx.tsweek) ctx.tsweek = bgtuCurrentWeekForDate(todayISO());
  if (!ctx.tsscope) ctx.tsscope = 'all';
  if (!ctx.tssort) ctx.tssort = 'teacher';
  if (!ctx.tslimit) ctx.tslimit = 200;
}

function tschedNorm(s) {
  return String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/[^a-zа-я0-9]/g, '');
}

function tschedShortSubject(raw) {
  const name = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!name) return '';
  const known = BGTU_SHORT[name.toLowerCase()];
  if (known) return known;
  if (name.length <= 48) return name;
  const cut = name.slice(0, 48);
  return cut.slice(0, cut.lastIndexOf(' ') > 24 ? cut.lastIndexOf(' ') : 48).trim() + '…';
}

async function loadTeacherSchedules(forceRefresh = false) {
  if (forceRefresh && teacherScheduleRefreshing) return null;
  if (!forceRefresh && teacherScheduleData) return teacherScheduleData;
  if (teacherSchedulePromise && !forceRefresh) return teacherSchedulePromise;

  let run = null;
  try {
    if (forceRefresh) teacherScheduleRefreshing = true;
    else teacherScheduleLoading = true;
    teacherScheduleError = '';
    if (view === 'tsched') render();

    run = (async () => {
      const urls = forceRefresh
        ? ['../api/bgtu/teachers-schedule?refresh=1']
        : ['../api/bgtu/teachers-schedule', '../teachers-schedule.json'];
      let lastErr = null;
      for (const url of urls) {
        const ac = new AbortController();
        const timer = setTimeout(() => ac.abort(), forceRefresh ? 90000 : 20000);
        try {
          const res = await fetch(url, { cache: 'no-store', headers: { Accept: 'application/json' }, signal: ac.signal });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const data = await res.json();
          if (!data || !Array.isArray(data.teachers) || !data.teachers.length) {
            throw new Error(data?.error || 'Пустой снимок расписания преподавателей');
          }
          teacherScheduleData = data;
          window.__v3TeacherCount = data.teacherCount || data.teachers.length;
          teacherScheduleError = data.fallbackError ? 'БГТУ недоступно, показан сохранённый снимок.' : '';
          return data;
        } catch (err) {
          lastErr = err;
        } finally {
          clearTimeout(timer);
        }
      }
      teacherScheduleError = forceRefresh
        ? 'Не удалось обновить с БГТУ (обновление доступно при запуске через локальный сервер).'
        : (lastErr?.name === 'AbortError' ? 'Превышено время ожидания загрузки.' : 'Не удалось загрузить расписание преподавателей.');
      return null;
    })();

    if (!forceRefresh) teacherSchedulePromise = run;
    const out = await run;
    if (forceRefresh && out) toast('Расписание преподавателей обновлено');
    return out;
  } finally {
    if (run && teacherSchedulePromise === run) teacherSchedulePromise = null;
    teacherScheduleLoading = false;
    teacherScheduleRefreshing = false;
    if (view === 'tsched' || tab === 'more') render();
  }
}

function myTeacherKeys() {
  const keys = new Set();
  const add = raw => {
    const s = String(raw || '').trim();
    if (!s) return;
    keys.add(teacherKey(s));
    const parts = s.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      const sh = parts[0] + parts.slice(1, 3).map(p => (p[0] || '') + '.').join('');
      keys.add(teacherKey(sh));
    }
  };
  for (const t of (S.teachers || [])) add(t.fio);
  for (const r of (S.tpl || [])) add(teachName(r.teacherId));
  return keys;
}

function formatTschedTime(time, pair) {
  const s = String(time || '').trim();
  if (s) return s.replace(/\s*[-–—]\s*/, '–');
  const slot = PAIR_SLOTS[pair];
  return slot ? `${slot[0]}–${slot[1]}` : '';
}

function collectTschedRows(dowOverride) {
  if (!teacherScheduleData?.teachers) return [];
  const dow = dowOverride !== undefined ? dowOverride : ctx.tsdow;
  const week = ctx.tsweek || 'odd';
  const scope = ctx.tsscope || 'all';
  const qNorm = tschedNorm(ctx.tsq || '');
  const mine = scope === 'mine' ? myTeacherKeys() : null;
  const rows = [];

  for (const t of teacherScheduleData.teachers) {
    if (mine && !mine.has(teacherKey(t.short)) && !mine.has(teacherKey(t.name))) continue;
    const tNameNorm = tschedNorm(t.name);
    const tShortNorm = tschedNorm(t.short);
    const teacherMatchesQ = !qNorm || tNameNorm.includes(qNorm) || tShortNorm.includes(qNorm);

    for (const l of (t.lessons || [])) {
      if (dow !== 'all' && String(l.dow) !== String(dow)) continue;
      if (week !== 'both' && l.week !== week) continue;
      if (qNorm && !teacherMatchesQ) {
        const hay = tschedNorm(`${l.room || ''} ${l.subject || ''} ${l.groups || ''}`);
        if (!hay.includes(qNorm)) continue;
      }
      rows.push({
        teacher: t.name,
        short: t.short || t.name,
        dow: l.dow,
        week: l.week,
        pair: l.pair,
        time: formatTschedTime(l.time, l.pair),
        room: l.room || '',
        subject: l.subject || '',
        kind: l.kind || '',
        groups: l.groups || ''
      });
    }
  }

  const sort = ctx.tssort || 'teacher';
  rows.sort((a, b) => {
    if (sort === 'pair') {
      return a.dow - b.dow || a.pair - b.pair || (a.week === 'odd' ? 0 : 1) - (b.week === 'odd' ? 0 : 1) || a.teacher.localeCompare(b.teacher, 'ru');
    }
    if (sort === 'room') {
      return (a.room || 'яяя').localeCompare(b.room || 'яяя', 'ru', { numeric: true }) || a.dow - b.dow || a.pair - b.pair || a.teacher.localeCompare(b.teacher, 'ru');
    }
    return a.teacher.localeCompare(b.teacher, 'ru') || a.dow - b.dow || a.pair - b.pair || (a.week === 'odd' ? 0 : 1) - (b.week === 'odd' ? 0 : 1);
  });
  return rows;
}

function renderTeacherScheduleResultsHtml() {
  if (teacherScheduleLoading && !teacherScheduleData) {
    return `<div class="skeleton-list" role="status" aria-label="Загружаю расписание преподавателей">${[0, 1, 2].map(() => `<div class="skeleton-row"><div class="skel skel-time"></div><div class="skel-body"><div class="skel skel-title"></div><div class="skel skel-sub"></div></div><div class="skel skel-pill"></div></div>`).join('')}</div>`;
  }
  if (!teacherScheduleData) {
    return `<div class="card">
      <p class="hint schedule-error" role="status" style="margin:0 0 10px">${esc(teacherScheduleError || 'Нет данных расписания преподавателей.')}</p>
      <button type="button" class="btn sm ghost" data-act="syncteachers">Повторить загрузку</button>
    </div>`;
  }

  const rows = collectTschedRows();
  if (!rows.length) {
    let otherDaysHint = '';
    if (ctx.tsdow !== 'all' && (ctx.tsq || '').trim()) {
      const allCount = collectTschedRows('all').length;
      if (allCount > 0) {
        otherDaysHint = `<div style="margin-top:10px"><button type="button" class="btn sm ghost" data-act="tsalldays">Показать во все дни (${allCount})</button></div>`;
      }
    }
    return `<div class="empty">Ничего не найдено по выбранным фильтрам.${otherDaysHint}</div>`;
  }

  const uniqueTeachers = new Set(rows.map(r => r.teacher)).size;
  const limit = ctx.tslimit || 200;
  const visible = rows.slice(0, limit);
  const showDayTag = ctx.tsdow === 'all';
  const showWeekTag = ctx.tsweek === 'both';
  const sort = ctx.tssort || 'teacher';
  const arrow = k => sort === k ? ' ↑' : '';

  const tbody = visible.map(r => {
    const tags = [];
    if (showDayTag) tags.push(TSCHED_DOW_LABELS[r.dow] || '');
    if (showWeekTag) tags.push(r.week === 'odd' ? 'неч' : 'чёт');
    const subParts = [];
    if (tags.length) subParts.push(`<span class="ts-tag">${esc(tags.join(' · '))}</span>`);
    if (r.subject) subParts.push(esc(tschedShortSubject(r.subject)));
    if (r.groups) subParts.push(`<span class="ts-groups">${esc(r.groups)}</span>`);
    const subHtml = subParts.length ? `<div class="ts-meta">${subParts.join(' · ')}</div>` : '';
    const roomHtml = r.room ? roomPillHtml(r.room, r.subject) : '<span class="ts-dash">—</span>';
    return `<tr>
      <td class="ts-teacher">
        <div class="ts-name">${esc(r.teacher)}</div>
        ${subHtml}
      </td>
      <td class="ts-pair tnum"><span class="ts-pair-num">${esc(r.pair)}</span></td>
      <td class="ts-time tnum">${esc(r.time || '—')}</td>
      <td class="ts-room">${roomHtml}</td>
    </tr>`;
  }).join('');

  return `<div class="tsched-summary tnum">Показано ${visible.length} из ${rows.length} · ${plural(uniqueTeachers, 'преподаватель', 'преподавателя', 'преподавателей')}</div>
    <div class="tsched-card">
      <div class="tsched-scroll">
        <table class="tsched-table">
          <thead>
            <tr>
              <th scope="col"><button type="button" class="ts-sort${sort === 'teacher' ? ' on' : ''}" data-act="tssort" data-v="teacher">Преподаватель${arrow('teacher')}</button></th>
              <th scope="col" class="ts-pair"><button type="button" class="ts-sort${sort === 'pair' ? ' on' : ''}" data-act="tssort" data-v="pair">Пара${arrow('pair')}</button></th>
              <th scope="col" class="ts-time">Время</th>
              <th scope="col" class="ts-room"><button type="button" class="ts-sort${sort === 'room' ? ' on' : ''}" data-act="tssort" data-v="room">Кабинет${arrow('room')}</button></th>
            </tr>
          </thead>
          <tbody>${tbody}</tbody>
        </table>
      </div>
    </div>
    ${rows.length > visible.length ? `<div class="row" style="margin-top:10px"><button type="button" class="btn ghost wide" data-act="tsmore">Показать ещё (${rows.length - visible.length} осталось)</button></div>` : ''}`;
}

function viewTeacherSchedule() {
  ensureTschedCtx();
  const currentWeek = bgtuCurrentWeekForDate(todayISO());
  const todayDow = defaultTschedDow();
  const d = teacherScheduleData;
  const sub = d
    ? `${plural(d.teacherCount || d.teachers.length, 'преподаватель', 'преподавателя', 'преподавателей')} · период ${esc(d.period || '')}`
    : 'Все группы БГТУ';

  const dayBtns = [
    ['1', 'Пн'], ['2', 'Вт'], ['3', 'Ср'], ['4', 'Чт'], ['5', 'Пт'], ['6', 'Сб'], ['all', 'Все']
  ].map(([k, lbl]) => {
    const on = String(ctx.tsdow) === k;
    const isToday = k === todayDow && dowOf(todayISO()) >= 1 && dowOf(todayISO()) <= 6;
    return `<button type="button" class="ts-day${on ? ' on' : ''}${isToday ? ' is-today' : ''}" data-act="tsdow" data-v="${k}">${lbl}</button>`;
  }).join('');

  return `<div class="subhead">${subheadBack('Расписание преподавателей', sub)}</div>
    <div class="card tsched-meta">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">
        <div style="min-width:0">
          <div style="font-weight:700;font-size:14.5px">Сводное расписание БГТУ</div>
          <div class="nav-item-sub">${d?.fetchedAt ? 'Обновлено: ' + esc(new Date(d.fetchedAt).toLocaleString('ru-RU')) : (teacherScheduleLoading ? 'Загрузка снимка…' : 'Нет снимка')}</div>
        </div>
        <button type="button" class="btn sm ghost" data-act="syncteachers" ${teacherScheduleRefreshing ? 'disabled aria-busy="true"' : ''}>
          ${teacherScheduleRefreshing ? '<span class="schedule-spinner" aria-hidden="true"></span><span>Сбор с БГТУ…</span>' : icon('refresh') + '<span>Обновить</span>'}
        </button>
      </div>
      ${teacherScheduleError && d ? `<p class="hint schedule-stale" role="status" style="margin:8px 0 0">${esc(teacherScheduleError)}</p>` : ''}
    </div>

    <div class="tsched-controls">
      <div class="ts-search-wrap">
        <input type="search" id="tsq" value="${esc(ctx.tsq)}" placeholder="Преподаватель, аудитория, предмет, группа…" autocomplete="off" aria-label="Поиск по расписанию преподавателей">
        <button type="button" id="tsq-clear" class="ts-clear" data-act="tsclear" aria-label="Очистить поиск"${ctx.tsq ? '' : ' hidden'}>×</button>
      </div>

      <div class="tsched-filter-row">
        <div class="seg" role="group" aria-label="Преподаватели" style="margin:0;flex:1">
          <button type="button" class="${ctx.tsscope === 'all' ? 'on' : ''}" data-act="tsscope" data-v="all">Все</button>
          <button type="button" class="${ctx.tsscope === 'mine' ? 'on' : ''}" data-act="tsscope" data-v="mine">Мои</button>
        </div>
        <div class="seg" role="group" aria-label="Неделя" style="margin:0;flex:1.4">
          <button type="button" class="${ctx.tsweek === 'odd' ? 'on' : ''}" data-act="tsweek" data-v="odd">Неч${currentWeek === 'odd' ? ' · тек.' : ''}</button>
          <button type="button" class="${ctx.tsweek === 'even' ? 'on' : ''}" data-act="tsweek" data-v="even">Чёт${currentWeek === 'even' ? ' · тек.' : ''}</button>
          <button type="button" class="${ctx.tsweek === 'both' ? 'on' : ''}" data-act="tsweek" data-v="both">Обе</button>
        </div>
      </div>

      <div class="ts-days" role="group" aria-label="День недели">${dayBtns}</div>
    </div>

    <div id="tsched-results">${renderTeacherScheduleResultsHtml()}</div>`;
}

function bgtuEmptyText() {
  if (scheduleLoading) return 'Загружаю расписание…';
  if (window.cloudScheduleBlocked?.()) return 'Публичное расписание для этой сессии отключено — показать таблицу нечем.';
  if (S.schedule?.lastError) return 'Расписание не обновилось: ' + S.schedule.lastError + ' Показаны сохранённые данные.';
  if (!S.schedule?.fetchedAt) return 'Снимка расписания пока нет. Нажми «Обновить» выше.';
  return 'В сохранённом снимке нет ни одной пары.';
}

function bgtuSlot(time) {
  const m = String(time || '').match(/(\d{1,2}):(\d{2})\s*[-–—]\s*(\d{1,2}):(\d{2})/);
  if (m) return { s: +m[1] * 60 + +m[2], e: +m[3] * 60 + +m[4] };
  const s = String(time || '').match(/(\d{1,2}):(\d{2})/);
  return s ? { s: +s[1] * 60 + +s[2], e: +s[1] * 60 + +s[2] + 95 } : { s: 0, e: 0 };
}
function bgtuHm(min) { return String(Math.floor(min / 60)).padStart(2, '0') + ':' + String(min % 60).padStart(2, '0'); }
const BGTU_DOW_S = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'];
const BGTU_SHORT = {
  'основы российской государственности': 'ОРГ',
  'физическая культура и спорт. общая физическая подготовка': 'Физкультура',
  'физическая культура и спорт': 'Физкультура',
  'технологии личностно-профессионального развития': 'Технологии ЛПР'
};
function bgtuShortName(id, keepGroup) {
  const raw = String(subjName(id) || '').trim();
  const name = (keepGroup ? raw : raw.replace(/\s*\([^)]*\)/g, ' ')).replace(/\s+/g, ' ').trim();
  const known = BGTU_SHORT[name.toLowerCase()];
  if (known) return known;
  if (name.length <= 44) return name;
  const cut = name.slice(0, 44);
  return cut.slice(0, cut.lastIndexOf(' ') > 24 ? cut.lastIndexOf(' ') : 44).trim() + '…';
}
function bgtuTeacherShort(id) {
  if (!id) return '';
  const fio = String(formatTeacherName(teachName(id)) || '').trim();
  if (!fio || /^ваканси/i.test(fio)) return '';
  return fio.split(/\s+/)[0];
}
const BGTU_KIND = {
  'лекции': 'лекция', 'практические занятия': 'практика', 'лабораторные работы': 'лабораторная',
  'электронные лекции': 'эл. лекция', 'лекция': 'лекция', 'практика': 'практика', 'лаба': 'лабораторная',
  'лабораторная': 'лабораторная', 'семинар': 'семинар'
};
function bgtuKindLabel(kind) {
  const k = String(kind || '').trim().toLowerCase();
  return BGTU_KIND[k] || (/^[а-яё]{3,12}$/i.test(k) ? k : '');
}
function bgtuLessonKey(row) { return JSON.stringify(['subjectId', 'pair', 'time', 'kind', 'room', 'teacherId', 'subgroup'].map(k => String(row?.[k] ?? ''))); }
const atPair = (list, dow, pair) => [...new Map(list.filter(t => t.dow === dow && t.pair === pair)
  .map(t => [bgtuLessonKey(t), t])).entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, row]) => row);
function bgtuSameLesson(a, b) {
  return a.length === b.length && a.every((row, i) => bgtuLessonKey(row) === bgtuLessonKey(b[i]));
}
function bgtuWindow(list, dow, pair, maxPair, has) {
  let prev = 0, next = 0;
  for (let p = pair - 1; p >= 1; p--) if (has(list, dow, p)) { prev = p; break; }
  for (let p = pair + 1; p <= maxPair; p++) if (has(list, dow, p)) { next = p; break; }
  if (!prev || !next) return null;
  const before = atPair(list, dow, prev).map(r => bgtuSlot(r.time));
  const after = atPair(list, dow, next).map(r => bgtuSlot(r.time));
  if ([...before, ...after].some(t => !t.s || !t.e)) return null;
  const from = Math.max(...before.map(t => t.e));
  const to = Math.min(...after.map(t => t.s));
  return to > from ? { from, to, prev } : null;
}
function bgtuHalfState(list, dow, pair, maxPair, has) {
  const rows = atPair(list, dow, pair);
  if (rows.length) return { kind: 'class', rows };
  const win = bgtuWindow(list, dow, pair, maxPair, has);
  if (!win) return { kind: 'free' };
  return { kind: 'win', from: win.from, to: win.to, first: pair === win.prev + 1 };
}
function bgtuHalf(part, cur) {
  const tag = part.tag;
  const off = (tag === 'both' || tag === cur) ? '' : ' off';
  if (part.kind === 'win') {
    return `<div class="we win${tag === 'even' ? ' alt' : ''}${off}"><span>окно</span><b>${bgtuHm(part.from)}–${bgtuHm(part.to)}</b></div>`;
  }
  const rows = part.rows;
  const keepGroup = rows.length > 1;
  return `<div class="we${tag === 'both' ? ' both' : (tag === 'even' ? ' alt' : '')}${off}">`
    + rows.map(row => {
      const who = bgtuTeacherShort(row.teacherId);
      const kind = bgtuKindLabel(row.kind);
      const label = [subjName(row.subjectId), row.time, row.kind, teachName(row.teacherId), row.room, row.subgroup ? 'Подгруппа ' + row.subgroup : ''].filter(Boolean).join(' · ');
      return `<div class="wl" role="group" aria-label="${esc(label)}"><b>${esc(bgtuShortName(row.subjectId, keepGroup))}</b>`
        + (who ? `<span class="t2">${esc(who)}</span>` : '')
        + `<small class="meta">${kind ? `<span class="k">${esc(kind)}</span>` : ''}`
        + (row.room ? `<span class="r">${esc(row.room)}</span>` : '') + `</small></div>`;
    }).join('') + `</div>`;
}
function bgtuWeekTable(week) {
  const odd = bgtuTpls('odd'), even = bgtuTpls('even');
  const has = (list, dow, pair) => atPair(list, dow, pair).length > 0;
  const all = [...odd, ...even];
  const cols = [...new Set(all.map(t => t.dow))].sort((a, b) => a - b);
  const days = cols.length ? cols : [1, 2, 3, 4, 5, 6];
  const maxPair = all.reduce((m, t) => Math.max(m, t.pair), 0);
  const timesByPair = {};
  all.forEach(t => { (timesByPair[t.pair] ??= new Set()).add(String(t.time || '')); });
  const todayDow = isoDowOf(todayISO());

  const rows = [];
  let skipped = [];
  const keepsPair = p => days.some(d => has(odd, d, p) || has(even, d, p))
    || days.some(d => bgtuWindow(odd, d, p, maxPair, has) || bgtuWindow(even, d, p, maxPair, has));
  for (let p = 1; p <= maxPair; p++) {
    if (keepsPair(p)) {
      if (skipped.length) { rows.push({ skipped }); skipped = []; }
      rows.push({ pair: p });
    } else skipped.push(p);
  }
  if (skipped.length) rows.push({ skipped });
  if (!rows.some(r => r.pair)) return '<p class="hint">В расписании нет ни одной пары.</p>';

  let h = `<div class="bwside"><ul class="legend">`
    + `<li><span class="lg w${week === 'odd' ? ' cur' : ''}">н</span>нечётная неделя — сверху</li>`
    + `<li><span class="lg c${week === 'even' ? ' cur' : ''}">ч</span>чётная неделя — снизу</li>`
    + `</ul></div>`
    + `<div class="bwframe"><div class="bwframe-bg" aria-hidden="true"><span class="bw-orb o1"></span><span class="bw-orb o2"></span><span class="bw-orb o3"></span></div><div class="bwscroll" tabindex="0" role="region" aria-label="Недельное расписание, прокручивается вбок"><table class="bw" style="--bwcols:${days.length}"><caption class="sr-only">Расписание на нечётную и чётную недели</caption>`
    + '<thead><tr><th class="pcol">Пара</th>';
  for (const dow of days) {
    const isToday = dow === todayDow;
    const n = list => new Set(list.filter(t => t.dow === dow).map(t => t.pair)).size;
    h += `<th scope="col" class="${isToday ? 'today' : ''}"><b>${BGTU_DOW_S[dow - 1].toUpperCase()}</b>`
      + `<small>${isToday ? 'сегодня' : n(odd) + '/' + n(even) + ' н/ч'}</small></th>`;
  }
  h += '</tr></thead><tbody>';

  let prevOcc = null;
  rows.forEach((row, ri) => {
    if (row.skipped) {
      const list = row.skipped;
      const label = list.length > 1 ? list[0] + '–' + list[list.length - 1] : String(list[0]);
      h += `<tr class="gaprow"><th class="pcol" scope="row">${label}</th><td colspan="${days.length}">пар нет</td></tr>`;
      prevOcc = null;
      return;
    }
    const occ = days.map(d => has(odd, d, row.pair) || has(even, d, row.pair));
    const times = timesByPair[row.pair];
    const slot = times && times.size === 1 ? bgtuSlot([...times][0]) : null;
    const pre = rows[ri + 1] && rows[ri + 1].skipped;
    h += `<tr${pre ? ' class="pre"' : ''}><th class="pcol" scope="row"><b>${row.pair}</b>`
      + (slot && slot.s ? `<small>${bgtuHm(slot.s)}<i>${bgtuHm(slot.e)}</i></small>` : times && times.size > 1 ? '<small>разное<br>время</small>' : '') + `</th>`;
    days.forEach((dow, di) => {
      const o = bgtuHalfState(odd, dow, row.pair, maxPair, has);
      const e = bgtuHalfState(even, dow, row.pair, maxPair, has);
      let parts = [];
      if (o.kind === 'class' && e.kind === 'class' && bgtuSameLesson(o.rows, e.rows)) {
        parts = [{ tag: 'both', kind: 'class', rows: o.rows }];
      } else {
        if (o.kind === 'class') parts.push({ tag: 'odd', kind: 'class', rows: o.rows });
        else if (o.kind === 'win' && o.first) parts.push({ tag: 'odd', kind: 'win', from: o.from, to: o.to });
        if (e.kind === 'class') parts.push({ tag: 'even', kind: 'class', rows: e.rows });
        else if (e.kind === 'win' && e.first) parts.push({ tag: 'even', kind: 'win', from: e.from, to: e.to });
      }
      const cls = [];
      if (dow === todayDow) cls.push('today');
      if (!parts.length) {
        cls.push('gap');
      } else {
        if (di > 0 && !occ[di - 1]) cls.push('el');
        if (prevOcc && !prevOcc[di]) cls.push('et');
      }
      h += `<td class="${cls.join(' ')}"><div class="wc">${parts.map(p => bgtuHalf(p, week)).join('')}</div></td>`;
    });
    prevOcc = occ;
    h += '</tr>';
  });
  return h + `</tbody></table></div></div>`;
}

/* ============================ ПРЕПОДАВАТЕЛИ, СПРАВОЧНИКИ, ШАБЛОН ============================ */
let teacherDirectory = {};
function formatTeacherName(value) {
  const name = String(value || '').trim().replace(/\s+/g, ' ');
  const match = name.match(/^(\S+)\s+(.+)$/);
  if (!match) return name;
  const parts = match[2].match(/[А-ЯЁA-Z][а-яёa-z]*/giu);
  return parts?.length ? match[1] + ' ' + parts.map(part => part[0].toUpperCase() + '.').join('') : name;
}
const teacherKey = name => String(name || '').replace(/\s+/g, '').toLowerCase();
let teachersLoadPromise;
function loadTeachers() {
  if (teachersLoadPromise) return teachersLoadPromise;
  teachersLoadPromise = (async () => {
    const university = window.STAROSTA_UNIVERSITY || 'bgtu';
    const cacheKey = 'starosta.public-teachers.v1:' + university;
    const valid = rows => Array.isArray(rows) && rows.every(row => row && ['short_name', 'full_name', 'url'].every(key => typeof row[key] === 'string'));
    const apply = rows => {
      teacherDirectory = Object.fromEntries(rows.map(row => [teacherKey(row.short_name), { full: row.full_name, url: row.url }]));
      render();
    };
    try {
      const cached = JSON.parse(localStorage.getItem(cacheKey));
      if (cached && valid(cached.rows)) {
        apply(cached.rows);
        if (Date.now() - cached.at >= 0 && Date.now() - cached.at < 24 * 60 * 60 * 1000) return;
      }
    } catch {}
    try {
      const path = '/rest/v1/teachers?select=short_name,full_name,url&university=eq.' + encodeURIComponent(university);
      const res = await window.starostaSupabaseFetch(path, { headers: { apikey: window.STAROSTA_SUPABASE_KEY } });
      if (!res.ok) return;
      const rows = await res.json();
      if (!valid(rows)) return;
      apply(rows);
      try { localStorage.setItem(cacheKey, JSON.stringify({ at: Date.now(), rows })); } catch {}
    } catch {}
  })();
  return teachersLoadPromise;
}
function teacherDetails(name) {
  const info = teacherDirectory[teacherKey(name)];
  if (!info) return '';
  const href = safeTeacherUrl(info.url);
  return `<div class="nav-item-sub">${esc(info.full)}${href ? ` · <a href="${esc(href)}" target="_blank" rel="noopener noreferrer">Страница БГТУ ↗</a>` : ''}</div>`;
}
function subjectTeachers(subjectId) {
  const teachers = new Map();
  for (const row of S.tpl || []) {
    if (row.subjectId !== subjectId || !row.teacherId) continue;
    const name = teachName(row.teacherId); if (!name) continue;
    if (!teachers.has(name)) teachers.set(name, new Set());
    if (row.kind) teachers.get(name).add(row.kind);
  }
  return [...teachers].map(([name, kinds]) => `<div class="nav-item-sub">${esc(formatTeacherName(name))}${kinds.size ? ' — ' + esc([...kinds].join(', ')) : ''}</div>`).join('');
}

function viewDir() {
  const isT = ctx.dir === 'teachers';
  const items = isT ? S.teachers : S.subjects;
  let h = `<div class="subhead">${subheadBack(isT ? 'Преподаватели' : 'Предметы', plural(items.length, 'запись', 'записи', 'записей'))}</div>`;
  if (!items.length) h += `<div class="empty">Пусто. Добавь вручную или отсканируй список.</div>`;
  else {
    h += `<ul class="grouplist">`;
    items.forEach((it, i) => {
      const label = isT ? formatTeacherName(it.fio) : it.name;
      const sub = isT ? (it.dept || '') : (it.control || '');
      h += `<li class="card-pad-item" data-id="${esc(it.id)}">
        <div class="stu-top">
          <span class="stu-num tnum">${i + 1}</span>
          <div class="stu-info">
            <div class="stu-name" style="font-weight:600">${esc(label)}</div>
            ${sub ? `<div class="nav-item-sub">${esc(sub)}</div>` : ''}
            ${isT ? teacherDetails(it.fio) : subjectTeachers(it.id)}
          </div>
          <span class="marks" style="gap:6px">
            <button type="button" class="iconbtn" data-act="editdir" data-id="${esc(it.id)}" aria-label="Изменить: ${esc(label)}">${icon('edit')}</button>
            <button type="button" class="iconbtn" data-act="deldir" data-id="${esc(it.id)}" aria-label="Удалить: ${esc(label)}">${icon('trash')}</button>
          </span>
        </div>
      </li>`;
    });
    h += `</ul>`;
  }
  h += `<div class="row"><button type="button" class="btn wide" data-act="adddir">${icon('plus')}<span>Добавить</span></button></div>`;
  return h;
}

function viewTpl() {
  let h = `<div class="subhead">${subheadBack('Шаблон недели', 'Постоянное расписание')}</div>`;
  if (!S.tpl.length) h += `<div class="empty">Шаблон пуст.</div>`;
  [1, 2, 3, 4, 5, 6, 7].forEach(d => {
    const rows = S.tpl.filter(t => t.dow === d).sort((a, b) => a.pair - b.pair);
    if (!rows.length) return;
    h += `<div class="section-label">${DOW[d % 7]}</div><ul class="grouplist">`;
    rows.forEach(t => {
      const tm = lessonTimes(t);
      h += `<li class="lesson-li">
        <div class="lesson-main">
          <span class="l-time tnum"><span class="l-pair">${esc(t.pair)} пара</span><span class="l-start">${esc(tm.start)}</span>${tm.end ? `<span class="l-end">${esc(tm.end)}</span>` : ''}</span>
          <span class="l-body">
            <span class="l-subj">${esc(subjName(t.subjectId))}</span>
            <span class="l-meta">${esc(t.kind || '')}${t.week ? `<span class="chip">${t.week === 'even' ? 'чёт' : 'неч'}</span>` : ''}</span>
          </span>
        </div>
        <div class="l-right" style="padding:8px 12px 8px 4px;flex-direction:row;align-items:center;gap:8px">
          ${t.room ? `<span class="room-pill">${esc(t.room)}</span>` : ''}
          <button type="button" class="iconbtn" data-act="deltpl" data-id="${esc(t.id)}" aria-label="Убрать из шаблона">${icon('trash')}</button>
        </div>
      </li>`;
    });
    h += `</ul>`;
  });
  h += `<div class="row"><button type="button" class="btn wide" data-act="addtpl">${icon('plus')}<span>Пара в шаблон</span></button></div>`;
  return h;
}

/* ---------- ИМПОРТ / СКАНЕР ---------- */
const IMPORT_MODES = {
  people: { t: 'Список людей', hint: 'Одна строка — один человек. Номера в начале строки убираются сами.' },
  teachers: { t: 'Список преподавателей', hint: 'ФИО, а после тире — кафедра или предмет. Тире можно не ставить.' },
  subjects: { t: 'Список предметов', hint: 'Одна строка — один предмет. После тире можно указать зачёт или экзамен.' },
  marks: { t: 'Отметки из журнала', hint: 'Фамилия, а рядом Н, У, плюс или минус. Фамилии сопоставятся с группой автоматически.' }
};
function viewImport() {
  const mode = ctx.imode || 'people';
  const m = IMPORT_MODES[mode];
  let h = `<div class="subhead">
    ${subheadBack('Сканировать', m.t)}
    <div class="field" style="margin:10px 0 0"><label for="imode">Что импортируем</label><select id="imode">
      ${Object.entries(IMPORT_MODES).map(([k, v]) => `<option value="${k}"${k === mode ? ' selected' : ''}>${v.t}</option>`).join('')}
    </select></div>
  </div>
  <p class="hint">На iPhone можно навести камеру на лист, скопировать через «Живой текст» и вставить сюда — либо распознать фото прямо в приложении.</p>
  <div class="field"><textarea id="raw" placeholder="Вставь сюда текст со скана" aria-label="Текст со скана">${esc(ctx.raw || '')}</textarea></div>
  <div class="row">
    <button type="button" class="btn ghost grow" data-act="ocr">Распознать фото</button>
    <button type="button" class="btn grow" data-act="parse">Разобрать</button>
  </div>
  <div id="ocrbox"></div>
  <p class="hint">${m.hint}</p>`;

  if (ctx.rows && ctx.rows.length) {
    h += `<div class="section-label">Проверь перед импортом</div><div class="card"><table class="prev">`;
    ctx.rows.forEach((r, i) => {
      h += `<tr>
        <td class="st"><button type="button" class="iconbtn" data-act="togglerow" data-i="${i}">${r.on ? '✓' : '·'}</button></td>
        <td>${esc(r.text)}${r.match ? `<br><small>→ ${esc(r.match.fio)}${r.status ? ' · ' + ({ n: 'Н — прогул', u: 'У — уважительная', ok: 'был на паре' }[r.status] || '') : ''}</small>`
          : r.needMatch ? `<br><small class="bad-text">не нашёл такого в группе</small>` : ''}</td>
      </tr>`;
    });
    h += `</table></div><div class="row"><button type="button" class="btn wide" data-act="doimport">Импортировать ${ctx.rows.filter(r => r.on).length}</button></div>`;
  }
  if (ctx.imode === 'marks') {
    const ls = lessonsOn(curDate);
    h += `<div class="card"><div class="field" style="margin-bottom:0">
      <label for="import-lesson">Куда поставить отметки</label>
      ${ls.length ? `<select id="import-lesson" data-act="importlesson">
        ${ls.map(l => `<option value="${l.id}"${ctx.importLesson === l.id ? ' selected' : ''}>${l.pair} пара · ${esc(subjName(l.subjectId))}${l.time ? ' · ' + esc(l.time) : ''}</option>`).join('')}
      </select>` : `<p class="hint" style="margin:0">На ${esc(fmtDate(curDate))} пар нет — сначала добавь пару во вкладке «Сегодня».</p>`}
    </div></div>`;
    if (!ctx.importLesson && ls.length) ctx.importLesson = ls[0].id;
  }
  return h;
}
function parseRaw() {
  const mode = ctx.imode || 'people';
  const lines = String(ctx.raw || '').split(/\n+/).map(x => x.trim()).filter(Boolean);
  const rows = [];
  lines.forEach(line => {
    const t = line.replace(/^\s*\d+\s*[.)|]?\s*/, '').trim();
    if (!t) return;
    if (mode === 'marks') {
      let status = 'n', fio = t;
      const tail = t.match(/(.+?)[\s|:;,]+([НнHhУуNn+\-–—✓✗xXхХ])\s*$/);
      if (tail) {
        fio = tail[1]; const c = tail[2].toLowerCase();
        if ('уu'.includes(c)) status = 'u';
        else if ('+✓'.includes(c)) status = 'ok';
        else status = 'n';
      }
      const match = matchStudent(fio);
      rows.push({ text: t, fio: fio.trim(), status, match, needMatch: true, on: !!match });
    } else if (mode === 'people') {
      if (t.split(/\s+/).length < 2) return;
      rows.push({ text: t, fio: t, on: true });
    } else if (mode === 'teachers') {
      const [fio, rest] = t.split(/\s+[—–-]\s+/);
      rows.push({ text: t, fio: fio.trim(), dept: (rest || '').trim(), on: true });
    } else {
      const [name, rest] = t.split(/\s+[—–-]\s+/);
      rows.push({ text: t, name: name.trim(), control: (rest || '').trim(), on: true });
    }
  });
  ctx.rows = rows;
  if (!rows.length) toast('Ничего не разобрал — проверь текст');
}
function doImport() {
  const mode = ctx.imode || 'people';
  const rows = (ctx.rows || []).filter(r => r.on);
  if (!rows.length) return toast('Нечего импортировать');
  if (mode === 'people') {
    rows.forEach(r => { if (!matchStudent(r.fio)) S.students.push({ id: uid('s'), fio: r.fio, phone: '', tg: '', note: '' }); });
    S.students.sort((a, b) => a.fio.localeCompare(b.fio, 'ru'));
    toast('Список группы обновлён');
  } else if (mode === 'teachers') {
    rows.forEach(r => {
      if (!S.teachers.some(t => norm(surname(t.fio)) === norm(surname(r.fio)))) {
        S.teachers.push({ id: uid('t'), fio: r.fio, dept: r.dept || '', contact: '', note: '' });
      }
    });
    toast('Преподаватели добавлены');
  } else if (mode === 'subjects') {
    rows.forEach(r => {
      if (!S.subjects.some(p => norm(p.name) === norm(r.name))) {
        S.subjects.push({ id: uid('p'), name: r.name, control: r.control || '', teacherId: '' });
      }
    });
    toast('Предметы добавлены');
  } else {
    const ls = lessonsOn(curDate);
    if (!ls.length) return toast('На ' + fmtDate(curDate) + ' пар нет');
    const l = ls.find(x => x.id === ctx.importLesson) || ls[0];
    const a = attOf(l.id);
    let k = 0;
    rows.forEach(r => {
      if (!r.match) return;
      if (r.status === 'ok') delete a[r.match.id]; else a[r.match.id] = r.status;
      k++;
    });
    toast(`Отмечено ${k} на паре: ${subjName(l.subjectId)}`);
  }
  ctx.rows = null; ctx.raw = '';
  save(); render();
}
async function runOCR() {
  const inp = document.getElementById('ocr-upload') || document.createElement('input');
  inp.type = 'file'; inp.accept = 'image/*';
  inp.id = 'ocr-upload'; inp.hidden = true; document.body.appendChild(inp);
  inp.onchange = async () => {
    const f = inp.files[0]; inp.value = ''; if (!f) return;
    const box = $('ocrbox');
    box.innerHTML = `<div class="card"><div class="hint">Готовлю распознавание…</div><progress id="pg" value="0" max="1" style="width:100%"></progress></div>`;
    try {
      if (!window.Tesseract) {
        await new Promise((res, rej) => {
          const s = document.createElement('script');
          s.src = new URL('../vendor/ocr/tesseract.min.js', document.baseURI).href;
          s.onload = res; s.onerror = () => rej(new Error('нет сети'));
          document.head.appendChild(s);
        });
      }
      const assetBase = new URL('../vendor/ocr/', document.baseURI).href;
      const worker = await Tesseract.createWorker('rus', 1, {
        workerPath: assetBase + 'worker.min.js',
        corePath: assetBase, langPath: assetBase, workerBlobURL: true,
        logger: m => {
          const pg = $('pg'); if (pg && m.progress != null) pg.value = m.progress;
          const b = $('ocrbox').querySelector('.hint'); if (b) b.textContent = m.status === 'recognizing text' ? 'Читаю текст…' : 'Загружаю словарь…';
        }
      });
      let r;
      try { await worker.setParameters({ user_defined_dpi: '300' }); r = await worker.recognize(f); } finally { await worker.terminate(); }
      ctx.raw = r.data.text;
      parseRaw(); render();
      toast('Распознал — проверь строки');
    } catch (e) {
      box.innerHTML = `<div class="card"><div class="hint">Не вышло: ${esc(e.message)}.<br>Словарь качается один раз при первом запуске — нужен интернет.</div></div>`;
    }
  };
  inp.click();
}

/* ============================ ДЕЙСТВИЯ ============================ */
document.addEventListener('click', async e => {
  if (e.target.closest('a[href]')) return;
  const nb = e.target.closest('#nav button[data-tab]');
  if (nb) { tab = nb.dataset.tab; view = null; ctx = {}; return render(); }
  const btn = e.target.closest('[data-act]');
  if (!btn) return;
  const act = btn.dataset.act;
  const li = e.target.closest('li[data-id]');
  const sid = li ? li.dataset.id : null;

  switch (act) {
    case 'back': view = null; ctx = { ...ctx, rows: null }; break;
    case 'settodaymode': todayMode = btn.dataset.v === 'week' ? 'week' : 'day'; break;
    case 'setweekfilter': weekFilter = btn.dataset.v || 'auto'; break;
    case 'settheme': applyTheme(btn.dataset.v, true); break;
    case 'pickday': curDate = btn.dataset.date; break;
    case 'dshift': curDate = addDaysISO(curDate, +btn.dataset.v); break;
    case 'today': curDate = todayISO(); break;

    case 'openatt': {
      ctx.lesson = btn.dataset.id;
      ctx.attFilter = 'all';
      ctx.aq = '';
      if (isDesktopSplit() && view === null && tab === 'pairs') {
        document.querySelectorAll('.lesson-li').forEach(el => el.classList.toggle('is-selected', el.dataset.lessonId === ctx.lesson));
        const pane = $('split-att');
        if (pane) {
          pane.innerHTML = renderAttPane(ctx.lesson, false);
          pulseClass(pane, 'v3-enter-pane', 240);
          return;
        }
      }
      view = 'att';
      break;
    }
    case 'attfilter': {
      ctx.attFilter = btn.dataset.v || 'all';
      document.querySelectorAll('[data-att-pills] .fpill').forEach(b => b.classList.toggle('on', b.dataset.v === ctx.attFilter));
      applyAttListFilter(ctx.lesson);
      return;
    }
    case 'mark': {
      const a = attOf(ctx.lesson); const v = btn.dataset.v;
      if (a[sid] === v) delete a[sid]; else a[sid] = v;
      save();
      patchAttDOM(ctx.lesson, sid);
      return;
    }
    case 'clearatt': if (await askConfirm('Снять все отметки на этой паре?', { danger: true })) {
      S.att[ctx.lesson] = {}; save();
      if (isDesktopSplit() && view === null) {
        const pane = $('split-att');
        if (pane) pane.innerHTML = renderAttPane(ctx.lesson, false);
        patchAttDOM(ctx.lesson, null);
        return;
      }
    } break;
    case 'attreport': {
      const l = S.lessons.find(x => x.id === ctx.lesson);
      if (!l) return;
      const a = S.att[l.id] || {};
      const nn = S.students.filter(s => a[s.id] === 'n'), uu = S.students.filter(s => a[s.id] === 'u');
      copy(`${S.group} · ${fmtDate(l.date)} · ${l.pair} пара · ${subjName(l.subjectId)}\n`
        + `Отсутствовали (Н): ${nn.length ? nn.map(s => initials(s.fio)).join(', ') : 'нет'}\n`
        + `По уважительной (У): ${uu.length ? uu.map(s => initials(s.fio)).join(', ') : 'нет'}\n`
        + `Присутствовало: ${S.students.length - nn.length - uu.length} из ${S.students.length}`, 'Отчёт в буфере');
      return;
    }
    case 'addlesson': {
      if (!S.subjects.length) return toast('Сначала добавь предметы в разделе «Ещё»');
      const f = await askForm({
        title: 'Новая пара', submit: 'Добавить', fields: [
          { name: 'subjectId', label: 'Предмет', type: 'select', options: S.subjects.map(p => ({ value: p.id, label: p.name })), required: true },
          { name: 'pair', label: 'Номер пары', type: 'number', value: '1', min: 1, max: 8, required: true },
          { name: 'kind', label: 'Тип занятия', type: 'select', options: KINDS.map(k => ({ value: k, label: k })), value: 'практика' },
          { name: 'teacherId', label: 'Преподаватель', type: 'select', options: [{ value: '', label: '— не указан —' }, ...S.teachers.map(t => ({ value: t.id, label: formatTeacherName(t.fio) }))] },
          { name: 'room', label: 'Аудитория', type: 'text', placeholder: 'например, А213' },
          { name: 'date', label: 'Дата', type: 'date', value: curDate, required: true }
        ]
      });
      if (!f) return;
      const pairNum = Math.min(8, Math.max(1, Math.round(+f.pair) || 1));
      const newL = { id: uid('l'), date: f.date, pair: pairNum, subjectId: f.subjectId, kind: f.kind || '', room: f.room.trim(), teacherId: f.teacherId || '' };
      S.lessons.push(newL);
      if (f.date !== curDate) curDate = f.date;
      ctx.lesson = newL.id;
      save(); break;
    }
    case 'editlesson': {
      const l = S.lessons.find(x => x.id === btn.dataset.id);
      if (!l) return;
      if (!S.subjects.length) return toast('Сначала добавь предметы в разделе «Ещё»');
      const f = await askForm({
        title: 'Изменить пару', submit: 'Сохранить', fields: [
          { name: 'subjectId', label: 'Предмет', type: 'select', options: S.subjects.map(p => ({ value: p.id, label: p.name })), value: l.subjectId, required: true },
          { name: 'pair', label: 'Номер пары', type: 'number', value: String(l.pair), min: 1, max: 8, required: true },
          { name: 'kind', label: 'Тип занятия', type: 'select', options: [{ value: '', label: '— не указан —' }, ...[...new Set([...KINDS, ...(l.kind ? [l.kind] : [])])].map(k => ({ value: k, label: k }))], value: l.kind || '' },
          { name: 'teacherId', label: 'Преподаватель', type: 'select', options: [{ value: '', label: '— не указан —' }, ...S.teachers.map(t => ({ value: t.id, label: formatTeacherName(t.fio) }))], value: l.teacherId || '' },
          { name: 'room', label: 'Аудитория', type: 'text', value: l.room || '', placeholder: 'например, А213' },
          { name: 'date', label: 'Дата', type: 'date', value: l.date, required: true }
        ]
      });
      if (!f) return;
      const origDate = l.date;
      const origPair = l.pair;
      if (l.source === 'bgtu') {
        skipBgtuLesson(origDate, l);
        l.source = 'manual';
      }
      l.subjectId = f.subjectId;
      l.pair = Math.min(8, Math.max(1, Math.round(+f.pair) || l.pair));
      if (l.pair !== origPair) {
        const slot = PAIR_SLOTS[l.pair];
        l.time = slot ? `${slot[0]} - ${slot[1]}` : '';
      }
      l.kind = f.kind || ''; l.teacherId = f.teacherId || ''; l.room = f.room.trim();
      if (f.date !== l.date) { l.date = f.date; if (l.date !== curDate) { curDate = l.date; view = null; } }
      save(); break;
    }
    case 'dellesson': if (await askConfirm('Удалить пару вместе с отметками?', { danger: true })) {
      const id = btn.dataset.id;
      const victim = S.lessons.find(l => l.id === id);
      if (victim && victim.source === 'bgtu') skipBgtuLesson(victim.date, victim);
      S.lessons = S.lessons.filter(l => l.id !== id);
      delete S.att[id];
      if (ctx.lesson === id) { ctx.lesson = null; view = null; }
      save();
    } break;
    case 'fromtpl': {
      const d = isoDowOf(curDate);
      const selectedWeek = bgtuCurrentWeekForDate(curDate);
      const rows = S.tpl.filter(t => t.dow === d && (!t.week || t.week === selectedWeek));
      if (!rows.length) return toast('В шаблоне нет пар на ' + DOW[d % 7]);
      let k = 0;
      rows.forEach(t => {
        if (S.lessons.some(l => l.date === curDate && l.pair === t.pair)) return;
        S.lessons.push({ id: uid('l'), date: curDate, pair: t.pair, subjectId: t.subjectId, kind: t.kind, room: t.room, teacherId: t.teacherId || '', week: t.week || selectedWeek, time: t.time || '', source: t.source === 'bgtu' ? 'bgtu' : 'manual' });
        k++;
      });
      save(); toast(k ? `Добавлено пар: ${k}` : 'Уже всё стоит'); break;
    }
    case 'daysum': {
      const ls = lessonsOn(curDate);
      if (!ls.length) return toast('Пар нет');
      let txt = `${S.group} · ${fmtDate(curDate)}\n`;
      ls.forEach(l => {
        const a = S.att[l.id] || {};
        const nn = S.students.filter(s => a[s.id] === 'n').map(s => initials(s.fio));
        const uu = S.students.filter(s => a[s.id] === 'u').map(s => initials(s.fio));
        txt += `\n${l.pair} пара — ${subjName(l.subjectId)}\n  Н: ${nn.join(', ') || 'нет'}\n  У: ${uu.join(', ') || 'нет'}\n`;
      });
      copy(txt, 'Отчёт за день в буфере'); return;
    }

    case 'openwork': view = 'work'; ctx.work = btn.dataset.id; ctx.q = ''; ctx.openNote = null; break;
    case 'smark': {
      const m = subsOf(ctx.work); const c = m[sid] || (m[sid] = { s: null, mark: '', note: '' });
      c.s = c.s === btn.dataset.v ? null : btn.dataset.v;
      save(); patchWorkDOM(ctx.work, sid, true); return;
    }
    case 'opennote': {
      const nl = li.querySelector('.noteline');
      const opened = nl.classList.toggle('open');
      btn.classList.toggle('open', opened);
      ctx.openNote = opened ? sid : null;
      const i = nl.querySelector('input'); if (opened && i) i.focus();
      return;
    }
    case 'addwork': {
      if (!S.subjects.length) return toast('Сначала добавь предметы в разделе «Ещё»');
      const f = await askForm({
        title: 'Новая работа', submit: 'Добавить', fields: [
          { name: 'subjectId', label: 'Предмет', type: 'select', options: S.subjects.map(p => ({ value: p.id, label: p.name })), required: true },
          { name: 'name', label: 'Название работы', type: 'text', value: 'Лабораторная 1', required: true },
          { name: 'due', label: 'Дедлайн', type: 'date', hint: 'Можно оставить пустым' }
        ]
      });
      if (!f) return;
      S.works.push({ id: uid('w'), subjectId: f.subjectId, name: f.name.trim(), due: f.due || '' }); save(); break;
    }
    case 'editwork': {
      const w = S.works.find(x => x.id === (btn.dataset.id || ctx.work));
      if (!w) return;
      const f = await askForm({
        title: 'Изменить работу', submit: 'Сохранить', fields: [
          { name: 'subjectId', label: 'Предмет', type: 'select', options: S.subjects.map(p => ({ value: p.id, label: p.name })), value: w.subjectId, required: true },
          { name: 'name', label: 'Название работы', type: 'text', value: w.name, required: true },
          { name: 'due', label: 'Дедлайн', type: 'date', value: w.due || '', hint: 'Можно оставить пустым' }
        ]
      });
      if (!f) return;
      w.subjectId = f.subjectId; w.name = f.name.trim(); w.due = f.due || ''; save(); break;
    }
    case 'delwork': if (await askConfirm('Удалить работу вместе с отметками?', { danger: true })) {
      delete S.subs[ctx.work]; S.works = S.works.filter(w => w.id !== ctx.work); view = null; save();
    } break;
    case 'workreport': {
      const w = S.works.find(x => x.id === ctx.work);
      if (!w) return;
      const m = S.subs[w.id] || {};
      const line = s => {
        const c = m[s.id] || {};
        return `${c.s === 'y' ? '+' : c.s === 'n' ? '−' : '·'} ${s.fio}` + ((c.mark || c.note) ? ' — ' + [c.mark, c.note].filter(Boolean).join(' · ') : '');
      };
      copy(`${S.group} · ${w.name} (${subjName(w.subjectId)})\n` + S.students.map(line).join('\n'), 'Отчёт в буфере'); return;
    }

    case 'openfund': view = 'fund'; ctx.fund = btn.dataset.id; ctx.openPay = null; break;
    case 'pay': {
      const f = S.funds.find(x => x.id === ctx.fund);
      if (!f || !sid) return;
      const p = paysOf(f.id);
      p[sid] = (p[sid] || 0) >= (f.per || 0) ? 0 : (f.per || 0);
      save(); patchFundDOM(ctx.fund, sid, true); return;
    }
    case 'openpay': {
      const nl = li.querySelector('.noteline');
      const opened = nl.classList.toggle('open');
      ctx.openPay = opened ? sid : null;
      const i = nl.querySelector('input'); if (opened && i) i.focus();
      return;
    }
    case 'addfund': {
      const f = await askForm({
        title: 'Новый сбор', submit: 'Создать', fields: [
          { name: 'name', label: 'На что собираем', type: 'text', value: 'На нужды группы', required: true },
          { name: 'per', label: 'Сумма с человека, ₽', type: 'number', value: '200', min: 1, max: 1000000, required: true, inputmode: 'numeric' }
        ]
      });
      if (!f) return;
      S.funds.push({ id: uid('f'), name: f.name.trim(), per: +f.per || 0 }); save(); break;
    }
    case 'editfund': {
      const fund = S.funds.find(x => x.id === (btn.dataset.id || ctx.fund));
      if (!fund) return;
      const f = await askForm({
        title: 'Изменить сбор', submit: 'Сохранить', fields: [
          { name: 'name', label: 'Название сбора', type: 'text', value: fund.name, required: true },
          { name: 'per', label: 'Сумма с человека, ₽', type: 'number', value: String(fund.per || 0), min: 1, max: 1000000, required: true, inputmode: 'numeric' }
        ]
      });
      if (!f) return;
      fund.name = f.name.trim(); fund.per = +f.per || 0; save(); break;
    }
    case 'delfund': if (await askConfirm('Удалить сбор?', { danger: true })) {
      delete S.pays[ctx.fund]; S.funds = S.funds.filter(f => f.id !== ctx.fund); view = null; save();
    } break;
    case 'fundreport': {
      const f = S.funds.find(x => x.id === ctx.fund);
      if (!f) return;
      const p = S.pays[f.id] || {};
      const debt = S.students.filter(s => (p[s.id] || 0) < (f.per || 0));
      copy(`${S.group} · ${f.name} — по ${f.per} ₽\nНе сдали (${debt.length}): `
        + (debt.map(s => initials(s.fio) + ((p[s.id] || 0) ? ` (${p[s.id]})` : '')).join(', ') || 'нет'), 'Список должников в буфере'); return;
    }

    case 'openstud': view = 'student'; ctx.stud = btn.dataset.id; break;
    case 'addstud': {
      const f = await askForm({
        title: 'Новый человек в группе', submit: 'Добавить', fields: [
          { name: 'fio', label: 'ФИО полностью', type: 'text', required: true, autocomplete: 'off' },
          { name: 'phone', label: 'Телефон', type: 'tel', placeholder: '+7 900 000-00-00', autocomplete: 'off' },
          { name: 'tg', label: 'Телеграм', type: 'text', placeholder: '@username', autocomplete: 'off' },
          { name: 'note', label: 'Заметка', type: 'text', placeholder: 'подгруппа, староста…' }
        ]
      });
      if (!f) return;
      S.students.push({ id: uid('s'), fio: f.fio.trim(), phone: f.phone.trim(), tg: f.tg.trim(), note: f.note.trim() });
      S.students.sort((a, b) => a.fio.localeCompare(b.fio, 'ru')); save(); break;
    }
    case 'delstud': if (await askConfirm('Удалить человека из группы?', { danger: true })) {
      const delId = ctx.stud;
      S.students = S.students.filter(x => x.id !== delId);
      Object.values(S.att || {}).forEach(m => { if (m) delete m[delId]; });
      Object.values(S.subs || {}).forEach(m => { if (m) delete m[delId]; });
      Object.values(S.pays || {}).forEach(m => { if (m) delete m[delId]; });
      if (S.duty?.log) S.duty.log = S.duty.log.filter(r => r.studentId !== delId);
      if (S.students.length) S.duty.idx = (S.duty.idx || 0) % S.students.length; else S.duty.idx = 0;
      view = null; save();
    } break;
    case 'msgstud': {
      const s = stud(ctx.stud);
      if (!s) return;
      const { n, u } = missCount(s.id); const dw = debtWorks(s.id);
      copy(`${s.fio}\nПропуски: ${n} Н, ${u} У\nНе сдано: ${dw.length ? dw.map(w => w.name).join(', ') : 'всё сдано'}\nДолг по сборам: ${fundDebt(s.id)} ₽`, 'Сводка в буфере'); return;
    }
    case 'dutynext': {
      const s = S.students[S.duty.idx % S.students.length];
      if (s) { S.duty.log.push({ date: todayISO(), studentId: s.id }); S.duty.idx = (S.duty.idx + 1) % S.students.length; save(); toast('Дежурный обновлён'); }
      break;
    }
    case 'risk': {
      const bad = S.students.filter(s => missCount(s.id).n >= S.limit);
      copy(`${S.group} · ${S.limit}+ прогулов\n` + (bad.length ? bad.map(s => `${initials(s.fio)} — ${missCount(s.id).n} Н`).join('\n') : 'таких нет'),
        bad.length ? `Под угрозой: ${bad.length}` : 'Все в порядке'); return;
    }

    case 'goimport': view = 'import'; ctx = { imode: 'people', raw: '', rows: null }; break;
    case 'cloudlogin': window.openCloudLogin?.(); return;
    case 'cloudtools': window.openCloudTools?.(); return;
    case 'cloudconflict': window.openCloudConflict?.(); return;
    case 'syncbgtu': refreshBGTU(); return;
    case 'gobgtu': view = 'bgtu'; break;
    case 'goteacherschedule':
      view = 'tsched'; ctx = {}; ensureTschedCtx();
      if (!teacherScheduleData && !teacherScheduleLoading) {
        teacherScheduleLoading = true;
        setTimeout(() => { teacherScheduleLoading = false; void loadTeacherSchedules(false); }, 0);
      }
      break;
    case 'syncteachers': void loadTeacherSchedules(!!teacherScheduleData); return;
    case 'tsscope': ctx.tsscope = btn.dataset.v; ctx.tslimit = 200; break;
    case 'tsweek': ctx.tsweek = btn.dataset.v; ctx.tslimit = 200; break;
    case 'tsdow': ctx.tsdow = btn.dataset.v; ctx.tslimit = 200; break;
    case 'tssort': ctx.tssort = btn.dataset.v; break;
    case 'tsalldays': ctx.tsdow = 'all'; ctx.tslimit = 200; break;
    case 'tsmore': ctx.tslimit = (ctx.tslimit || 200) + 200; break;
    case 'tsclear': {
      ctx.tsq = ''; ctx.tslimit = 200;
      const inp = $('tsq'); if (inp) { inp.value = ''; inp.focus(); }
      const clr = $('tsq-clear'); if (clr) clr.hidden = true;
      const box = $('tsched-results'); if (box) box.innerHTML = renderTeacherScheduleResultsHtml();
      return;
    }
    case 'gosemester': tab = 'semester'; view = null; ctx = {}; break;
    case 'openbgtu': window.open('https://www.tu-bryansk.ru/education/schedule/', '_blank', 'noopener'); return;
    case 'godir': view = 'dir'; ctx.dir = btn.dataset.v; break;
    case 'gotpl': view = 'tpl'; break;
    case 'adddir': {
      if (ctx.dir === 'teachers') {
        const f = await askForm({
          title: 'Новый преподаватель', submit: 'Добавить', fields: [
            { name: 'fio', label: 'ФИО', type: 'text', required: true, placeholder: 'Иванов И. И.' },
            { name: 'dept', label: 'Кафедра или предмет', type: 'text', placeholder: 'можно пусто' }
          ]
        });
        if (!f) return;
        S.teachers.push({ id: uid('t'), fio: f.fio.trim(), dept: f.dept.trim(), contact: '', note: '' });
      } else {
        const f = await askForm({
          title: 'Новый предмет', submit: 'Добавить', fields: [
            { name: 'name', label: 'Название предмета', type: 'text', required: true },
            { name: 'control', label: 'Форма контроля', type: 'select', options: [{ value: '', label: '— не указана —' }, { value: 'зачёт', label: 'Зачёт' }, { value: 'экзамен', label: 'Экзамен' }, { value: 'дифзачёт', label: 'Дифзачёт' }] }
          ]
        });
        if (!f) return;
        S.subjects.push({ id: uid('p'), name: f.name.trim(), control: f.control, teacherId: '' });
      }
      save(); break;
    }
    case 'editdir': {
      const id = btn.dataset.id;
      if (ctx.dir === 'teachers') {
        const t = S.teachers.find(x => x.id === id); if (!t) return;
        const f = await askForm({
          title: 'Изменить преподавателя', submit: 'Сохранить', fields: [
            { name: 'fio', label: 'ФИО', type: 'text', value: t.fio, required: true },
            { name: 'dept', label: 'Кафедра или предмет', type: 'text', value: t.dept || '' }
          ]
        });
        if (!f) return;
        t.fio = f.fio.trim(); t.dept = f.dept.trim();
      } else {
        const p = S.subjects.find(x => x.id === id); if (!p) return;
        const f = await askForm({
          title: 'Изменить предмет', submit: 'Сохранить', fields: [
            { name: 'name', label: 'Название предмета', type: 'text', value: p.name, required: true },
            { name: 'control', label: 'Форма контроля', type: 'select', options: [{ value: '', label: '— не указана —' }, { value: 'зачёт', label: 'Зачёт' }, { value: 'экзамен', label: 'Экзамен' }, { value: 'дифзачёт', label: 'Дифзачёт' }], value: p.control || '' }
          ]
        });
        if (!f) return;
        p.name = f.name.trim(); p.control = f.control;
      }
      save(); break;
    }
    case 'deldir': {
      const id = btn.dataset.id;
      const what = ctx.dir === 'teachers' ? 'преподавателя' : 'предмет';
      const note = ctx.dir === 'teachers' ? '' : ' Занятия и шаблон с этим предметом останутся без предмета.';
      if (!await askConfirm('Удалить ' + what + '?' + note, { danger: true })) return;
      if (ctx.dir === 'teachers') S.teachers = S.teachers.filter(x => x.id !== id);
      else S.subjects = S.subjects.filter(x => x.id !== id);
      save(); break;
    }
    case 'addtpl': {
      if (!S.subjects.length) return toast('Сначала добавь предметы в разделе «Ещё»');
      const f = await askForm({
        title: 'Пара в шаблон недели', submit: 'Добавить', fields: [
          { name: 'dow', label: 'День недели', type: 'select', options: [[1, 'Понедельник'], [2, 'Вторник'], [3, 'Среда'], [4, 'Четверг'], [5, 'Пятница'], [6, 'Суббота']].map(([v, l]) => ({ value: String(v), label: l })), required: true },
          { name: 'subjectId', label: 'Предмет', type: 'select', options: S.subjects.map(p => ({ value: p.id, label: p.name })), required: true },
          { name: 'pair', label: 'Номер пары', type: 'number', value: '1', min: 1, max: 8, required: true },
          { name: 'kind', label: 'Тип занятия', type: 'select', options: [{ value: '', label: '— не указан —' }, ...KINDS.map(k => ({ value: k, label: k }))] },
          { name: 'room', label: 'Аудитория', type: 'text', placeholder: 'можно пусто' }
        ]
      });
      if (!f) return;
      S.tpl.push({ id: uid('x'), dow: +f.dow, pair: Math.min(8, Math.max(1, Math.round(+f.pair) || 1)), subjectId: f.subjectId, kind: f.kind || '', room: f.room.trim() }); save(); break;
    }
    case 'deltpl': if (await askConfirm('Удалить эту пару из шаблона недели?', { danger: true })) {
      S.tpl = S.tpl.filter(t => t.id !== btn.dataset.id); save();
    } break;

    case 'ocr': runOCR(); return;
    case 'parse': ctx.raw = $('raw').value; parseRaw(); break;
    case 'togglerow': { const r = ctx.rows?.[+btn.dataset.i]; if (r) r.on = !r.on; break; }
    case 'doimport': doImport(); return;

    case 'csvatt': exportAtt(); return;
    case 'csvworks': exportWorks(); return;
    case 'backup': download('starosta-backup-' + todayISO() + '.json', JSON.stringify(S), 'application/json'); return;
    case 'restore': restore(); return;
  }
  render();
});

document.addEventListener('change', e => {
  const t = e.target, act = t.dataset.act;
  const li = t.closest('li[data-id]'); const sid = li ? li.dataset.id : null;
  if (t.id === 'curDate') { if (!validISO(t.value)) return; curDate = t.value; return render(); }
  if (t.id === 'imode') { ctx.imode = t.value; ctx.rows = null; return render(); }
  if (act === 'importlesson') { ctx.importLesson = t.value; return; }
  if (act === 'note' && sid) {
    const m = subsOf(ctx.work); const c = m[sid] || (m[sid] = { s: null, mark: '', note: '' });
    c.mark = ''; c.note = t.value.trim(); save(); patchWorkDOM(ctx.work, sid); return;
  }
  if (act === 'paysum' && sid) {
    paysOf(ctx.fund)[sid] = Math.max(0, +t.value || 0);
    save(); patchFundDOM(ctx.fund, sid); return;
  }
  if (act === 'fphone') { const s = stud(ctx.stud); if (s) { s.phone = t.value.trim(); save(); } return; }
  if (act === 'ftg') { const s = stud(ctx.stud); if (s) { s.tg = t.value.trim(); save(); } return; }
  if (act === 'fnote') { const s = stud(ctx.stud); if (s) { s.note = t.value.trim(); save(); } return; }
  if (act === 'limit') { S.limit = Math.min(50, Math.max(1, +t.value || 3)); save(); return; }
});

document.addEventListener('input', e => {
  if (e.target.id === 'aq') {
    ctx.aq = e.target.value;
    applyAttListFilter(ctx.lesson);
  }
  if (e.target.id === 'q') {
    ctx.q = e.target.value;
    const qNorm = norm(ctx.q);
    document.querySelectorAll('#work-list li[data-id]').forEach(el => {
      el.classList.toggle('is-hidden', !!(qNorm && !(el.dataset.fio || '').includes(qNorm)));
    });
  }
  if (e.target.id === 'gq') {
    ctx.gq = e.target.value;
    const qNorm = norm(ctx.gq);
    document.querySelectorAll('#group-list li[data-id]').forEach(el => {
      el.classList.toggle('is-hidden', !!(qNorm && !(el.dataset.fio || '').includes(qNorm)));
    });
  }
  if (e.target.id === 'tsq') {
    ctx.tsq = e.target.value;
    ctx.tslimit = 200;
    const box = $('tsched-results');
    if (box) box.innerHTML = renderTeacherScheduleResultsHtml();
    const clr = $('tsq-clear');
    if (clr) clr.hidden = !ctx.tsq;
  }
  if (e.target.id === 'raw') ctx.raw = e.target.value;
  if (e.target.dataset?.act === 'note') {
    const li = e.target.closest('li[data-id]');
    if (li) {
      const sid = li.dataset.id;
      const m = subsOf(ctx.work); const c = m[sid] || (m[sid] = { s: null, mark: '', note: '' });
      c.mark = ''; c.note = e.target.value.trim();
      save(); patchWorkDOM(ctx.work, sid);
    }
  }
  if (e.target.dataset?.act === 'paysum') {
    const li = e.target.closest('li[data-id]');
    if (li) {
      const sid = li.dataset.id;
      paysOf(ctx.fund)[sid] = Math.max(0, +e.target.value || 0);
      save(); patchFundDOM(ctx.fund, sid);
    }
  }
});

/* ============================ ЭКСПОРТ ============================ */
function download(name, text, type) {
  const blob = new Blob([type === 'application/json' ? text : '\ufeff' + text], { type: (type || 'text/csv') + ';charset=utf-8' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  toast('Файл готов');
}
function csvCell(v) {
  let s = String(v == null ? '' : v);
  if (/^[\s]*[=+\-@\t\r]/.test(s)) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
}
function exportAtt() {
  const ls = S.lessons.slice().sort((a, b) => a.date === b.date ? a.pair - b.pair : (a.date < b.date ? -1 : 1));
  if (!ls.length) return toast('Пар ещё нет');
  const rows = [];
  rows.push(['', 'Дата', ...ls.map(l => fmtDate(l.date))]);
  rows.push(['', 'Пара', ...ls.map(l => l.pair)]);
  rows.push(['', 'Предмет', ...ls.map(l => subjName(l.subjectId))]);
  rows.push(['№', 'Студент', ...ls.map(() => ''), 'Н', 'У']);
  S.students.forEach((s, i) => {
    const cells = ls.map(l => { const v = (S.att[l.id] || {})[s.id]; return v === 'n' ? 'Н' : v === 'u' ? 'У' : ''; });
    const c = missCount(s.id);
    rows.push([i + 1, s.fio, ...cells, c.n, c.u]);
  });
  download(`Посещаемость_${S.group}_${todayISO()}.csv`, rows.map(r => r.map(csvCell).join(';')).join('\n'));
}
function exportWorks() {
  if (!S.works.length) return toast('Работ ещё нет');
  const rows = [['№', 'Студент', ...S.works.map(w => `${subjName(w.subjectId)}: ${w.name}`)]];
  S.students.forEach((s, i) => {
    rows.push([i + 1, s.fio, ...S.works.map(w => {
      const c = (S.subs[w.id] || {})[s.id] || {};
      const label = [c.mark, c.note].filter(Boolean).join(' · ');
      return c.s === 'y' ? (label || 'сдал') : c.s === 'n' ? 'не сдал' : '';
    })]);
  });
  download(`Сдачи_${S.group}_${todayISO()}.csv`, rows.map(r => r.map(csvCell).join(';')).join('\n'));
}
function restore() {
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.json,application/json';
  inp.onchange = () => {
    const f = inp.files[0]; if (!f) return;
    const fr = new FileReader();
    fr.onload = async () => {
      try {
        const d = JSON.parse(fr.result);
        if (!d || typeof d !== 'object' || !Array.isArray(d.students)) throw new Error('не тот файл');
        if (!await askConfirm('Заменить все текущие данные содержимым файла?', { danger: true })) return;
        S = sanitizeJournalState(d); save(); view = null; render(); toast('Данные восстановлены');
      } catch { toast('Файл не подошёл'); }
    };
    fr.readAsText(f);
  };
  inp.click();
}

/* ============================ ЗАМЕРЫ УСТРОЙСТВА ============================ */
const root = document.documentElement;
let _mz, _lastSplit = isDesktopSplit();
const _lastVars = {};
function setVar(k, v) { if (_lastVars[k] !== v) { _lastVars[k] = v; root.style.setProperty(k, v); } }
function measure() {
  const nav = $('nav');
  if (!nav) return;
  const r = nav.getBoundingClientRect();
  const vv = window.visualViewport;
  const vh = vv ? vv.height : window.innerHeight;
  setVar('--navh', (window.innerWidth >= 900 ? 0 : Math.round(r.height)) + 'px');
  setVar('--vh', Math.round(vh) + 'px');
  const kb = vv ? Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)) : 0;
  setVar('--kb', kb + 'px');
  root.classList.toggle('kb-open', kb > 90 && window.innerWidth < 900);
  const nowSplit = isDesktopSplit();
  if (nowSplit !== _lastSplit) {
    _lastSplit = nowSplit;
    if (nowSplit && view === 'att') view = null;
    render();
  }
}
function measureSoon() { clearTimeout(_mz); _mz = setTimeout(measure, 60); }
if (window.ResizeObserver) new ResizeObserver(measureSoon).observe(document.body);
if (window.visualViewport) {
  visualViewport.addEventListener('resize', measure);
  visualViewport.addEventListener('scroll', measure);
}
window.addEventListener('orientationchange', () => setTimeout(measure, 220));
window.addEventListener('resize', measureSoon);
window.addEventListener('pageshow', measureSoon);
document.addEventListener('focusin', measureSoon);
document.addEventListener('focusout', () => setTimeout(measure, 120));

/* ============================ РАСТЯГИВАНИЕ ПРИ ПРОКРУТКЕ (MOBILE) ============================ */
function initTouchStretch() {
  let startX = 0, startY = 0, axis = null;
  let anchorY = null, vSign = 0, vActive = false, vTimer = null;
  let hScroller = null, anchorX = null, hSign = 0, hActive = false, hTimer = null;

  function clearEl(el) {
    if (!el) return;
    el.style.transform = '';
    el.style.transition = '';
    el.style.transformOrigin = '';
    el.style.willChange = '';
  }

  function releaseVertical() {
    const app = $('app');
    if (vActive && app) {
      app.style.transition = 'transform 380ms cubic-bezier(0.22, 1.25, 0.36, 1)';
      app.style.transform = 'translate3d(0,0,0) scaleY(1)';
      clearTimeout(vTimer);
      const cleanup = () => { clearTimeout(vTimer); clearEl(app); };
      app.addEventListener('transitionend', e => { if (e.target === app) cleanup(); }, { once: true });
      vTimer = setTimeout(cleanup, 420);
    }
    anchorY = null; vSign = 0; vActive = false;
  }

  function releaseHorizontal() {
    const el = hScroller;
    if (hActive && el) {
      el.style.transition = 'transform 340ms cubic-bezier(0.22, 1.25, 0.36, 1)';
      el.style.transform = 'translate3d(0,0,0) scaleX(1)';
      clearTimeout(hTimer);
      const cleanup = () => { clearTimeout(hTimer); clearEl(el); };
      el.addEventListener('transitionend', e => { if (e.target === el) cleanup(); }, { once: true });
      hTimer = setTimeout(cleanup, 380);
    }
    anchorX = null; hSign = 0; hActive = false;
  }

  document.addEventListener('touchstart', e => {
    if (prefersReducedMotion() || e.touches.length !== 1) return;
    if (e.target.closest('dialog[open], input, textarea, select')) {
      hScroller = null; axis = 'skip'; return;
    }
    const t = e.touches[0];
    startX = t.clientX;
    startY = t.clientY;
    axis = null;
    anchorY = null; vSign = 0;
    anchorX = null; hSign = 0;
    hScroller = e.target.closest('.daystrip, .bwscroll');
  }, { passive: true });

  document.addEventListener('touchmove', e => {
    if (axis === 'skip' || prefersReducedMotion() || e.touches.length !== 1) return;
    const t = e.touches[0];
    const dx = t.clientX - startX;
    const dy = t.clientY - startY;
    if (!axis) {
      if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
      axis = Math.abs(dy) > Math.abs(dx) * 1.1 ? 'v' : 'h';
    }

    if (axis === 'v') {
      const app = $('app');
      if (!app) return;
      const atTop = window.scrollY <= 1;
      const atBottom = window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2;
      if (anchorY === null) {
        if (atTop && dy > 0) { anchorY = t.clientY; vSign = 1; }
        else if (atBottom && dy < 0) { anchorY = t.clientY; vSign = -1; }
      }
      if (anchorY !== null) {
        const delta = (t.clientY - anchorY) * vSign;
        if (delta <= 0) {
          if (vActive) { clearEl(app); vActive = false; }
          anchorY = null; vSign = 0;
        } else {
          const damp = 1 - Math.exp(-delta / 240);
          const scaleY = 1 + damp * 0.05;
          const shiftY = vSign * damp * 20;
          clearTimeout(vTimer);
          app.style.willChange = 'transform';
          app.style.transition = 'none';
          app.style.transformOrigin = vSign > 0 ? '50% 0%' : '50% 100%';
          app.style.transform = `translate3d(0,${shiftY.toFixed(2)}px,0) scaleY(${scaleY.toFixed(4)})`;
          vActive = true;
        }
      }
    } else if (axis === 'h' && hScroller) {
      const atLeft = hScroller.scrollLeft <= 1;
      const atRight = hScroller.scrollLeft + hScroller.clientWidth >= hScroller.scrollWidth - 2;
      if (anchorX === null) {
        if (atLeft && dx > 0) { anchorX = t.clientX; hSign = 1; }
        else if (atRight && dx < 0) { anchorX = t.clientX; hSign = -1; }
      }
      if (anchorX !== null) {
        const delta = (t.clientX - anchorX) * hSign;
        if (delta <= 0) {
          if (hActive) { clearEl(hScroller); hActive = false; }
          anchorX = null; hSign = 0;
        } else {
          const damp = 1 - Math.exp(-delta / 200);
          const scaleX = 1 + damp * 0.045;
          const shiftX = hSign * damp * 14;
          clearTimeout(hTimer);
          hScroller.style.willChange = 'transform';
          hScroller.style.transition = 'none';
          hScroller.style.transformOrigin = hSign > 0 ? '0% 50%' : '100% 50%';
          hScroller.style.transform = `translate3d(${shiftX.toFixed(2)}px,0,0) scaleX(${scaleX.toFixed(4)})`;
          hActive = true;
        }
      }
    }
  }, { passive: true });

  document.addEventListener('touchend', () => { releaseVertical(); releaseHorizontal(); axis = null; }, { passive: true });
  document.addEventListener('touchcancel', () => { releaseVertical(); releaseHorizontal(); axis = null; }, { passive: true });
}

/* ============================ СТАРТ ============================ */
async function startApp() {
  renderNav();
  initTouchStretch();
  void loadCurriculum();
  void loadTeachers();
  const raw = await store.get(KEY);
  if (raw) { try { S = Object.assign(fresh(), JSON.parse(raw)); } catch {} }
  await window.cloudInit();
  render();
  measure();
  window.whatsNewReady?.({ announce: false });
  if (window.ResizeObserver && $('nav')) new ResizeObserver(measureSoon).observe($('nav'));
  setTimeout(measure, 300);
  if ('serviceWorker' in navigator && window.isSecureContext) {
    const had = !!navigator.serviceWorker.controller;
    let reloading = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (had && !reloading) { reloading = true; location.reload(); }
    });
    navigator.serviceWorker.register('sw.js').then(r => r.update()).catch(() => {});
  }
}
