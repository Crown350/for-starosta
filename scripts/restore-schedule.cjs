// Preserve the last deployed snapshot when BGTU is temporarily unavailable.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { validateScheduleSnapshot } = require('../server');

const repo = process.env.GITHUB_REPOSITORY;
const defaultUrl = repo && /^[a-z0-9_.-]+\/[a-z0-9_.-]+$/i.test(repo)
  ? `https://${repo.split('/')[0].toLowerCase()}.github.io/${repo.split('/')[1]}/schedule.json`
  : 'https://crown350.github.io/for-starosta/schedule.json';
const snapshotUrl = process.env.RESTORE_SCHEDULE_URL || defaultUrl;

(async () => {
  const res = await fetch(snapshotUrl, { cache: 'no-store', signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`Snapshot: HTTP ${res.status}`);
  const text = await res.text();
  if (Buffer.byteLength(text, 'utf8') > 512 * 1024) throw new Error('Snapshot too large');
  const raw = JSON.parse(text);
  if (!raw || raw.mock) throw new Error('Invalid snapshot');
  const data = validateScheduleSnapshot(raw);
  if (!data) throw new Error('Invalid snapshot schema');

  const file = path.join(__dirname, '../schedule.json');
  const current = JSON.parse(fs.readFileSync(file, 'utf8'));
  const group = process.env.GROUP || current.group;
  if (!group || data.group.toLowerCase() !== group.toLowerCase()) throw new Error('Group mismatch');

  const nextMs = Date.parse(data.fetchedAt);
  const curMs = Number.isFinite(Date.parse(current.fetchedAt)) ? Date.parse(current.fetchedAt) : -Infinity;
  if (nextMs > curMs) {
    fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n', 'utf8');
    console.log(`Сохранён опубликованный снимок: ${data.lessons.length} занятий, ${data.fetchedAt}`);
  } else {
    console.log(`Текущий снимок актуален (${current.fetchedAt || 'без даты'})`);
  }
})().catch(e => { console.warn(e.message); process.exitCode = 1; });
