// The project page shared by its team, its nonprofit stakeholder and admins.
import { Hono } from 'hono';
import { announce, everyone } from './admin.tsx';
import { metrics, milestones, plural, showHours, weeklyHours, type Milestone } from './analytics.ts';
import { only } from './auth.tsx';
import { HealthPill, Progress, Tiles, WeeklyChart } from './charts.tsx';
import type { Db, User } from './db.ts';
import { moveProject, projectStatus, shortName, teamOf } from './matching.ts';
import { orgOf } from './nonprofit.tsx';
import { label, projectTypes } from './options.ts';
import { ProjectFields, readProject, saveProject, type Project } from './projects.tsx';
import { Field, page, Submit, type App, type Ctx, type Values } from './ui.tsx';
import { addDays, isDate, reader, showDate, today } from './util.ts';

export const projectPages = new Hono<App>({ strict: false });
projectPages.use(only(), async (c, next) => (c.get('user')!.status === 'approved' ? next() : c.redirect('/portal/apply', 303)));

type Access = 'admin' | 'stakeholder' | 'mentor' | 'volunteer';
function open(c: Ctx): { p: Project; access: Access } | undefined {
  const db = c.get('db'), user = c.get('user')!;
  const p = db.one<Project>('SELECT * FROM projects WHERE id = ?', Number(c.req.param('id')) || 0);
  if (!p) return undefined;
  if (user.role === 'admin') return { p, access: 'admin' };
  if (user.role === 'nonprofit') return p.stakeholder_id === user.id ? { p, access: 'stakeholder' } : undefined;
  const seat = teamOf(db, p).find((m) => m.user_id === user.id);
  return seat && { p, access: seat.role };
}
const canPlan = (a: Access, p: Project) => (a === 'admin' || a === 'mentor') && ['open', 'active'].includes(p.status);
const canWork = (a: Access, p: Project) => (a === 'volunteer' || a === 'mentor') && ['active', 'review'].includes(p.status);
const milestoneStatus = [['todo', 'To do'], ['doing', 'In progress'], ['done', 'Done']] as const;

export const HoursForm = ({ project, values }: { project: Project; values?: Values }) => (
  <form class="stack" method="post" action={`/portal/projects/${project.id}/hours`}>
    <div class="row">
      <Field id={`date-${project.id}`} name="work_date" label="Date" type="date" required values={values ?? { work_date: today() }} />
      <Field id={`hours-${project.id}`} name="hours" label="Hours" type="number" required min={0.25} max={16} step="0.25" values={values} />
    </div>
    <Field id={`did-${project.id}`} name="note" label="What did you work on?" max={300} values={values} />
    <Submit>Log hours</Submit>
  </form>
);

function show(c: Ctx, { p, access }: { p: Project; access: Access }, error?: string, form?: string, values?: Values) {
  const db = c.get('db'), user = c.get('user')!;
  const m = metrics(db, p);
  const org = db.one<{ legal_name: string }>('SELECT legal_name FROM organizations WHERE id = ?', p.org_id)!;
  const stakeholder = db.one<User>('SELECT * FROM users WHERE id = ?', p.stakeholder_id)!;
  const members = teamOf(db, p);
  const name = (full: string) => (access === 'admin' ? full : shortName(full));
  const byPerson = db.all<{ name: string; h: number }>('SELECT u.name, sum(h.hours) h FROM hours h JOIN users u ON u.id = h.user_id WHERE h.project_id = ? GROUP BY u.id ORDER BY h DESC', p.id);
  const mine = db.all<{ id: number; work_date: string; hours: number; note: string }>('SELECT * FROM hours WHERE project_id = ? AND user_id = ? ORDER BY work_date DESC, id DESC LIMIT 20', p.id, user.id);
  const canTick = (canPlan(access, p) || canWork(access, p)) && p.status === 'active';
  const running = p.status === 'active' || p.status === 'review';

  return page(c, { title: p.title, error, status: error ? 422 : 200 }, <>
    <h1>{p.title}</h1>
    <p><span class="pill">{projectStatus[p.status]}</span> {p.status === 'active' && <HealthPill health={m.health} />} for {org.legal_name}</p>
    {p.status_note && ['active', 'declined'].includes(p.status) && <p class="note">{p.status_note}</p>}

    {access === 'stakeholder' && p.status === 'review' && <section class="panel panel--action">
      <h2>The work is ready for you</h2>
      <p>If it does what you need, accept it. If something is missing, tell the team what to change.</p>
      <form method="post" action={`/portal/projects/${p.id}/accept`}><Submit>Accept the work</Submit></form>
      <form class="stack" method="post" action={`/portal/projects/${p.id}/return`}>
        <Field name="note" label="What still needs work?" type="textarea" rows={3} max={500} required values={form === 'return' ? values : {}} />
        <Submit quiet>Send back to the team</Submit>
      </form>
    </section>}

    <Tiles items={[
      ['Milestones done', `${m.progress}%`, m.overdue ? `${m.overdue} overdue` : undefined],
      running ? ['Time left', m.daysLeft < 0 ? 'None' : plural(m.daysLeft, 'day'), `Finish by ${showDate(p.end_date)}`] : ['Planned dates', showDate(p.start_date), `to ${showDate(p.end_date)}`],
      ['Hours given', showHours(m.hours)], ['Team', String(members.length)],
    ]} />
    <Progress {...m} showToday={running} />

    <section class="panel" id="milestones">
      <h2>Milestones</h2>
      {m.list.length ? <div class="scroll"><table>
        <thead><tr><th scope="col">Milestone</th><th scope="col">Due</th><th scope="col">Status</th></tr></thead>
        <tbody>{m.list.map((x) => <tr>
          <td>{x.title}</td><td>{showDate(x.due_date)}{x.status !== 'done' && x.due_date < today() && <strong> (overdue)</strong>}</td>
          <td>{canTick ? <form class="inline" method="post" action={`/portal/projects/${p.id}/milestones/${x.id}`}>
            <select name="status" aria-label={`Status of ${x.title}`}>{milestoneStatus.map(([v, t]) => <option value={v} selected={v === x.status}>{t}</option>)}</select>
            <button class="linkish" type="submit" aria-label={`Save status of ${x.title}`}>Save</button>
          </form> : label(milestoneStatus, x.status)}</td>
        </tr>)}</tbody>
      </table></div> : <p>{canPlan(access, p) ? 'Break the project into four to eight steps, so everyone can see how it is going.' : 'The mentor adds these when the project starts.'}</p>}
      {canPlan(access, p) && <form class="stack" method="post" action={`/portal/projects/${p.id}/milestones`}>
        <div class="row">
          <Field name="title" id="milestone-title" label="New milestone" required max={150} values={form === 'milestone' ? values : {}} />
          <Field name="due_date" label="Due date" type="date" required values={form === 'milestone' ? values : {}} />
        </div>
        <Submit quiet>Add milestone</Submit>
      </form>}
      {canPlan(access, p) && p.status === 'active' && m.total > 0 && m.done === m.total && <form method="post" action={`/portal/projects/${p.id}/review`}>
        <p>Every milestone is done.</p><Submit>Ask the nonprofit to review</Submit>
      </form>}
    </section>

    <div class="two">
      <section class="panel"><WeeklyChart title="Team hours each week" weeks={weeklyHours(db, 'project_id = ?', p.id)} /></section>
      <section class="panel"><h2>Team</h2>
        <ul>{members.map((x) => <li>{name(x.name)}, {x.role === 'mentor' ? 'mentor' : 'volunteer'}</li>)}<li>{name(stakeholder.name)}, stakeholder at {org.legal_name}</li></ul>
        {access !== 'stakeholder' && byPerson.length > 0 && <><h3>Hours by person</h3><ul>{byPerson.map((r) => <li>{name(r.name)}: {showHours(r.h)}</li>)}</ul></>}
        {p.workspace_url && <p><a href={p.workspace_url} rel="noreferrer">Open the shared workspace</a></p>}
      </section>
    </div>

    {canWork(access, p) && <section class="panel" id="hours">
      <h2>Your hours</h2>
      <HoursForm project={p} values={form === 'hours' ? values : undefined} />
      {mine.length > 0 && <div class="scroll"><table>
        <thead><tr><th scope="col">Date</th><th scope="col">Hours</th><th scope="col">Work</th><th scope="col">Change</th></tr></thead>
        <tbody>{mine.map((h) => <tr><td>{showDate(h.work_date)}</td><td>{showHours(h.hours)}</td><td>{h.note}</td>
          <td><form method="post" action={`/portal/projects/${p.id}/hours/${h.id}/delete`}><button class="linkish" type="submit" aria-label={`Delete ${showHours(h.hours)} hours on ${showDate(h.work_date)}`}>Delete</button></form></td></tr>)}</tbody>
      </table></div>}
    </section>}

    <section class="panel"><h2>About this project</h2>
      <h3>Objective</h3><p>{p.objective}</p><h3>What success looks like</h3><p>{p.success}</p>
      {p.sensitive_data && <><h3>Private data</h3><p>{p.sensitive_data}</p></>}
      <p>Type: {label(projectTypes, p.type)}</p>
      {access === 'admin' && <p><a href={`/portal/admin/projects/${p.id}`}>Manage the team and scope</a></p>}
    </section>
  </>);
}

// ---- Asking for another project

const newPage = (c: Ctx, error?: string, values: Values = {}) => page(c, { title: 'Request a project', error, status: error ? 422 : 200 }, <>
  <h1>Request a project</h1><p class="lead">A rough idea is fine. We'll agree the details with you.</p>
  <form class="stack" method="post" action="/portal/projects/new"><ProjectFields values={values} /><Submit>Send request</Submit></form>
</>);
projectPages.get('/new', only('nonprofit'), (c) => newPage(c));
projectPages.post('/new', only('nonprofit'), async (c) => {
  const db = c.get('db'), user = c.get('user')!;
  const body = await c.req.parseBody();
  const { row, error } = readProject(body);
  if (error) return newPage(c, error, body);
  if (db.one<{ n: number }>("SELECT count(*) n FROM projects WHERE stakeholder_id = ? AND status = 'requested'", user.id)!.n >= 5) return newPage(c, 'You already have five requests waiting. Please give us time to look at those first.', body);
  saveProject(db, row, orgOf(db, user.id)!.id, user.id);
  return c.redirect('/portal/?done=requested', 303);
});

projectPages.get('/:id', (c) => { const found = open(c); return found ? show(c, found) : c.notFound(); });

projectPages.post('/:id/milestones', async (c) => {
  const found = open(c);
  if (!found || !canPlan(found.access, found.p)) return c.notFound();
  const db = c.get('db');
  const body = await c.req.parseBody();
  const get = reader(body);
  const title = get('title', 150), due = get('due_date');
  const error = !title || !isDate(due) ? 'Add a name and a due date.'
    : due < found.p.start_date || due > found.p.end_date ? `Pick a due date between ${showDate(found.p.start_date)} and ${showDate(found.p.end_date)}.`
    : milestones(db, found.p.id).length >= 50 ? 'This project already has 50 milestones.' : '';
  if (error) return show(c, found, error, 'milestone', body);
  db.insert('milestones', { project_id: found.p.id, title, due_date: due });
  return c.redirect(`/portal/projects/${found.p.id}?done=saved#milestones`, 303);
});

projectPages.post('/:id/milestones/:milestone', async (c) => {
  const found = open(c);
  const status = reader(await c.req.parseBody())('status') as Milestone['status'];
  if (!found || found.access === 'stakeholder' || found.p.status !== 'active' || !['todo', 'doing', 'done'].includes(status)) return c.notFound();
  c.get('db').run('UPDATE milestones SET status = ?, done_at = ? WHERE id = ? AND project_id = ?', status, status === 'done' ? Date.now() : null, Number(c.req.param('milestone')) || 0, found.p.id);
  return c.redirect(`/portal/projects/${found.p.id}?done=saved#milestones`, 303);
});

projectPages.post('/:id/hours', async (c) => {
  const found = open(c);
  if (!found || !canWork(found.access, found.p)) return c.notFound();
  const db = c.get('db'), user = c.get('user')!;
  const body = await c.req.parseBody();
  const get = reader(body);
  const hours = Number(get('hours')), date = get('work_date');
  const already = isDate(date) ? db.one<{ h: number }>('SELECT coalesce(sum(hours),0) h FROM hours WHERE user_id = ? AND work_date = ?', user.id, date)!.h : 0;
  const error = !(hours >= 0.25) || !Number.isInteger(hours * 4) ? 'Enter your hours in quarters, such as 1.5.'
    : !isDate(date) || date > today() || date < addDays(today(), -60) ? 'Pick a date in the last 60 days.'
    : already + hours > 16 ? 'That adds up to more than 16 hours in one day. Please check it.' : '';
  if (error) return show(c, found, error, 'hours', body);
  db.insert('hours', { project_id: found.p.id, user_id: user.id, work_date: date, hours, note: get('note', 300) });
  return c.redirect(`/portal/projects/${found.p.id}?done=logged#hours`, 303);
});

projectPages.post('/:id/hours/:entry/delete', (c) => {
  const found = open(c);
  if (!found || !canWork(found.access, found.p)) return c.notFound();
  c.get('db').run('DELETE FROM hours WHERE id = ? AND project_id = ? AND user_id = ?', Number(c.req.param('entry')) || 0, found.p.id, c.get('user')!.id);
  return c.redirect(`/portal/projects/${found.p.id}?done=saved#hours`, 303);
});

/** review: the mentor hands over. accept and return: the nonprofit answers. */
projectPages.post('/:id/:step{review|accept|return}', async (c) => {
  const found = open(c);
  const step = c.req.param('step');
  const mayAct = found && (step === 'review' ? canPlan(found.access, found.p) : ['stakeholder', 'admin'].includes(found.access));
  if (!found || !mayAct) return c.notFound();
  const { p } = found;
  const db = c.get('db');
  const body = await c.req.parseBody();
  const note = reader(body)('note', 500);
  if (step === 'return' && !note) return show(c, found, 'Tell the team what still needs work.', 'return', body);
  const to = ({ review: 'review', accept: 'completed', return: 'active' } as const)[step as 'review'];
  if (step === 'return' && p.status !== 'review') return show(c, found, "This project isn't waiting for a review.");
  const recipients = everyone(db, p);
  const error = moveProject(db, p, to, c.get('user')!.email, note);
  if (error) return show(c, found, error);
  await announce(c, p, to, recipients, note);
  return c.redirect(`/portal/projects/${p.id}?done=saved`, 303);
});
