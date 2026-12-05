'use strict';
// Read only the public index and anonymous replay payloads. Never request owner mappings.
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const crypto = require('node:crypto');
const Replay = require('../../rules/replay');

const base = 'https://haikyuu-playmat-default-rtdb.asia-southeast1.firebasedatabase.app';
const output = process.argv[2];
if (!output || !output.endsWith('.json.gz')) throw Error('Usage: node snapshot-public-replays.cjs output.json.gz');
const capturedAt = Date.now();
const url = (key, params = {}) => base + '/' + key + '.json?' + new URLSearchParams(params);

async function get(key, params) {
  let last;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const response = await fetch(url(key, params), {signal: AbortSignal.timeout(30000)});
      if (!response.ok) throw Error(key + ': HTTP ' + response.status);
      return await response.json();
    } catch (error) {
      last = error;
      if (attempt < 3) await new Promise(resolve => setTimeout(resolve, 750 * (attempt + 1)));
    }
  }
  throw last;
}

async function run() {
  const index = new Map();
  let cursor = capturedAt;
  for (;;) {
    const page = await get('publicReplayIndex', {orderBy: '"createdAt"', endAt: String(cursor), limitToLast: '20'});
    const entries = Object.entries(page || {});
    if (!entries.length) break;
    for (const [id, info] of entries) {
      if (!/^[a-f0-9]{32}$/.test(id) || !Number.isSafeInteger(info.createdAt)) throw Error('Invalid public index entry');
      index.set(id, info);
    }
    const oldest = Math.min(...entries.map(([, info]) => info.createdAt));
    const boundary = await get('publicReplayIndex', {orderBy: '"createdAt"', equalTo: String(oldest), limitToLast: '20'});
    if (Object.keys(boundary || {}).length === 20) throw Error('Pagination tie at ' + oldest + '; cannot prove completeness');
    for (const [id, info] of Object.entries(boundary || {})) index.set(id, info);
    if (oldest <= 0) break;
    cursor = oldest - 1;
    if (index.size % 100 < 20) console.log('Indexed', index.size);
  }
  const entries = [...index].sort((a, b) => a[1].createdAt - b[1].createdAt || a[0].localeCompare(b[0]));
  const rows = new Array(entries.length);
  let next = 0;
  async function worker() {
    while (next < entries.length) {
      const i = next++;
      const [id, info] = entries[i];
      if (info.origin !== undefined && info.origin !== 'solo-ai-research') throw Error('Unknown public source: ' + info.origin);
      const raw = await get('publicReplays/' + id);
      if (raw === null) continue; // Consent was withdrawn during the snapshot.
      const record = typeof raw === 'string' ? Replay.parse(raw) : Replay.validate(raw);
      if (record.id !== id) throw Error('Replay/index ID mismatch: ' + id);
      const current = await get('publicReplayIndex/' + id);
      if (current === null) continue; // Check again before including a record.
      rows[i] = {id, source: info.origin === 'solo-ai-research' ? 'solo-ai-research' : 'multiplayer', record};
      if ((i + 1) % 50 === 0) console.log('Fetched', i + 1, '/', entries.length);
    }
  }
  await Promise.all(Array.from({length: 6}, worker));
  const valid = rows.filter(Boolean);
  const payload = Buffer.from(JSON.stringify(valid));
  const compressed = zlib.gzipSync(payload, {level: 9, mtime: 0});
  fs.mkdirSync(path.dirname(output), {recursive: true});
  fs.writeFileSync(output + '.tmp', compressed);
  fs.renameSync(output + '.tmp', output);
  const summary = {capturedAt, indexed: entries.length, records: valid.length, withdrawnDuringCapture: entries.length - valid.length,
    sources: valid.reduce((a, row) => (a[row.source] = (a[row.source] || 0) + 1, a), {}),
    strictModeRecords: valid.filter(row => row.record.options.mode === 'strict' && !row.record.commands.some(command => command.kind === 'manual')).length,
    earliest: Math.min(...valid.map(row => row.record.createdAt)), latest: Math.max(...valid.map(row => row.record.createdAt)),
    jsonBytes: payload.length, gzipBytes: compressed.length,
    sha256: crypto.createHash('sha256').update(compressed).digest('hex')};
  fs.writeFileSync(output.replace(/\.json\.gz$/, '.manifest.json'), JSON.stringify(summary, null, 2) + '\n');
  console.log(JSON.stringify(summary, null, 2));
}
run().catch(error => {console.error(error); process.exitCode = 1;});
