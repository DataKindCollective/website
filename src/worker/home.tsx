// /portal/: each person's landing page.
import { Hono } from 'hono';
import { hoursTotal, metrics, monthStart, plural, showHours, weeklyHours, type Milestone } from './analytics.ts';
import { only } from './auth.tsx';
import { HealthPill, Progress, Tiles, WeeklyChart } from './charts.tsx';
import type { Db, User } from './db.ts';
import { isScreened, mentorProfile } from './mentor.tsx';
import { projectStatus, team } from './matching.ts';
import { orgOf } from './nonprofit.tsx';
import { HoursForm } from './project-pages.tsx';
import type { Project } from './projects.tsx';
import { page, type App, type Ctx } from './ui.tsx';
import { addDays, showDate, today } from './util.ts';

type Listed = Project & { legal_name: string };
const LIST = 'SELECT p.*, o.legal_name FROM projects p JOIN organizations o ON o.id = p.org_id';
const memberOf = (db: Db, userId: number, status: string) =>
  db.all<Listed>(`${LIST} JOIN project_members m ON m.project_id = p.id WHERE m.user_id = ? AND m.status = ? ORDER BY p.end_date`, userId, status);
const first = (user: User) => user.name.split(/\s+/)[0];

const ProjectCard = ({ db, p }: { db: Db; p: Listed }) => {
  const m = metrics(db, p);
  const running = p.status === 'active' || p.status === 'review';
  return <article class="panel">
    <h3><a href={`/portal/projects/${p.id}`}>{p.title}</a></h3>
    <p>{p.legal_name} <HealthPill health={m.health} /></p>
    <Progress {...m} showToday={running} />
    <p>{running ? (m.daysLeft < 0 ? `Was due ${showDate(p.end_date)}` : `${plural(m.daysLeft, 'day')} left`) : projectStatus[p.status]}. {plural(m.hours, 'hour')} given.</p>
  </article>;
};
const Past = ({ projects }: { projects: Listed[] }) => projects.length ? <><h2>Finished projects</h2><ul>{projects.map((p) => <li><a href={`/portal/projects/${p.id}`}>{p.title}</a> for {p.legal_name}</li>)}</ul></> : null;

function upcoming(db: Db, projects: Listed[], days = 14) {
  const until = addDays(today(), days);
  return projects.filter((p) => p.status === 'active').flatMap((p) =>
    db.all<Milestone>("SELECT * FROM milestones WHERE project_id = ? AND status != 'done' AND due_date <= ?", p.id, until).map((m) => ({ ...m, project: p.title })))
    .sort((a, b) => a.due_date.localeCompare(b.due_date));
}
const Upcoming = ({ items }: { items: ReturnType<typeof upcoming> }) => <section class="panel">
  <h2>Next milestones</h2>
  {items.length ? <ul>{items.slice(0, 8).map((m) => <li><strong>{m.title}</strong>, {m.due_date < today() ? 'was due' : 'due'} {showDate(m.due_date)} <span class="hint">({m.project})</span></li>)}</ul> : <p>Nothing due in the next two weeks.</p>}
</section>;

function studentHome(c: Ctx, user: User) {
  const db = c.get('db');
  const now = memberOf(db, user.id, 'active'), past = memberOf(db, user.id, 'completed');
  const due = upcoming(db, now);
  const running = now.filter((p) => p.status === 'active' || p.status === 'review');
  return page(c, { title: 'Dashboard' }, <>
    <h1>Hello, {first(user)}</h1>
    {!now.length && <p class="note">{past.length ? 'Thank you for your work!' : "You're approved."} We're looking for a project that fits your skills, and we'll email you when we find one.</p>}
    <Tiles items={[
      ['Your hours', showHours(hoursTotal(db, 'user_id = ?', user.id)), 'All time'],
      ['This month', showHours(hoursTotal(db, 'user_id = ? AND work_date >= ?', user.id, monthStart())), 'Hours'],
      ['Milestones due', String(due.length), 'Next 14 days'], ['Projects finished', String(past.length)],
    ]} />
    {now.length > 0 && <><h2>{now.length === 1 ? 'Your project' : 'Your projects'}</h2><div class="two">{now.map((p) => <ProjectCard db={db} p={p} />)}<Upcoming items={due} /></div></>}
    <div class="two">
      <section class="panel"><WeeklyChart title="Your hours each week" weeks={weeklyHours(db, 'user_id = ?', user.id)} /></section>
      {running.map((p) => <section class="panel"><h2>Log hours{running.length > 1 && ` for ${p.title}`}</h2><HoursForm project={p} /></section>)}
    </div>
    <Past projects={past} />
  </>);
}

const ProjectTable = ({ db, projects, admin = false }: { db: Db; projects: Listed[]; admin?: boolean }) => <div class="scroll"><table>
  <thead><tr><th scope="col">Project</th><th scope="col">Nonprofit</th><th scope="col">Health</th><th scope="col">Milestones</th><th scope="col">Finish by</th><th scope="col">Hours</th></tr></thead>
  <tbody>{projects.map((p) => { const m = metrics(db, p); return <tr>
    <td><a href={`/portal/${admin ? 'admin/' : ''}projects/${p.id}`}>{p.title}</a></td><td>{p.legal_name}</td><td><HealthPill health={m.health} /></td>
    <td>{m.done} of {m.total}</td><td>{showDate(p.end_date)}</td><td>{showHours(m.hours)}</td>
  </tr>; })}</tbody>
</table></div>;

function mentorHome(c: Ctx, user: User) {
  const db = c.get('db');
  const profile = mentorProfile(db, user.id)!;
  const now = memberOf(db, user.id, 'active'), past = memberOf(db, user.id, 'completed');
  const due = upcoming(db, now);
  const volunteers = new Set(now.flatMap((p) => team(db, p.id).filter((m) => m.role === 'volunteer').map((m) => m.user_id))).size;
  const running = now.filter((p) => p.status === 'active' || p.status === 'review');
  return page(c, { title: 'Dashboard' }, <>
    <h1>Hello, {first(user)}</h1>
    {!now.length && <p class="note">{past.length ? 'Thank you for your work!' : "You're approved."} We're looking for a team that needs your expertise, and we'll email you when we find one.</p>}
    {!isScreened(db, user.id) && <p class="note">You can join adult teams now. Finish your background check and child-safety training to work with volunteers in high school or under 18 too.</p>}
    <Tiles items={[
      ['Your projects', `${now.length} of ${profile.capacity}`, 'You offered'], ['Volunteers you guide', String(volunteers)],
      ['Your hours this month', showHours(hoursTotal(db, 'user_id = ? AND work_date >= ?', user.id, monthStart())), `You offered ${profile.hours_per_month}`],
      ['Milestones due', String(due.length), 'Next 14 days'],
    ]} />
    {now.length > 0 && <><h2>Your projects</h2><ProjectTable db={db} projects={now} /></>}
    <div class="two">
      <section class="panel"><WeeklyChart title="Your hours each week" weeks={weeklyHours(db, 'user_id = ?', user.id)} /></section>
      {now.length > 0 && <Upcoming items={due} />}
      {running.map((p) => <section class="panel"><h2>Log hours for {p.title}</h2><HoursForm project={p} /></section>)}
    </div>
    <Past projects={past} />
  </>);
}

function nonprofitHome(c: Ctx, user: User) {
  const db = c.get('db');
  const org = orgOf(db, user.id)!;
  const all = db.all<Listed>(`${LIST} WHERE p.stakeholder_id = ? ORDER BY p.end_date`, user.id);
  const by = (...status: string[]) => all.filter((p) => status.includes(p.status));
  const review = by('review');
  const mine = 'project_id IN (SELECT id FROM projects WHERE stakeholder_id = ?)';
  const running = by('active', 'review').map((p) => metrics(db, p));
  return page(c, { title: 'Dashboard' }, <>
    <h1>{org.legal_name}</h1>
    {review.map((p) => <p class="note"><strong>{p.title}</strong> is ready. <a href={`/portal/projects/${p.id}`}>Review the work</a></p>)}
    <Tiles items={[
      ['Projects under way', String(running.length)], ['Projects finished', String(by('completed').length)],
      ['Hours given to you', showHours(hoursTotal(db, mine, user.id)), 'By volunteers and mentors'],
      ['Milestones done', `${running.reduce((n, m) => n + m.done, 0)} of ${running.reduce((n, m) => n + m.total, 0)}`, 'Projects under way'],
    ]} />
    <h2>Your projects</h2>
    <div class="two">{by('review', 'active', 'open', 'requested').map((p) => <ProjectCard db={db} p={p} />)}</div>
    <p><a class="btn btn--accent" href="/portal/projects/new">Request another project</a></p>
    <section class="panel"><WeeklyChart title="Team hours each week" weeks={weeklyHours(db, mine, user.id)} /></section>
    <Past projects={by('completed')} />
  </>);
}

function adminHome(c: Ctx) {
  const db = c.get('db');
  const all = db.all<Listed>(`${LIST} JOIN users u ON u.id = p.stakeholder_id WHERE u.status = 'approved' ORDER BY p.end_date`);
  const by = (...status: string[]) => all.filter((p) => status.includes(p.status));
  const counts = db.all<{ role: string; status: string; n: number }>("SELECT role, status, count(*) n FROM users WHERE role != 'admin' GROUP BY role, status");
  const count = (role: string, ...status: string[]) => counts.filter((r) => (role === '*' || r.role === role) && status.includes(r.status)).reduce((n, r) => n + r.n, 0);
  const waiting = count('*', 'submitted');
  const attention: { text: string; href: string }[] = [
    ...(waiting ? [{ text: `${plural(waiting, 'application')} to review`, href: '/portal/admin/applications' }] : []),
    ...by('requested').map((p) => ({ text: `${p.title}: new project request`, href: `/portal/admin/projects/${p.id}` })),
    ...by('open', 'active').flatMap((p) => {
      const members = team(db, p.id);
      const missing = [...(members.some((m) => m.role === 'mentor') ? [] : ['a mentor']), ...(members.some((m) => m.role === 'volunteer') ? [] : ['volunteers'])];
      const health = p.status === 'active' ? metrics(db, p).health : 'on_track';
      return [
        ...(missing.length ? [{ text: `${p.title}: needs ${missing.join(' and ')}`, href: `/portal/admin/projects/${p.id}` }] : []),
        ...(health === 'behind' ? [{ text: `${p.title}: falling behind`, href: `/portal/projects/${p.id}` }] : []),
        ...(health === 'late' ? [{ text: `${p.title}: past its finish date`, href: `/portal/projects/${p.id}` }] : []),
        ...(health === 'no_plan' ? [{ text: `${p.title}: has no milestones`, href: `/portal/projects/${p.id}` }] : []),
      ];
    }),
    ...by('review').map((p) => ({ text: `${p.title}: waiting for the nonprofit to review`, href: `/portal/projects/${p.id}` })),
  ];
  const free = db.one<{ n: number }>("SELECT count(*) n FROM users u WHERE role = 'student' AND status = 'approved' AND NOT EXISTS (SELECT 1 FROM project_members m WHERE m.user_id = u.id AND m.status = 'active')")!.n;
  const current = by('active', 'review', 'open');
  return page(c, { title: 'Admin' }, <>
    <h1>Admin</h1>
    <Tiles items={[
      ['To review', String(waiting), 'Applications'], ['Projects under way', String(by('active', 'review').length), `${by('completed').length} finished`],
      ['Volunteers free', String(free), 'Approved, not on a project'], ['Hours this month', showHours(hoursTotal(db, 'work_date >= ?', monthStart()))],
    ]} />
    <section class="panel"><h2>Needs your attention</h2>
      {attention.length ? <ul>{attention.map((a) => <li><a href={a.href}>{a.text}</a></li>)}</ul> : <p>All caught up.</p>}
    </section>
    {current.length > 0 && <><h2>Current projects</h2><ProjectTable db={db} projects={current} admin /></>}
    <div class="two">
      <section class="panel"><WeeklyChart title="Hours each week, all projects" weeks={weeklyHours(db)} /></section>
      <section class="panel"><h2>People</h2><div class="scroll"><table>
        <thead><tr><th scope="col">Group</th><th scope="col">Applying</th><th scope="col">To review</th><th scope="col">Approved</th></tr></thead>
        <tbody>{[['nonprofit', 'Nonprofits'], ['student', 'Volunteers'], ['mentor', 'Mentors']].map(([role, text]) => <tr><th scope="row">{text}</th><td>{count(role, 'draft', 'needs_info')}</td><td>{count(role, 'submitted')}</td><td>{count(role, 'approved')}</td></tr>)}</tbody>
      </table></div></section>
    </div>
  </>);
}

export const home = new Hono<App>({ strict: false });
home.get('/admin', only('admin'), adminHome);
home.get('/', only(), (c) => {
  const user = c.get('user')!;
  if (user.role === 'admin') return c.redirect('/portal/admin');
  if (user.status !== 'approved') return c.redirect('/portal/apply');
  return { student: studentHome, mentor: mentorHome, nonprofit: nonprofitHome }[user.role](c, user);
});
