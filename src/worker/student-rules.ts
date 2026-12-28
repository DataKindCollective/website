import type { Db } from './db.ts';
import { ageOn } from './util.ts';

export type Level = 'high_school' | 'college' | 'not_in_school';
export const levelOf = (grade: string): Level => (grade.startsWith('hs') ? 'high_school' : ['early', 'returning', 'changing'].includes(grade) ? 'not_in_school' : 'college');

/** Any volunteer's profile. Most volunteers are students, but not all: see level. */
export interface StudentProfile {
  user_id: number; birth_date: string; level: Level; grade: string; school: string; skills: string; causes: string; hours_per_week: number; linkedin: string;
}
export const studentProfile = (db: Db, userId: number) => db.one<StudentProfile>('SELECT * FROM student_profiles WHERE user_id = ?', userId);

/** In school: the school confirms it. Otherwise we confirm who they are ourselves, as for mentors. */
export const inSchool = (p: StudentProfile) => p.level !== 'not_in_school';
/** Under 18: needs signed consent from a parent or guardian. */
export const isMinor = (p: StudentProfile) => ageOn(p.birth_date) < 18;
/** High schoolers and anyone under 18: mentors and volunteers who aren't in school must be screened to join their team. */
export const needsScreenedMentor = (p: StudentProfile) => p.level === 'high_school' || isMinor(p);
