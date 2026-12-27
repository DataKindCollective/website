import type { Db, User } from './db.ts';

export type CheckKind = 'kyb' | 'stakeholder' | 'call' | 'school' | 'parent' | 'identity' | 'background' | 'training';
export interface CheckRow { kind: CheckKind; status: 'requested' | 'signed' | 'passed' | 'failed'; note: string; updated_at: number }

export const getChecks = (db: Db, userId: number) =>
  Object.fromEntries(db.all<CheckRow>('SELECT * FROM checks WHERE user_id = ?', userId).map((r) => [r.kind, r])) as Partial<Record<CheckKind, CheckRow>>;

export const setCheck = (db: Db, userId: number, kind: CheckKind, status: CheckRow['status'], note = '') =>
  db.run(`INSERT INTO checks VALUES (?,?,?,?,?) ON CONFLICT(user_id, kind) DO UPDATE SET status=excluded.status, note=excluded.note, updated_at=excluded.updated_at`,
    userId, kind, status, note, Date.now());

/** Applicants can edit until they submit, and again if we ask for more information. */
export const canEdit = (user: User) => user.status === 'draft' || user.status === 'needs_info';
