// The rules for who can join a project. Every way of adding someone goes through joinProblem().
import { getChecks } from './checks.ts';
import type { Db, User } from './db.ts';
import { isScreened, mentorProfile } from './mentor.tsx';
import type { Project } from './projects.tsx';
import { inSchool, isMinor, needsScreenedMentor, studentProfile } from './student-rules.ts';

export interface Member { id: number; user_id: number; role: 'volunteer' | 'mentor'; status: string; exception_reason: string; name: string; email: string }
export const team = (db: Db, projectId: number, status = 'active') =>
  db.all<Member>('SELECT m.*, u.name, u.email FROM project_members m JOIN users u ON u.id = m.user_id WHERE m.project_id = ? AND m.status = ? ORDER BY m.role, m.id', projectId, status);
/** The people to show on a project: the current team, or the final one once it is complete. */
export const teamOf = (db: Db, p: Project) => team(db, p.id, p.status === 'completed' ? 'completed' : 'active');

export const activeProjects = (db: Db, userId: number) =>
  db.one<{ n: number }>("SELECT count(*) n FROM project_members WHERE user_id = ? AND status = 'active'", userId)!.n;

const isProtected = (db: Db, userId: number) => { const p = studentProfile(db, userId); return Boolean(p && needsScreenedMentor(p)); };

/** Mentors, and adult volunteers who aren't in school, are screened before joining a team with someone protected. */
const mustBeScreened = (db: Db, userId: number, role: string) => {
  const p = role === 'mentor' ? undefined : studentProfile(db, userId);
  return role === 'mentor' || Boolean(p && !inSchool(p));
};
const unsafeFor = (db: Db, userId: number, role: string) => mustBeScreened(db, userId, role) && !isScreened(db, userId);

/** What still has to happen before someone can be approved. */
export function approvalBlockers(db: Db, user: User): string[] {
  const checks = getChecks(db, user.id);
  const need = (kind: keyof typeof checks, text: string) => (checks[kind]?.status === 'passed' ? [] : [text]);
  if (user.role === 'nonprofit') {
    return [...need('kyb', 'Confirm the organization'), ...need('stakeholder', 'Confirm the stakeholder'), ...need('call', 'Hold the scoping call')];
  }
  if (user.role === 'mentor') {
    return [...(mentorProfile(db, user.id)?.conduct_agreed_at ? [] : ['Wait for them to agree to the code of conduct']), ...need('identity', 'Confirm their identity'), ...need('call', 'Hold a short call')];
  }
  const profile = studentProfile(db, user.id);
  if (!profile) return ['Wait for their profile'];
  if (!inSchool(profile)) return [...need('identity', 'Confirm their identity'), ...need('call', 'Hold a short call')];
  return [...need('school', 'Confirm the school form'), ...(isMinor(profile) ? need('parent', 'Confirm the parent consent') : [])];
}

/** Why this person can't join, or '' if they can. */
export function joinProblem(db: Db, project: Project, user: User | undefined, exception: string): string {
  if (!user || user.status !== 'approved' || (user.role !== 'student' && user.role !== 'mentor')) return 'Choose an approved volunteer or mentor.';
  if (project.status !== 'open' && project.status !== 'active') return 'Open the project for matching first.';
  const members = team(db, project.id);
  if (members.some((m) => m.user_id === user.id)) return `${user.name} is already on this project.`;
  const busy = activeProjects(db, user.id);
  if (user.role === 'student') {
    if (approvalBlockers(db, user).length) return `${user.name} is missing a check. Finish it on their page first.`;
    if (busy && !exception) return `${user.name} is already on a project. Volunteers work on one at a time, so add a reason to make an exception.`;
    const unscreened = isProtected(db, user.id) ? members.filter((m) => unsafeFor(db, m.user_id, m.role)) : [];
    if (unscreened.length) return `${user.name} is in high school or under 18. Finish safety screening for ${unscreened.map((m) => m.name).join(', ')} first.`;
  } else {
    const capacity = mentorProfile(db, user.id)?.capacity ?? 1;
    if (busy >= capacity && !exception) return `${user.name} offered to take ${capacity} at once and is already there. Add a reason to make an exception.`;
  }
  if (unsafeFor(db, user.id, user.role) && members.some((m) => m.role === 'volunteer' && isProtected(db, m.user_id))) {
    return `This team has someone in high school or under 18. Finish safety screening for ${user.name} first.`;
  }
  return '';
}

export const addMember = (db: Db, project: Project, user: User, exception: string) =>
  db.insert('project_members', {
    project_id: project.id, user_id: user.id, role: user.role === 'mentor' ? 'mentor' : 'volunteer', joined_at: Date.now(),
    exception_reason: activeProjects(db, user.id) ? exception : '',
  });

/** Takes someone who is no longer screened off every team that has someone else who is protected. */
export function removeFromProtectedTeams(db: Db, userId: number): number {
  const seats = db.all<{ id: number; project_id: number }>("SELECT id, project_id FROM project_members WHERE user_id = ? AND status = 'active'", userId)
    .filter((seat) => team(db, seat.project_id).some((m) => m.user_id !== userId && m.role === 'volunteer' && isProtected(db, m.user_id)));
  for (const seat of seats) db.run("UPDATE project_members SET status = 'removed' WHERE id = ?", seat.id);
  return seats.length;
}

/** Moves a project to its next status. Returns why it can't, or ''. */
export function moveProject(db: Db, project: Project, to: Project['status'], actor: string, note = ''): string {
  const allowed: Record<Project['status'], Project['status'][]> = {
    requested: ['open', 'declined'], open: ['active', 'declined'], active: ['review'], review: ['active', 'completed'], completed: [], declined: ['requested'],
  };
  if (!allowed[project.status].includes(to)) return "This project can't move to that step.";
  if (to === 'open' && db.one<User>('SELECT * FROM users WHERE id = ?', project.stakeholder_id)?.status !== 'approved') return 'Approve the nonprofit first.';
  if (to === 'active' && project.status === 'open') {
    const members = team(db, project.id);
    if (!members.some((m) => m.role === 'volunteer') || !members.some((m) => m.role === 'mentor')) return 'Add at least one volunteer and one mentor first.';
  }
  db.tx(() => {
    db.run('UPDATE projects SET status = ?, status_note = ?, completed_at = ? WHERE id = ?', to, note, to === 'completed' ? Date.now() : null, project.id);
    // Finishing (or declining) frees volunteers for their next project.
    if (to === 'completed' || to === 'declined') db.run("UPDATE project_members SET status = ? WHERE project_id = ? AND status = 'active'", to === 'completed' ? 'completed' : 'removed', project.id);
    db.audit(actor, `moved project to ${to}`, `project ${project.id}`);
  });
  return '';
}

export const projectStatus = { requested: 'Requested', open: 'Building the team', active: 'In progress', review: 'Ready for review', completed: 'Complete', declined: 'Declined' };
export const shortName = (name: string) => { const [first, ...rest] = name.split(/\s+/); return rest.length ? `${first} ${rest.at(-1)![0]}.` : first; };
