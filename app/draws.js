'use strict';
// Who got which prize, in SQLite: one row per recipient instead of rewriting a whole JSON file on every open.
const fs = require('node:fs');
const { DatabaseSync } = require('node:sqlite');

function openDraws(file, legacyJson) {
  const db = new DatabaseSync(file);
  db.exec(`PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;
    CREATE TABLE IF NOT EXISTS draws (key TEXT PRIMARY KEY, code TEXT NOT NULL, at TEXT NOT NULL)`);
  // one-time move of the old draws.json; the file is kept renamed as a backup
  if (legacyJson && fs.existsSync(legacyJson)) {
    const old = JSON.parse(fs.readFileSync(legacyJson, 'utf8'));
    const add = db.prepare('INSERT OR IGNORE INTO draws (key, code, at) VALUES (?, ?, ?)');
    const now = new Date().toISOString();
    db.exec('BEGIN');
    for (const [key, code] of Object.entries(old)) add.run(key, String(code), now);
    db.exec('COMMIT');
    fs.renameSync(legacyJson, `${legacyJson}.migrated`);
  }
  const get = db.prepare('SELECT code FROM draws WHERE key = ?');
  const set = db.prepare('INSERT INTO draws (key, code, at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET code = excluded.code, at = excluded.at');
  return {
    get: (key) => get.get(key)?.code,
    set: (key, code) => { set.run(key, code, new Date().toISOString()); },
    close: () => db.close(),
  };
}

module.exports = { openDraws };
