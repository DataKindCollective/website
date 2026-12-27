import { migrations } from './schema.ts';

export type Role = 'student' | 'mentor' | 'nonprofit' | 'admin';
export type Status = 'draft' | 'submitted' | 'needs_info' | 'approved' | 'declined';
export interface User {
  id: number; email: string; role: Role; name: string; status: Status; status_note: string;
  submitted_at: number | null; decided_at: number | null; created_at: number;
}
type Value = string | number | null | ArrayBuffer;

export class Db {
  constructor(private storage: DurableObjectStorage) {}
  all<T = Record<string, any>>(sql: string, ...params: Value[]): T[] {
    return this.storage.sql.exec(sql, ...params).toArray() as T[];
  }
  one<T = Record<string, any>>(sql: string, ...params: Value[]): T | undefined {
    return this.all<T>(sql, ...params)[0];
  }
  run(sql: string, ...params: Value[]) { this.storage.sql.exec(sql, ...params); }
  /** Runs an INSERT and returns the new row's id. */
  insert(table: string, row: Record<string, Value>): number {
    const keys = Object.keys(row);
    return this.one<{ id: number }>(
      `INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')}) RETURNING rowid AS id`,
      ...Object.values(row),
    )!.id;
  }
  /** Inserts or updates a profile row keyed by user_id. */
  saveProfile(table: string, userId: number, row: Record<string, Value>) {
    const keys = Object.keys(row);
    this.run(
      `INSERT INTO ${table} (user_id,${keys.join(',')}) VALUES (?${',?'.repeat(keys.length)})
       ON CONFLICT(user_id) DO UPDATE SET ${keys.map((k) => `${k}=excluded.${k}`).join(',')}`,
      userId, ...Object.values(row),
    );
  }
  tx<T>(fn: () => T): T { return this.storage.transactionSync(fn); }
  audit(actor: string, action: string, target: string) {
    this.run('INSERT INTO audit_log (at,actor,action,target) VALUES (?,?,?,?)', Date.now(), actor, action, target);
  }

  migrate() {
    this.run('CREATE TABLE IF NOT EXISTS schema_version (version INTEGER NOT NULL)');
    const current = this.one<{ v: number | null }>('SELECT max(version) v FROM schema_version')?.v ?? 0;
    for (let i = current; i < migrations.length; i++) {
      this.tx(() => {
        this.run(migrations[i]);
        this.run('INSERT INTO schema_version VALUES (?)', i + 1);
      });
    }
  }
}
