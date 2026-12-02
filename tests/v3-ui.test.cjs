'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');

test('ui-mode.js supports v3 mode redirects, query stripping, and click persistence', () => {
  for (const saved of [null, 'old', 'new', 'v3']) {
    const redirects = [], writes = [];
    let click;
    const c = {
      URL, URLSearchParams, Object,
      document: { currentScript: { src: 'https://example.test/for-starosta/ui-mode.js' }, addEventListener: (_t, fn) => { click = fn; } },
      location: { pathname: '/for-starosta/v3/', search: '', href: 'https://example.test/for-starosta/v3/', replace: url => redirects.push(url) },
      localStorage: { getItem: () => saved, setItem: (...args) => writes.push(args) }
    };
    vm.runInNewContext(read('ui-mode.js'), c);
    const expected = !saved || saved === 'v3'
      ? []
      : ['https://example.test/for-starosta/' + (saved === 'new' ? 'v2/' : '')];
    assert.deepEqual(redirects, expected);
    click({ target: { closest: () => ({ dataset: { uiMode: 'v3' } }) } });
    assert.deepEqual(writes, [['starosta-ui-mode', 'v3']]);
  }
});

test('v3/sw.js precaches all v3 and club assets and keeps offline navigation inside v3', async () => {
  const handlers = {}, deleted = [], added = [];
  const origin = 'https://example.test/for-starosta/';
  const cache = {
    addAll: async urls => added.push(...urls),
    put: async () => {},
    match: async request => {
      const url = typeof request === 'string' ? request : request.url;
      return added.includes(url) ? new Response(url) : undefined;
    }
  };
  vm.runInNewContext(read('v3/sw.js'), {
    URL, Response, fetch: async () => { throw Error('offline'); },
    self: { location: { href: origin + 'v3/sw.js' }, addEventListener: (name, fn) => { handlers[name] = fn; }, skipWaiting: async () => {}, clients: { claim: async () => {} } },
    caches: { open: async name => { assert.equal(name, 'starosta-v3-v12'); return cache; }, keys: async () => ['starosta-v3-v11', 'starosta-v3-v12', 'starosta-new-v1'], delete: async name => deleted.push(name) }
  });
  const dispatch = async (name, extra = {}) => {
    let result;
    handlers[name]({ ...extra, waitUntil: p => { result = p; }, respondWith: p => { result = p; } });
    return result;
  };
  await dispatch('activate');
  assert.deepEqual(deleted, ['starosta-v3-v11']);
  await dispatch('install');
  for (const dir of ['v3/', 'club/']) {
    const html = read(dir + 'index.html');
    for (const [, asset] of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
      if (!/^(https?:|#)/.test(asset)) assert.ok(added.includes(new URL(asset, origin + dir).href), asset);
    }
  }
  const response = await dispatch('fetch', { request: { url: origin + 'v3/?offline=1', method: 'GET', mode: 'navigate' } });
  assert.equal(await response.text(), origin + 'v3/index.html');
  assert.equal(await dispatch('fetch', { request: { url: origin + 'api/state', method: 'GET' } }), undefined);
});

test('v3 shell, manifest, whats-new, and shared KEY match repo contracts', () => {
  const html = read('v3/index.html');
  assert.ok(html.indexOf('../ui-mode.js') < html.indexOf('</head>'));
  assert.ok(html.indexOf('../whats-new.js') < html.indexOf('<script src="cloud.js'));
  assert.ok(html.includes('../club/appearance.css'));
  assert.ok(html.includes('../club/appearance.js'));
  assert.ok(html.includes('<nav id="nav" aria-label="Основные разделы"></nav>'));

  const manifest = JSON.parse(read('v3/manifest.webmanifest'));
  assert.equal(manifest.start_url, './');
  assert.equal(manifest.scope, './');
  assert.ok(manifest.icons.every(i => i.src.startsWith('../icon-')));

  const app = read('v3/app.js');
  const v2 = read('v2/app.js');
  assert.equal(app.match(/const KEY\s*=\s*[^;]+;/)[0], v2.match(/const KEY\s*=\s*[^;]+;/)[0]);
  assert.ok(app.includes('data-whats-new>Что нового</button>'));
  assert.ok(app.includes('window.whatsNewReady?.({ announce: false });'));

  const more = app.slice(app.indexOf('function viewMore()'), app.indexOf('function pairFromTime('));
  assert.ok(more.indexOf('data-ui-mode=') > more.indexOf("` : ''}"));
  assert.ok(!more.match(/data-act="[^"]*"[^>]*data-ui-mode/));

  const siteFiles = require('../site-files.json');
  for (const file of ['v3/index.html', 'v3/styles.css', 'v3/app.js', 'v3/cloud.js', 'v3/dialogs.js', 'v3/sw.js', 'v3/manifest.webmanifest']) {
    assert.ok(siteFiles.includes(file), file + ' missing in site-files.json');
  }
});

test('v3 lesson row keeps start/end time on left, no room inside center body, and room pill on right', () => {
  const source = read('v3/app.js');
  const fnEnd = source.indexOf('function viewPairs(');
  const block = source.slice(0, fnEnd)
    + '\nfunction formatTeacherName(v){return v;}\nthis.__test={S,renderLessonRow};';

  const ctx = vm.createContext({
    window: { innerWidth: 390, cloudCanEdit: () => true, cloudHasSession: () => true },
    document: { body: { dataset: {} }, addEventListener() {}, getElementById: () => null },
    URL, Date, Math, Set, Map, JSON, localStorage: { getItem: () => null }
  });
  vm.runInNewContext(block, ctx);
  ctx.__test.S.subjects = [{ id: 'p1', name: 'Алгебра и геометрия', control: '', teacherId: '' }];
  ctx.__test.S.teachers = [{ id: 't1', fio: 'Кобзев В. М.' }];
  const html = ctx.__test.renderLessonRow({
    id: 'l1', pair: 2, time: '09:45 - 11:20', subjectId: 'p1', kind: 'Лекция', room: 'Б404', teacherId: 't1', subgroup: '1 п/г'
  }, true, null);

  assert.ok(html.includes('<span class="l-start">09:45</span>'));
  assert.ok(html.includes('<span class="l-end">11:20</span>'));
  const bodySlice = html.slice(html.indexOf('class="l-body"'), html.indexOf('class="l-right"'));
  assert.equal(bodySlice.includes('Б404'), false, 'room must not be duplicated in center body');
  const rightSlice = html.slice(html.indexOf('class="l-right"'));
  assert.ok(rightSlice.includes('class="room-pill"') && rightSlice.includes('Б404'));
});

test('v3 viewMore hides Club link for guests and displays it when authenticated', () => {
  const source = read('v3/app.js');
  const fn = source.slice(source.indexOf('function viewMore()'), source.indexOf('/* ============================ БГТУ'));
  const renderMore = hasSession => {
    const ctx = vm.createContext({
      window: { cloudHasSession: () => hasSession, cloudCanEdit: () => hasSession, cloudSyncState: () => ({ kind: hasSession ? 'ok' : 'guest', label: 'Войти', detail: '' }) },
      topbar: () => '',
      syncPillMarkup: () => '',
      isEditor: () => hasSession,
      S: { group: 'О-26', subjects: [], teachers: [], tpl: [], limit: 3, schedule: { group: 'О-26', week: 'odd' } },
      esc: String,
      APP_V: 12,
      todayISO: () => '2026-10-05',
      bgtuCurrentWeekForDate: () => 'odd',
      bgtuWeekLabel: () => 'нечётная'
    });
    vm.runInNewContext(fn, ctx);
    return ctx.viewMore();
  };
  const guestHtml = renderMore(false);
  assert.equal(guestHtml.includes('../club/?from=v3'), false);
  assert.equal(guestHtml.includes('Игровой клуб'), false);
  const authHtml = renderMore(true);
  assert.equal(authHtml.includes('../club/?from=v3'), true);
});

test('club/app.js preserves from=v3 return link to /v3/?ui=v3', async () => {
  const flush = () => new Promise(r => setImmediate(r));
  const walk = n => [n, ...n.children.flatMap(walk)];
  class N {
    constructor(tag) { this.tag = tag; this.tagName = tag.toUpperCase(); this.children = []; this.dataset = {}; this.attrs = {}; this.style = { setProperty() {} }; this.isConnected = true; }
    append(...nodes) { for (const n of nodes.filter(Boolean)) { n.isConnected = true; this.children.push(n); } }
    replaceChildren() { this.children = []; }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    get textContent() { return this.text ?? this.children.map(n => n.textContent).join(' '); }
    set textContent(t) { this.text = String(t); }
    addEventListener(k, fn) { this[k] = fn; }
    querySelectorAll() { return []; }
    querySelector() { return null; }
    focus() {}
  }
  const body = new N('body'), root = new N('main');
  body.dataset.screen = 'gameclub';
  const doc = { body, currentScript: { src: 'http://127.0.0.1:8790/club/app.js' }, activeElement: null, createElement: t => new N(t), createElementNS: (_, t) => new N(t) };
  const modeStore = new Map();
  const fakeWin = {};
  const ctx = {
    window: fakeWin, document: doc, crypto, URL, Date, AbortSignal,
    location: { href: 'http://127.0.0.1:8790/club/?from=v3' },
    localStorage: { getItem: k => modeStore.get(k) || null, setItem: (k, v) => modeStore.set(k, v) },
    matchMedia: () => ({ matches: true }),
    setTimeout: () => {}, setInterval: () => {},
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    fetch: async () => ({ ok: true, json: async () => ({ account: 'demo', name: 'Тест', balance: 0, reserved: 0, tickets: 0, streak: 1, welcome: false, misses: 0, pity: 8, serverTime: 1, nextTicketAt: 0, owned: [], equipped: {}, history: [], catalogue: [], events: [], probabilities: [], rounds: [], rooms: [], ledger: [] }) })
  };
  vm.createContext(ctx);
  vm.runInContext(read('club/games.js'), ctx);
  vm.runInContext(read('club/app.js'), ctx);
  fakeWin.GameClub.mount(root);
  await flush();
  const back = walk(root).find(n => n.tag === 'a' && n.className === 'club-back');
  assert.equal(back.href, 'http://127.0.0.1:8790/v3/?ui=v3');
  assert.equal(modeStore.get('starosta-ui-mode'), 'v3');
});

test('v3/cloud.js MutationObserver does not mutate sync pills in an infinite loop', () => {
  const cloudSrc = read('v3/cloud.js');
  assert.match(cloudSrc, /new MutationObserver\(markEditorOnly\)/);
  assert.doesNotMatch(cloudSrc, /new MutationObserver\(permissions\)/);
  const appSrc = read('v3/app.js');
  assert.ok(appSrc.includes('if (el.dataset.syncSig === sig) return;'));
});

test('v3 animation system defines motion tokens, reduced-motion guard, and animated sheet exit', () => {
  const css = read('v3/styles.css');
  for (const token of ['--ease-out:', '--ease-in:', '--ease-spring:', '--dur-exit:', '--dur-sheet:']) {
    assert.ok(css.includes(token), 'missing motion token ' + token);
  }
  assert.ok(css.includes('@media (prefers-reduced-motion: reduce)'));
  assert.ok(css.includes('dialog.v3-sheet.is-closing'));
  assert.ok(css.includes('@keyframes markPop'));
  assert.ok(css.includes('grid-template-rows: 0fr'));
  const dialogs = read('v3/dialogs.js');
  assert.ok(dialogs.includes('window.closeSheet ='));
  const app = read('v3/app.js');
  assert.ok(app.includes('function flipFromRect('));
  assert.ok(app.includes('prefersReducedMotion'));
  assert.ok(app.includes('function initTouchStretch('));
  assert.ok(app.includes('function mountDayStrip('));
  assert.ok(app.includes('function dayLessonCount('));
  assert.ok(css.includes('.daystrip-shell'));
  assert.ok(css.includes('@media (min-width: 768px)'));
  assert.match(css, /\.day-nav-btn\s*\{[^}]*display:\s*none;/);
  assert.ok(css.includes(':root[data-theme="oled"]'));
  assert.ok(css.includes('--bg: #000000;'));
  assert.ok(css.includes('mask-image: radial-gradient('));
  assert.ok(css.includes('.bw-orb'));
  assert.ok(app.includes("data-act=\"settheme\""));
});

test('v3 teachers schedule tab, table columns, guest safeActions, and snapshot work cleanly', async () => {
  const app = read('v3/app.js');
  const cloud = read('v3/cloud.js');
  const css = read('v3/styles.css');
  assert.ok(app.includes('data-act="goteacherschedule"'));
  assert.ok(app.includes('Расписание преподавателей'));
  assert.ok(app.includes('function viewTeacherSchedule()'));
  assert.ok(app.includes('function renderTeacherScheduleResultsHtml()'));
  assert.ok(app.includes('Преподаватель'));
  assert.ok(app.includes('Пара'));
  assert.ok(app.includes('Время'));
  assert.ok(app.includes('Кабинет'));
  assert.ok(css.includes('.tsched-table'));
  for (const act of ['goteacherschedule', 'syncteachers', 'tsscope', 'tsweek', 'tsdow', 'tssort', 'tsclear', 'tsmore', 'tsalldays']) {
    assert.ok(cloud.includes(`'${act}'`), 'missing safeAction ' + act);
  }

  const { shortTeacherName, cleanGroups, validateTeacherScheduleSnapshot } = require('../scripts/collect-teachers-schedule.cjs');
  assert.equal(shortTeacherName('Алейникова Алина Олеговна'), 'Алейникова А. О.');
  assert.equal(cleanGroups('О-26-ИСТ-сии-Б. О-26-ИСТ-пи-Б.'), 'О-26-ИСТ-сии-Б, О-26-ИСТ-пи-Б');

  const bundled = JSON.parse(read('teachers-schedule.json'));
  const valid = validateTeacherScheduleSnapshot(bundled);
  assert.ok(valid && valid.teacherCount > 50 && valid.lessonCount > 500);

  const { getTeachersSchedule } = require('../server.js');
  const served = await getTeachersSchedule({});
  assert.equal(served.ok, true);
  assert.ok(Array.isArray(served.teachers) && served.teachers.length > 50);

  // Execute the actual V3 teachers schedule rendering & filtering runtime against the real snapshot
  const listeners = {};
  const els = {
    app: { innerHTML: '', querySelector: () => null, querySelectorAll: () => [], classList: { add() {}, remove() {} } },
    nav: { innerHTML: '' },
    toast: { textContent: '', classList: { add() {}, remove() {} } }
  };
  const doc = {
    documentElement: { dataset: {}, style: {} },
    body: { dataset: {}, classList: { toggle() {}, add() {}, remove() {} } },
    getElementById: id => els[id] || null,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: (t, fn) => { (listeners[t] ||= []).push(fn); }
  };
  const win = {
    innerWidth: 1200,
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    addEventListener() {},
    requestAnimationFrame: cb => cb(),
    cloudHasSession: () => false,
    cloudCanEdit: () => false
  };
  const sandbox = {
    window: win, document: doc, navigator: {},
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    URL, AbortController, setTimeout, clearTimeout, Date, Math, JSON, Set, Map, Array, Object, Number, String, RegExp, Error, Promise,
    fetch: async url => {
      if (String(url).includes('teachers-schedule')) return { ok: true, status: 200, json: async () => bundled };
      return { ok: false, status: 404, json: async () => ({}) };
    }
  };
  win.window = win;
  vm.runInNewContext(app, sandbox);
  // Load via real loadTeacherSchedules and render every view/filter/sort combination
  const loaded = await vm.runInContext('loadTeacherSchedules(false)', sandbox);
  assert.ok(loaded && loaded.teachers.length > 50);
  vm.runInContext("view = 'tsched'; ctx = {}; ensureTschedCtx(); ctx.tsdow = '1'; ctx.tsweek = 'odd';", sandbox);
  const html1 = vm.runInContext('viewTeacherSchedule()', sandbox);
  assert.ok(html1.includes('<table class="tsched-table">'));
  assert.ok(html1.includes('ts-pair-num'));
  assert.ok(html1.includes('room-pill'));
  // Search by numeric room code must work (digits preserved!)
  const roomRows = vm.runInContext("ctx.tsq = '213'; ctx.tsdow = 'all'; ctx.tsweek = 'both'; collectTschedRows()", sandbox);
  assert.ok(roomRows.length > 0, 'numeric room search should match');
  // Test all sort modes & refreshing state render without throwing
  for (const sort of ['teacher', 'pair', 'room']) {
    const out = vm.runInContext(`ctx.tssort = '${sort}'; teacherScheduleRefreshing = true; viewTeacherSchedule()`, sandbox);
    assert.ok(out.includes('Сбор с БГТУ…'));
  }
  vm.runInContext('teacherScheduleRefreshing = false;', sandbox);
});
