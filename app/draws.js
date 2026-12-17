'use strict';
// Who got which prize, in SQLite: one row per recipient instead of rewriting a whole JSON file on every open.
// grp — the campaign group (the key starts with it; "group" is an SQL keyword), claimed_at — "claim bonus" was pressed.
const fs = require('node:fs');
const { DatabaseSync } = require('node:sqlite');

function openDraws(file, legacyJson) {
  const db = new DatabaseSync(file);
  db.exec(`PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;
    CREATE TABLE IF NOT EXISTS draws (key TEXT PRIMARY KEY, code TEXT NOT NULL, at TEXT NOT NULL)`);
  // 2026-12-17: group and claim columns; old rows get the group from their key ("group:who")
  const cols = db.prepare('PRAGMA table_info(draws)').all().map((c) => c.name);
  if (!cols.includes('grp')) db.exec('ALTER TABLE draws ADD COLUMN grp TEXT');
  if (!cols.includes('claimed_at')) db.exec('ALTER TABLE draws ADD COLUMN claimed_at TEXT');
  db.exec(`UPDATE draws SET grp = substr(key, 1, instr(key, ':') - 1) WHERE grp IS NULL AND instr(key, ':') > 0;
    CREATE INDEX IF NOT EXISTS idx_draws_grp ON draws (grp, at)`);
  // one-time move of the old draws.json; the file is kept renamed as a backup
  if (legacyJson && fs.existsSync(legacyJson)) {
    const old = JSON.parse(fs.readFileSync(legacyJson, 'utf8'));
    const add = db.prepare('INSERT OR IGNORE INTO draws (key, code, at, grp) VALUES (?, ?, ?, ?)');
    const now = new Date().toISOString();
    db.exec('BEGIN');
    for (const [key, code] of Object.entries(old)) add.run(key, String(code), now, key.split(':')[0]);
    db.exec('COMMIT');
    fs.renameSync(legacyJson, `${legacyJson}.migrated`);
  }
  const get = db.prepare('SELECT code FROM draws WHERE key = ?');
  // a redraw (prize removed from the campaign since) is a new open: the claim mark of the old prize goes
  const set = db.prepare(`INSERT INTO draws (key, code, at, grp) VALUES (?, ?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET code = excluded.code, at = excluded.at, grp = excluded.grp, claimed_at = NULL`);
  const claim = db.prepare('UPDATE draws SET claimed_at = ? WHERE key = ? AND claimed_at IS NULL');
  const stats = db.prepare(`SELECT substr(at, 1, 10) AS day, code, COUNT(*) AS opens, COUNT(claimed_at) AS claims
    FROM draws WHERE grp = ? AND at >= ? GROUP BY day, code`);
  return {
    get: (key) => get.get(key)?.code,
    set: (key, code) => { set.run(key, code, new Date().toISOString(), key.split(':')[0]); },
    // true only for the first claim of this draw
    claim: (key) => Number(claim.run(new Date().toISOString(), key).changes) > 0,
    // [{ grp, day, code, opens, claims }] of the groups since the ISO date
    stats: (groups, since) => groups.flatMap((grp) => stats.all(grp, since).map((r) => ({ grp, day: r.day, code: r.code, opens: Number(r.opens), claims: Number(r.claims) }))),
    close: () => db.close(),
  };
}

module.exports = { openDraws };
