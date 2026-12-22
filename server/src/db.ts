import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { CallState, Expected, LedgerRow, Pin } from '../../src/core/types';

export type Settings = { onDuty: boolean; expected: Expected[]; pins: Pin[]; blocked: string[] };
export type User = { id: string; phone: string; settings: Settings };
export type Call = { id: string; userId: string; state: CallState; turn: number; reply: string; filed: boolean; updated: number };

const EMPTY: Settings = { onDuty: false, expected: [], pins: [], blocked: [] };
const sha = (s: string) => createHash('sha256').update(s).digest('hex');

type Row = Record<string, string | number | null>;

export class Db {
  private d: DatabaseSync;
  constructor(file: string, private secret: string) {
    if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
    this.d = new DatabaseSync(file);
    this.d.exec(`
      PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, phone TEXT UNIQUE NOT NULL, token TEXT UNIQUE NOT NULL, settings TEXT NOT NULL, ringing_until INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS contacts (user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, hash TEXT NOT NULL, PRIMARY KEY (user_id, hash));
      CREATE TABLE IF NOT EXISTS calls (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, state TEXT NOT NULL, turn INTEGER NOT NULL, reply TEXT NOT NULL, filed INTEGER NOT NULL DEFAULT 0, updated INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS ledger (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, at INTEGER NOT NULL, row TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS failures (user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, at INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS ledger_user ON ledger (user_id, at);
      CREATE INDEX IF NOT EXISTS failures_user ON failures (user_id, at);
    `);
  }
  close() { this.d.close(); }
  private one(sql: string, ...a: (string | number)[]) { return this.d.prepare(sql).get(...a) as Row | undefined; }
  private all(sql: string, ...a: (string | number)[]) { return this.d.prepare(sql).all(...a) as Row[]; }
  private run(sql: string, ...a: (string | number)[]) { return Number(this.d.prepare(sql).run(...a).changes); }

  private user(r?: Row): User | null {
    return r ? { id: String(r.id), phone: String(r.phone), settings: { ...EMPTY, ...JSON.parse(String(r.settings)) } } : null;
  }
  /** Returns the app's token once. Only its hash is stored. */
  addUser(phone: string): { id: string; token: string } | null {
    if (this.userByPhone(phone)) return null;
    const id = randomUUID();
    const token = randomBytes(32).toString('base64url');
    this.run('INSERT INTO users (id, phone, token, settings) VALUES (?,?,?,?)', id, phone, sha(token), JSON.stringify(EMPTY));
    return { id, token };
  }
  userByPhone(p: string) { return this.user(this.one('SELECT * FROM users WHERE phone = ?', p)); }
  userByToken(t: string) { return this.user(this.one('SELECT * FROM users WHERE token = ?', sha(t))); }
  userById(id: string) { return this.user(this.one('SELECT * FROM users WHERE id = ?', id)); }
  removeUser(id: string) { this.run('DELETE FROM users WHERE id = ?', id); }
  saveSettings(id: string, s: Settings) { this.run('UPDATE users SET settings = ? WHERE id = ?', JSON.stringify(s), id); }

  startRinging(id: string, until: number) { this.run('UPDATE users SET ringing_until = ? WHERE id = ?', until, id); }
  isRinging(id: string, now: number) { return Number(this.one('SELECT ringing_until FROM users WHERE id = ?', id)?.ringing_until ?? 0) > now; }

  /** Contacts are kept only as keyed hashes, so the table alone reveals no numbers. */
  private hash(user: string, phone: string) { return createHmac('sha256', this.secret).update(`${user}|${phone}`).digest('hex'); }
  setContacts(user: string, phones: string[]) {
    this.tx(() => {
      this.run('DELETE FROM contacts WHERE user_id = ?', user);
      const add = this.d.prepare('INSERT OR IGNORE INTO contacts VALUES (?,?)');
      for (const p of phones) add.run(user, this.hash(user, p));
    });
  }
  isContact(user: string, phone: string) { return !!this.one('SELECT 1 x FROM contacts WHERE user_id = ? AND hash = ?', user, this.hash(user, phone)); }

  addFailures(user: string, n: number, at: number) { for (let i = 0; i < n; i++) this.run('INSERT INTO failures VALUES (?,?)', user, at); }
  failuresSince(user: string, at: number) { return Number(this.one('SELECT COUNT(*) n FROM failures WHERE user_id = ? AND at > ?', user, at)?.n ?? 0); }

  call(id: string): Call | null {
    const r = this.one('SELECT * FROM calls WHERE id = ?', id);
    return r ? { id, userId: String(r.user_id), state: JSON.parse(String(r.state)), turn: Number(r.turn), reply: String(r.reply), filed: !!r.filed, updated: Number(r.updated) } : null;
  }
  saveCall(c: Omit<Call, 'filed'>) {
    this.run(
      `INSERT INTO calls (id, user_id, state, turn, reply, updated) VALUES (?,?,?,?,?,?)
       ON CONFLICT(id) DO UPDATE SET state = excluded.state, turn = excluded.turn, reply = excluded.reply, updated = excluded.updated`,
      c.id, c.userId, JSON.stringify(c.state), c.turn, c.reply, c.updated,
    );
  }
  unfiledBefore(t: number) { return this.all('SELECT id FROM calls WHERE filed = 0 AND updated < ?', t).map((r) => String(r.id)); }
  forget(t: number) {
    this.run('DELETE FROM calls WHERE filed = 1 AND updated < ?', t);
    this.run('DELETE FROM failures WHERE at < ?', t - 48 * 3600_000);
  }

  /** Adds the ledger row and erases the caller's words in one step. */
  file(c: Call, row: LedgerRow) {
    this.tx(() => {
      this.run('INSERT OR IGNORE INTO ledger VALUES (?,?,?,?)', row.id, c.userId, row.at, JSON.stringify(row));
      this.run('UPDATE calls SET filed = 1, state = ? WHERE id = ?', JSON.stringify({ ...c.state, stage: 'done', heard: [], pending: undefined }), c.id);
    });
  }
  ledger(user: string, limit = 500): LedgerRow[] {
    return this.all('SELECT row FROM ledger WHERE user_id = ? ORDER BY at DESC, rowid DESC LIMIT ?', user, limit).map((r) => JSON.parse(String(r.row)));
  }
  setStatus(user: string, id: string, status: LedgerRow['status']) {
    return this.run("UPDATE ledger SET row = json_set(row, '$.status', ?) WHERE user_id = ? AND id = ?", status, user, id) > 0;
  }
  deleteRow(user: string, id: string) { return this.run('DELETE FROM ledger WHERE user_id = ? AND id = ?', user, id) > 0; }

  private tx(f: () => void) {
    this.d.exec('BEGIN IMMEDIATE');
    try { f(); this.d.exec('COMMIT'); } catch (e) { this.d.exec('ROLLBACK'); throw e; }
  }
}
