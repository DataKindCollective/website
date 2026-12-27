// Every number on the dashboards is worked out here, from milestones and logged hours.
import type { Db } from './db.ts';
import type { Project } from './projects.tsx';
import { addDays, daysBetween, today } from './util.ts';

export interface Milestone { id: number; project_id: number; title: string; due_date: string; status: 'todo' | 'doing' | 'done'; done_at: number | null }
export const milestones = (db: Db, projectId: number) => db.all<Milestone>('SELECT * FROM milestones WHERE project_id = ? ORDER BY due_date, id', projectId);

export type Health = 'not_started' | 'no_plan' | 'on_track' | 'behind' | 'late' | 'review' | 'completed' | 'closed';
export const healthText: Record<Health, string> = {
  not_started: 'Not started', no_plan: 'Needs milestones', on_track: 'On track', behind: 'Falling behind', late: 'Past its finish date', review: 'Ready for review', completed: 'Complete', closed: 'Declined',
};

export function metrics(db: Db, p: Project) {
  const now = today();
  const list = milestones(db, p.id);
  const done = list.filter((m) => m.status === 'done').length;
  const overdue = list.filter((m) => m.status !== 'done' && m.due_date < now).length;
  const progress = p.status === 'completed' ? 100 : list.length ? Math.round((done / list.length) * 100) : 0;
  const elapsed = Math.round(Math.min(1, Math.max(0, daysBetween(p.start_date, now) / daysBetween(p.start_date, p.end_date))) * 100);
  const daysLeft = daysBetween(now, p.end_date);
  // "Behind" means a milestone is overdue, or progress trails the calendar by more than a quarter of the project.
  const health: Health = p.status === 'completed' ? 'completed' : p.status === 'declined' ? 'closed' : p.status === 'review' ? 'review'
    : p.status !== 'active' ? 'not_started' : daysLeft < 0 ? 'late' : !list.length ? 'no_plan' : overdue || elapsed - progress > 25 ? 'behind' : 'on_track';
  return { list, done, total: list.length, overdue, progress, elapsed, daysLeft, health, hours: hoursTotal(db, 'project_id = ?', p.id) };
}

export const hoursTotal = (db: Db, where = '1 = 1', ...params: (string | number)[]) =>
  db.one<{ h: number }>(`SELECT coalesce(sum(hours), 0) h FROM hours WHERE ${where}`, ...params)!.h;

/** Hours for each of the last eight weeks, starting on Mondays. */
export function weeklyHours(db: Db, where = '1 = 1', ...params: (string | number)[]) {
  const now = today();
  const monday = addDays(now, -((new Date(now).getUTCDay() + 6) % 7));
  const first = addDays(monday, -49);
  const rows = db.all<{ work_date: string; h: number }>(`SELECT work_date, sum(hours) h FROM hours WHERE work_date >= ? AND ${where} GROUP BY work_date`, first, ...params);
  const weeks = Array.from({ length: 8 }, (_, i) => ({ start: addDays(first, i * 7), hours: 0 }));
  for (const r of rows) { const week = weeks[Math.floor(daysBetween(first, r.work_date) / 7)]; if (week) week.hours += r.h; }
  return weeks;
}
export const monthStart = () => `${today().slice(0, 7)}-01`;
export const plural = (n: number, one: string, many = `${one}s`) => `${showHours(n)} ${n === 1 ? one : many}`;
export const showHours = (n: number) => String(Math.round(n * 10) / 10);
