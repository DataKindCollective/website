import type { Db } from './db.ts';
import { ageOn } from './util.ts';

export interface StudentProfile {
  user_id: number; birth_date: string; level: 'high_school' | 'college'; grade: string; school: string; skills: string; causes: string; hours_per_week: number;
}
export const studentProfile = (db: Db, userId: number) => db.one<StudentProfile>('SELECT * FROM student_profiles WHERE user_id = ?', userId);

/** Under 18: needs signed consent from a parent or guardian. */
export const isMinor = (p: StudentProfile) => ageOn(p.birth_date) < 18;
/** High schoolers and anyone under 18: their mentors must be screened first. */
export const needsScreenedMentor = (p: StudentProfile) => p.level === 'high_school' || isMinor(p);
