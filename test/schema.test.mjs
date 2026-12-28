import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { migrations } from '../src/worker/schema.ts';

test('updating the database keeps existing volunteers', () => {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  db.exec(migrations[0]);
  db.exec(`INSERT INTO users (id, email, role, created_at) VALUES (7, 'a@example.org', 'student', 0);
    INSERT INTO student_profiles VALUES (7, '2005-01-01', 'college', 'c3', 'Example College', 'SQL', 'Food', 5)`);
  for (const m of migrations.slice(1)) db.exec(m);
  assert.deepEqual({ ...db.prepare('SELECT * FROM student_profiles').get() },
    { user_id: 7, birth_date: '2005-01-01', level: 'college', grade: 'c3', school: 'Example College', skills: 'SQL', causes: 'Food', hours_per_week: 5, linkedin: '' });
  db.exec('DELETE FROM users WHERE id = 7');
  assert.equal(db.prepare('SELECT count(*) n FROM student_profiles').get().n, 0, 'profiles still go with their account');
});
