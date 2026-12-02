'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const BASE = 'https://www.tu-bryansk.ru/education/schedule/';
const AJAX = new URL('schedule.ajax.php', BASE).toString();
const UA = 'Starosta-BGTU/10 (+https://www.tu-bryansk.ru/education/schedule/)';

function attr(attrs, name) {
  const escaped = String(name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`\\b${escaped}\\s*=\\s*["']([^"']*)["']`, 'i');
  const m = String(attrs || '').match(re);
  return m ? m[1] : '';
}

function postForm(obj) {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(obj)) sp.set(k, v ?? '');
  return sp.toString();
}

function shortTeacherName(fullName) {
  const parts = String(fullName || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length < 2) return parts.join(' ');
  const surname = parts[0];
  const initials = parts.slice(1, 3).map(p => (p[0] ? p[0].toUpperCase() + '.' : '')).filter(Boolean).join(' ');
  return `${surname} ${initials}`.trim();
}

function cleanGroups(raw) {
  const parts = String(raw || '')
    .split(/\.(?:\s+|$)/)
    .map(s => s.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  return [...new Set(parts)].join(', ');
}

function pickRegularPeriod(pageHtml, fallback = '2026-2027_1_1') {
  const selectMatch = String(pageHtml || '').match(/<select\b[^>]*id=["']period["'][^>]*>([\s\S]*?)<\/select>/i);
  if (!selectMatch) return fallback;
  const opts = [];
  const re = /<option\b([^>]*)>([\s\S]*?)<\/option>/gi;
  let m;
  while ((m = re.exec(selectMatch[1]))) {
    const val = attr(m[1], 'value').trim();
    const txt = m[2].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    const selected = /\bselected\b/i.test(m[1]);
    if (val) opts.push({ val, txt, selected });
  }
  const regular = opts.find(o => /_1$/.test(o.val) && !/сессия/i.test(o.txt));
  if (regular) return regular.val;
  const selected = opts.find(o => o.selected);
  return selected ? selected.val : (opts[0]?.val || fallback);
}

function parseTeacherOptions(html, cleanText) {
  const out = [];
  const seen = new Set();
  const re = /<option\b([^>]*)>([\s\S]*?)<\/option>/gi;
  let m;
  while ((m = re.exec(String(html || '')))) {
    const id = attr(m[1], 'value').trim();
    const name = cleanText(m[2]);
    if (!id || !name || /выберите/i.test(name) || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, name });
  }
  return out;
}

async function fetchTextWithCookie(url, opts, jar, timeoutMs = 15000) {
  const headers = { 'User-Agent': UA, ...(opts.headers || {}) };
  if (jar.cookie) headers.Cookie = jar.cookie;
  const res = await fetch(url, {
    ...opts,
    headers,
    signal: AbortSignal.timeout(timeoutMs)
  });
  const sc = res.headers.getSetCookie
    ? res.headers.getSetCookie()
    : (res.headers.get('set-cookie') ? String(res.headers.get('set-cookie')).split(/,(?=[^;]+?=)/) : []);
  if (sc.length) {
    const map = new Map();
    for (const p of (jar.cookie || '').split(/;\s*/).filter(Boolean)) {
      const idx = p.indexOf('=');
      if (idx > 0) map.set(p.slice(0, idx).trim(), p.slice(idx + 1).trim());
    }
    for (const c of sc) {
      const [kv] = c.split(';');
      const idx = kv.indexOf('=');
      if (idx > 0) map.set(kv.slice(0, idx).trim(), kv.slice(idx + 1).trim());
    }
    jar.cookie = [...map.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
  }
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status} (${url})`);
  return text;
}

function validateTeacherScheduleSnapshot(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (!Array.isArray(raw.teachers) || raw.teachers.length < 1) return null;
  const fetchedAt = typeof raw.fetchedAt === 'string' && Number.isFinite(Date.parse(raw.fetchedAt))
    ? new Date(Date.parse(raw.fetchedAt)).toISOString()
    : null;
  if (!fetchedAt) return null;
  const currentWeek = raw.currentWeek === 'even' ? 'even' : 'odd';
  const period = String(raw.period || '').trim();
  const teachers = [];
  let lessonCount = 0;

  for (const t of raw.teachers) {
    if (!t || typeof t !== 'object') continue;
    const name = String(t.name || '').trim();
    if (!name || !Array.isArray(t.lessons) || !t.lessons.length) continue;
    const lessons = [];
    for (const l of t.lessons) {
      if (!l || typeof l !== 'object') continue;
      const week = l.week === 'even' ? 'even' : l.week === 'odd' ? 'odd' : null;
      const dow = Number(l.dow);
      const pair = Number(l.pair);
      if (!week || !Number.isInteger(dow) || dow < 1 || dow > 6 || !Number.isInteger(pair) || pair < 1 || pair > 10) continue;
      lessons.push({
        week,
        dow,
        pair,
        time: String(l.time || '').trim(),
        room: String(l.room || '').trim(),
        subject: String(l.subject || '').trim(),
        kind: String(l.kind || '').trim(),
        groups: String(l.groups || '').trim()
      });
    }
    if (!lessons.length) continue;
    lessons.sort((a, b) => a.dow - b.dow || a.pair - b.pair || (a.week === 'odd' ? 0 : 1) - (b.week === 'odd' ? 0 : 1) || a.room.localeCompare(b.room, 'ru'));
    lessonCount += lessons.length;
    teachers.push({
      id: String(t.id || name).trim(),
      name,
      short: String(t.short || shortTeacherName(name)).trim(),
      lessons
    });
  }

  if (!teachers.length) return null;
  teachers.sort((a, b) => a.name.localeCompare(b.name, 'ru'));

  const hashPayload = JSON.stringify({ period, teachers });
  const contentHash = crypto.createHash('sha256').update(hashPayload).digest('hex').slice(0, 16);

  return {
    ok: true,
    source: 'БГТУ',
    period,
    currentWeek,
    fetchedAt,
    teacherCount: teachers.length,
    lessonCount,
    contentHash,
    teachers
  };
}

async function collectTeacherSchedules(options = {}) {
  const parsers = options.parsers || require('../server.js');
  const { parseSchedule, parseCurrentWeek, cleanText } = parsers;
  const concurrency = Math.max(1, Math.min(12, Number(options.concurrency || 8)));
  const jar = { cookie: '' };

  const pageHtml = await fetchTextWithCookie(`${BASE}?form=teacher`, { method: 'GET' }, jar, 20000);
  const currentWeek = parseCurrentWeek(pageHtml);
  const period = String(options.period || process.env.PERIOD || '').trim() || pickRegularPeriod(pageHtml);

  const listHtml = await fetchTextWithCookie(AJAX, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
      'X-Requested-With': 'XMLHttpRequest'
    },
    body: postForm({ namedata: 'group', faculty: '', level: '', period, form: 'teacher' })
  }, jar, 20000);

  const teacherList = parseTeacherOptions(listHtml, cleanText);
  if (!teacherList.length) throw new Error(`БГТУ не вернуло список преподавателей для периода ${period}`);

  const results = [];
  let cursor = 0;
  let done = 0;
  let failed = 0;

  async function fetchOne(item) {
    let lastErr;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        // Stateless POST per teacher avoids PHP PHPSESSID session-file locking across parallel workers
        const html = await fetchTextWithCookie(AJAX, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
            'X-Requested-With': 'XMLHttpRequest'
          },
          body: postForm({ namedata: 'schedule', period, teacher: item.id })
        }, { cookie: '' }, 15000);
        const rawRows = parseSchedule(html, currentWeek);
        const dedup = new Map();
        for (const r of rawRows) {
          const groups = cleanGroups(r.teacher);
          const key = `${r.week}|${r.dow}|${r.pair}|${r.room}|${r.subject}|${r.kind}`;
          const prev = dedup.get(key);
          if (prev) {
            if (groups) {
              const merged = [...new Set([...prev.groups.split(', ').filter(Boolean), ...groups.split(', ').filter(Boolean)])];
              prev.groups = merged.join(', ');
            }
          } else {
            dedup.set(key, {
              week: r.week,
              dow: r.dow,
              pair: r.pair,
              time: r.time || '',
              room: r.room || '',
              subject: r.subject || '',
              kind: r.kind || '',
              groups
            });
          }
        }
        const lessons = [...dedup.values()];
        if (lessons.length) {
          results.push({
            id: item.id,
            name: item.name,
            short: shortTeacherName(item.name),
            lessons
          });
        }
        done++;
        if (options.onProgress && (done % 50 === 0 || done === teacherList.length)) {
          options.onProgress(done, teacherList.length);
        }
        return;
      } catch (err) {
        lastErr = err;
        await new Promise(r => setTimeout(r, 350 * (attempt + 1)));
      }
    }
    failed++;
    if (options.onWarn) options.onWarn(`Skip ${item.name}: ${lastErr?.message || lastErr}`);
  }

  const workers = Array.from({ length: Math.min(concurrency, teacherList.length) }, async () => {
    while (cursor < teacherList.length) {
      const idx = cursor++;
      await fetchOne(teacherList[idx]);
    }
  });
  await Promise.all(workers);

  if (failed > Math.max(10, Math.floor(teacherList.length * 0.1)) || results.length < Math.floor(teacherList.length * 0.5)) {
    throw new Error(`Слишком много ошибок при сборе расписания преподавателей (${failed} из ${teacherList.length})`);
  }

  const snapshot = validateTeacherScheduleSnapshot({
    ok: true,
    source: 'БГТУ',
    period,
    currentWeek,
    fetchedAt: new Date().toISOString(),
    teachers: results
  });
  if (!snapshot) throw new Error('Не удалось собрать корректный снимок расписания преподавателей');
  return { snapshot, totalListed: teacherList.length, failed };
}

module.exports = {
  collectTeacherSchedules,
  validateTeacherScheduleSnapshot,
  shortTeacherName,
  cleanGroups,
  pickRegularPeriod,
  parseTeacherOptions
};

if (require.main === module) {
  const args = process.argv.slice(2);
  const outIdx = args.indexOf('--out');
  const outPath = outIdx >= 0 && args[outIdx + 1]
    ? path.resolve(args[outIdx + 1])
    : path.join(__dirname, '..', 'teachers-schedule.json');
  const periodIdx = args.indexOf('--period');
  const period = periodIdx >= 0 && args[periodIdx + 1] ? args[periodIdx + 1] : undefined;

  const started = Date.now();
  collectTeacherSchedules({
    period,
    onProgress: (d, total) => console.log(`Progress: ${d}/${total}`),
    onWarn: msg => console.warn('[warn]', msg)
  }).then(({ snapshot, totalListed, failed }) => {
    const tmp = `${outPath}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(snapshot) + '\n', 'utf8');
    fs.renameSync(tmp, outPath);
    const sec = ((Date.now() - started) / 1000).toFixed(1);
    const kb = (fs.statSync(outPath).size / 1024).toFixed(1);
    console.log(`Collected ${snapshot.teacherCount}/${totalListed} teachers (${snapshot.lessonCount} lessons, failed=${failed}, period=${snapshot.period}, week=${snapshot.currentWeek}) -> ${outPath} (${kb} KB) in ${sec}s`);
  }).catch(err => {
    console.error(err.message || err);
    process.exit(1);
  });
}
