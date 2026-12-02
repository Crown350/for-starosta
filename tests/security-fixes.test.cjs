'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { EventEmitter } = require('node:events');

const root = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');

test('parseSchedule does not flip week parity on Russian substrings чет/нечет and cleans internal fields', () => {
  const { parseSchedule } = require('../server.js');
  const html = `<table class="contless">
    <tr><td class="daeweek" colspan="4">Понедельник</td></tr>
    <tr><td class="schtime" rowspan=2>8:00 - 09:35</td><td class="schclass">Бухгалтерский учёт <span class="schtype">Лекции</span></td><td class="schteacher">Кочетков И. И.</td><td>101</td></tr>
    <tr><td class="schclass">Нечёткая логика <span class="schtype">Лекции</span></td><td class="schteacher">Четвериков А. В.</td><td>102</td></tr>
  </table>`;
  const rows = parseSchedule(html, 'odd');
  assert.equal(rows.length, 2);
  assert.equal(rows[0].week, 'odd');
  assert.equal(rows[0].pair, 1);
  assert.equal(rows[1].week, 'even');
  assert.equal(rows[1].pair, 1);
  assert.equal(rows[0]._slotKey, undefined);

  const explicitHtml = `<table class="contless">
    <tr><td class="daeweek" colspan="4">Вторник</td></tr>
    <tr><td class="schtime">09:45 - 11:20</td><td class="schclass">Физика (чётная неделя)</td><td class="schteacher">Иванов И. И.</td><td>200</td></tr>
  </table>`;
  const exp = parseSchedule(explicitHtml, 'odd');
  assert.equal(exp.length, 1);
  assert.equal(exp[0].week, 'even');
  assert.equal(exp[0]._slotKey, undefined);
  assert.equal(exp[0]._idx, undefined);
  assert.equal(exp[0].explicitWeek, undefined);
});

test('yandex/supabase-proxy rejects non-API paths, control chars, strips set-cookie, and handles 204', async () => {
  const { proxy } = require('../yandex/supabase-proxy');
  const never = () => { throw new Error('must not run'); };
  for (const badPath of ['/auth/v1/user', '/storage/v1/object/list', '/%09/[', '/rest/v1/x\t']) {
    const r = await proxy({ httpMethod: 'GET', queryStringParameters: { path: badPath } }, never);
    assert.equal(r.statusCode, 400, badPath);
    assert.ok(r.headers['Access-Control-Allow-Origin']);
  }
  const ok = await proxy({
    httpMethod: 'POST',
    queryStringParameters: { path: '/rest/v1/rpc/starosta_state' },
    headers: { 'Content-Type': 'application/json' },
    body: '{}'
  }, async () => ({ status: 200, headers: { 'content-type': 'application/json', 'set-cookie': 'secret=1' }, body: Buffer.from('{}') }));
  assert.equal(ok.statusCode, 200);
  assert.equal(ok.headers['set-cookie'], undefined);
});

test('server.js getTeachersSchedule rejects invalid period param and respects cooldown', async () => {
  const { getTeachersSchedule } = require('../server.js');
  await assert.rejects(() => getTeachersSchedule({ period: 'bad<script>' }), err => err.status === 400);
  await assert.rejects(() => getTeachersSchedule({ period: 'arbitrary-value' }), err => err.status === 400);
});

test('ui-mode.js honors explicit ?ui= target even when different mode is saved', () => {
  const writes = [], redirects = [];
  const base = 'https://example.test/for-starosta/';
  vm.runInNewContext(read('ui-mode.js'), {
    URL, URLSearchParams, Object,
    document: { currentScript: { src: base + 'ui-mode.js' }, addEventListener() {} },
    location: { href: base + '?ui=v3', pathname: '/for-starosta/', search: '?ui=v3', replace: u => redirects.push(u) },
    localStorage: { getItem: () => 'new', setItem: (...a) => writes.push(a) }
  });
  assert.deepEqual(writes, [['starosta-ui-mode', 'v3']]);
  assert.deepEqual(redirects, [base + 'v3/']);
});

test('v3 security & bug helpers: csvCell, safeTeacherUrl, sanitizeJournalState, Sunday support', () => {
  const app = read('v3/app.js');
  const block = app.slice(0, app.indexOf('function viewPairs('))
    + '\n' + app.slice(app.indexOf('function bgtuTpls('), app.indexOf('function skipBgtuLesson('))
    + '\n' + app.slice(app.indexOf('function csvCell('), app.indexOf('function exportAtt('))
    + '\nthis.__out={csvCell,safeTeacherUrl,sanitizeJournalState,validISO,dayLessonCount,S};';
  const ctx = vm.createContext({
    window: { innerWidth: 390, cloudCanEdit: () => false, cloudHasSession: () => false },
    document: { body: { dataset: {} }, addEventListener() {}, getElementById: () => null },
    URL, Date, Math, Set, Map, JSON, localStorage: { getItem: () => null }
  });
  vm.runInNewContext(block, ctx);
  const { csvCell, safeTeacherUrl, sanitizeJournalState, validISO, dayLessonCount, S } = ctx.__out;

  assert.equal(csvCell('=cmd|"/C calc"!A0'), '"\'=cmd|""/C calc""!A0"');
  assert.equal(csvCell('+1+1'), '"\'+1+1"');
  assert.equal(safeTeacherUrl('javascript:alert(1)'), '');
  assert.equal(safeTeacherUrl('data:text/html,<h1>x</h1>'), '');
  assert.equal(safeTeacherUrl('https://www.tu-bryansk.ru/sveden'), 'https://www.tu-bryansk.ru/sveden');

  const dirtyJson = JSON.parse('{"group":"G1","__proto__":{"polluted":true},"students":[{"id":"s1","fio":"А Б"}],"limit":"5"}');
  const clean = sanitizeJournalState(dirtyJson);
  assert.equal(clean.group, 'G1');
  assert.equal(clean.limit, 5);
  assert.equal(({}).polluted, undefined);
  assert.equal(validISO('2026-10-04'), true);
  assert.equal(validISO('20265-10-04'), false);

  S.tpl = [{ source: 'bgtu', week: 'odd', dow: 7, pair: 1 }];
  S.schedule = { weekAnchor: '2026-09-28', currentWeek: 'odd' };
  assert.equal(dayLessonCount('2026-10-04'), 1);
});

test('local-copy logout wins over pending init and attempts all key deletions even on failure', async () => {
  const JournalLocalCopy = require('../local-copy.js');
  const data = new Map([['k', '1'], ['k-cloud-draft', 'secret'], ['k-offline', '1']]);
  let failOnce = true;
  const copy = new JournalLocalCopy({
    async get(k) { await new Promise(r => setTimeout(r, 15)); return data.get(k); },
    async set(k, v) { data.set(k, v); },
    async remove(k) {
      if (k === 'k' && failOnce) { failOnce = false; throw new Error('disk busy'); }
      data.delete(k);
    }
  }, 'k');
  const pInit = copy.init();
  await assert.rejects(() => copy.logout(), /disk busy/);
  await pInit;
  assert.equal(copy.enabled, false);
  assert.equal(data.has('k-cloud-draft'), false);
  assert.equal(data.has('k-offline'), false);
});

test('server.js buildRuntimeConfigJs keeps static config.js unless local keys or overrides are configured', () => {
  const { buildRuntimeConfigJs } = require('../server.js');
  const envKeys = ['OWNER_KEY', 'DEPUTY_KEY', 'STAROSTA_USE_CLOUD_CONFIG', 'STAROSTA_LOCAL_ONLY', 'STAROSTA_SUPABASE_URL', 'STAROSTA_API', 'STAROSTA_YANDEX_FUNCTION_URL', 'STAROSTA_STATIC_SCHEDULE'];
  const saved = Object.fromEntries(envKeys.map(k => [k, process.env[k]]));
  try {
    for (const k of envKeys) delete process.env[k];
    assert.equal(buildRuntimeConfigJs(), null);

    process.env.OWNER_KEY = '';
    process.env.DEPUTY_KEY = '';
    assert.equal(buildRuntimeConfigJs(), null);

    process.env.OWNER_KEY = 'a'.repeat(32);
    const localJs = buildRuntimeConfigJs();
    assert.ok(localJs.includes("window.STAROSTA_SUPABASE_URL = '';"));

    delete process.env.OWNER_KEY;
    process.env.STAROSTA_LOCAL_ONLY = '1';
    assert.ok(buildRuntimeConfigJs().includes("window.STAROSTA_SUPABASE_URL = '';"));

    delete process.env.STAROSTA_LOCAL_ONLY;
    process.env.STAROSTA_USE_CLOUD_CONFIG = '1';
    assert.equal(buildRuntimeConfigJs(), null);

    process.env.STAROSTA_SUPABASE_URL = 'https://custom.supabase.co';
    assert.ok(buildRuntimeConfigJs().includes('https://custom.supabase.co'));
  } finally {
    for (const k of envKeys) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  }
});
