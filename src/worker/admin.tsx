import { Hono } from 'hono';
import { only } from './auth.tsx';
import { getChecks, setCheck, type CheckKind } from './checks.ts';
import type { Db, User } from './db.ts';
import { deleteDocuments, documentsOf, readDocument } from './documents.ts';
import { sendMail, type Message } from './mail.ts';
import { activeProjects, addMember, approvalBlockers, joinProblem, moveProject, projectStatus, removeFromProtectedTeams, team } from './matching.ts';
import { isScreened, mentorProfile } from './mentor.tsx';
import { orgOf } from './nonprofit.tsx';
import { grades, label, orgSizes, orgTypes, projectTypes } from './options.ts';
import { ProjectFields, readProject, saveProject, type Project } from './projects.tsx';
import { latestSignature } from './signatures.tsx';
import { inSchool, isMinor, needsScreenedMentor, studentProfile } from './student-rules.ts';
import { Check, Field, page, Submit, type App, type Ctx, type Values } from './ui.tsx';
import { ageOn, isHttpUrl, reader, showDate, today } from './util.ts';

export const admin = new Hono<App>({ strict: false });
admin.use(only('admin'));

const roleName = { student: 'Volunteer', mentor: 'Mentor', nonprofit: 'Nonprofit', admin: 'Admin' };
export const statusName = { draft: 'Not sent yet', submitted: 'To review', needs_info: 'Waiting for them', approved: 'Approved', declined: 'Declined' };
const checkText: Record<CheckKind, { title: string; help: string }> = {
  kyb: { title: 'Organization is genuine', help: 'Compare the IRS record with what they told us, and check that their state lets them operate.' },
  stakeholder: { title: 'Stakeholder works there', help: 'Check their email matches the website, or call the published phone number.' },
  call: { title: 'Call completed', help: 'Hold the call and agree the next steps.' },
  school: { title: 'School form', help: 'Check that the signer has a real school email address, or read the uploaded document. Confirming deletes the uploaded document.' },
  parent: { title: 'Parent consent', help: 'Check that the signer looks like a parent or guardian, not the volunteer.' },
  identity: { title: 'Identity', help: 'Compare their LinkedIn profile with their email and what they told us. If they have no profile, confirm it on the call.' },
  background: { title: 'Background check', help: 'Record only the result. Keep the report itself out of the portal.' },
  training: { title: 'Child-safety training', help: 'Ask for their certificate from the mandated reporter training.' },
};
const checksFor: Record<string, CheckKind[]> = { nonprofit: ['kyb', 'stakeholder', 'call'], student: ['school', 'parent'], mentor: ['identity', 'call', 'background', 'training'] };

const kindsFor = (db: Db, user: User): CheckKind[] => {
  const p = user.role === 'student' ? studentProfile(db, user.id) : undefined;
  if (!p) return checksFor[user.role];
  return inSchool(p) ? (isMinor(p) ? ['school', 'parent'] : ['school']) : ['identity', 'call', 'background', 'training'];
};

const notify = (c: Ctx, to: string, m: Omit<Message, 'to'>) => sendMail(c.env, c.get('db'), 'system', { to, ...m });
const portalLink = (c: Ctx, path = '/portal/') => new URL(path, c.req.url).href;
const person = (db: Db, id: unknown) => db.one<User>("SELECT * FROM users WHERE id = ? AND role != 'admin'", Number(id) || 0);
const Facts = ({ rows }: { rows: [string, unknown][] }) => (
  <dl class="facts-list">{rows.map(([k, v]) => <div><dt>{k}</dt><dd>{String(v || 'Not given')}</dd></div>)}</dl>
);

// ---- Applications

admin.get('/applications', (c) => {
  const db = c.get('db');
  const show = c.req.query('show') ?? 'submitted';
  const rows = show === 'all'
    ? db.all<User>("SELECT * FROM users WHERE role != 'admin' ORDER BY created_at DESC LIMIT 500")
    : db.all<User>("SELECT * FROM users WHERE role != 'admin' AND status = ? ORDER BY submitted_at LIMIT 500", show);
  return page(c, { title: 'Applications' }, <>
    <h1>Applications</h1>
    <p class="row">{[...Object.entries(statusName), ['all', 'Everyone']].map(([key, text]) => <a href={`/portal/admin/applications?show=${key}`} aria-current={key === show ? 'true' : undefined}>{text}</a>)}</p>
    {rows.length ? <div class="scroll"><table>
      <thead><tr><th scope="col">Name</th><th scope="col">Joining as</th><th scope="col">Status</th><th scope="col">Sent</th></tr></thead>
      <tbody>{rows.map((u) => <tr>
        <td><a href={`/portal/admin/people/${u.id}`}>{u.name || u.email}</a></td><td>{roleName[u.role]}</td><td>{statusName[u.status]}</td>
        <td>{u.submitted_at ? showDate(today(u.submitted_at)) : 'Not yet'}</td>
      </tr>)}</tbody>
    </table></div> : <p class="note">Nothing here right now.</p>}
  </>);
});

function personPage(c: Ctx, user: User, error?: string) {
  const db = c.get('db');
  const checks = getChecks(db, user.id);
  const blockers = approvalBlockers(db, user);
  const org = user.role === 'nonprofit' ? orgOf(db, user.id) : undefined;
  const student = user.role === 'student' ? studentProfile(db, user.id) : undefined;
  const mentor = user.role === 'mentor' ? mentorProfile(db, user.id) : undefined;
  const docs = documentsOf(db, user.id);
  const kinds = kindsFor(db, user);
  const projects = db.all<Project>(user.role === 'nonprofit' ? 'SELECT * FROM projects WHERE stakeholder_id = ?'
    : "SELECT p.* FROM projects p JOIN project_members m ON m.project_id = p.id WHERE m.user_id = ? AND m.status != 'removed'", user.id);

  return page(c, { title: user.name || user.email, error, status: error ? 422 : 200 }, <>
    <h1>{user.name || user.email}</h1>
    <p><span class="pill">{roleName[user.role]}</span> <span class="pill">{statusName[user.status]}</span></p>
    <Facts rows={[
      ['Email', user.email],
      ...(org ? [['Organization', org.legal_name], ['Type', label(orgTypes, org.org_type)], ['EIN', org.ein], ['Location', `${org.city}, ${org.state}`], ['Size', label(orgSizes, org.size)], ['Role there', org.title], ['Phone', org.phone], ['Mission', org.mission]] as [string, unknown][] : []),
      ...(student ? [['Age', ageOn(student.birth_date)], ['Background', label(grades, student.grade)], ...(inSchool(student) ? [['School', student.school]] : [['Can join', isScreened(db, user.id) ? 'All teams' : 'Adult teams only']]), ['Hours a week', student.hours_per_week], ['Skills', student.skills], ['Causes', student.causes]] as [string, unknown][] : []),
      ...(mentor ? [['Company', mentor.company], ['Job title', mentor.job_title], ['Expertise', mentor.expertise], ['Hours a month', mentor.hours_per_month], ['Projects at once', mentor.capacity], ['Company program', mentor.company_program ? 'Interested' : 'No'], ['Can join', isScreened(db, user.id) ? 'All teams' : 'Adult teams only']] as [string, unknown][] : []),
    ]} />
    {org?.website && <p><a href={org.website} rel="noreferrer">Their website</a></p>}
    {(mentor?.linkedin || student?.linkedin) && <p><a href={mentor?.linkedin || student?.linkedin} rel="noreferrer">LinkedIn profile</a></p>}
    {org?.exception_reason && <p class="note"><strong>Exception needed.</strong> {org.exception_reason}</p>}
    {projects.length > 0 && <><h2>Projects</h2><ul>{projects.map((p) => <li><a href={`/portal/admin/projects/${p.id}`}>{p.title}</a>, {projectStatus[p.status]}</li>)}</ul></>}

    <h2>Checks</h2>
    {kinds.map((kind) => {
      const row = checks[kind];
      const sig = kind === 'school' || kind === 'parent' ? latestSignature(db, user.id, kind) : undefined;
      return <section class="panel" aria-label={checkText[kind].title}>
        <h3>{checkText[kind].title} <span class="pill">{row ? { requested: 'Waiting for signature', signed: 'Ready to check', passed: 'Confirmed', failed: 'Not accepted' }[row.status] : 'Not done'}</span></h3>
        <p>{checkText[kind].help}</p>
        {kind === 'kyb' && org && <p class="note">{org.registry_detail || 'Not looked up.'} {org.registry_status === 'name_differs' && <strong>The name is different.</strong>}{' '}
          <a href="https://apps.irs.gov/app/eos/" rel="noreferrer">IRS search</a>, <a href="https://oag.ca.gov/charities/reports" rel="noreferrer">California charity list</a></p>}
        {sig && <p class="note">Sent to {sig.contact_name}, {sig.contact_email}.{' '}
          {sig.signed_at && <>Signed by {sig.signed_name}{sig.signed_title && `, ${sig.signed_title}`} on {showDate(today(sig.signed_at))}.</>}</p>}
        {sig?.statement && <details><summary>What they signed</summary><ul>{sig.statement.split('\n').map((l) => <li>{l}</li>)}</ul></details>}
        {docs.filter((d) => d.kind === kind).map((d) => <p><a href={`/portal/admin/documents/${d.id}`}>Download {d.filename}</a></p>)}
        {row?.note && <p>Note: {row.note}</p>}
        <form class="row" method="post" action={`/portal/admin/people/${user.id}/check/${kind}`}>
          <Field id={`note-${kind}`} name="note" label="Note" max={500} />
          <button class="btn btn--primary" name="result" value="passed" type="submit">Confirm</button>
          <button class="btn btn--outline" name="result" value="failed" type="submit">Don't accept</button>
        </form>
      </section>;
    })}

    <section class="panel" id="decision">
      <h2>Decision</h2>
      {user.status === 'draft' ? <p>They haven't sent their application yet.</p>
        : user.status === 'approved' ? <p>Approved{user.decided_at && ` on ${showDate(today(user.decided_at))}`}.</p>
        : blockers.length ? <><p>Before you can approve:</p><ul>{blockers.map((b) => <li>{b}</li>)}</ul></> : <p>Every check is done.</p>}
      {user.status !== 'draft' && <form class="stack" method="post" action={`/portal/admin/people/${user.id}/decide`}>
        <Field id="decision-note" name="note" label="Message to them" type="textarea" rows={3} max={1000} hint="Included in the email they get. Required if you ask for more information." />
        <div class="row">
          {user.status !== 'approved' && !blockers.length && <button class="btn btn--accent" name="decision" value="approved" type="submit">Approve</button>}
          {user.status !== 'approved' && <button class="btn btn--outline" name="decision" value="needs_info" type="submit">Ask for more information</button>}
          {user.status !== 'declined' && <button class="btn btn--outline" name="decision" value="declined" type="submit">{user.status === 'approved' ? 'End their participation' : 'Decline'}</button>}
        </div>
      </form>}
    </section>

    <details class="panel"><summary>Delete this person's information</summary>
      <form class="stack" method="post" action={`/portal/admin/people/${user.id}/delete`}>
        <p>Use this when someone asks us to delete their data. It removes their account, answers, documents and signatures. If they worked on a project, their hours stay under "Former member". This can't be undone.</p>
        <Check name="confirm" label="Yes, delete it permanently." />
        <Submit quiet>Delete</Submit>
      </form>
    </details>
  </>);
}

admin.get('/people/:id', (c) => { const u = person(c.get('db'), c.req.param('id')); return u ? personPage(c, u) : c.notFound(); });

admin.post('/people/:id/check/:kind', async (c) => {
  const db = c.get('db'), me = c.get('user')!;
  const user = person(db, c.req.param('id'));
  const kind = c.req.param('kind') as CheckKind;
  if (!user || !kindsFor(db, user).includes(kind)) return c.notFound();
  const get = reader(await c.req.parseBody());
  const result = get('result'), note = get('note', 500);
  if (result !== 'passed' && result !== 'failed') return personPage(c, user, 'Choose a result.');
  const current = getChecks(db, user.id)[kind];
  if ((kind === 'school' || kind === 'parent') && result === 'passed' && current?.status !== 'signed' && current?.status !== 'passed') return personPage(c, user, 'Wait until this is signed or a document is uploaded.');
  if (kind === 'kyb' && result === 'passed') {
    const org = orgOf(db, user.id);
    if (!org) return personPage(c, user, 'They have not added an organization yet.');
    if (org.org_type !== '501c3' && !note) return personPage(c, user, "This isn't a 501(c)(3). Add a note on why you're making an exception.");
  }
  let removed = 0;
  db.tx(() => {
    setCheck(db, user.id, kind, result, note);
    if (kind === 'school' && result === 'passed') deleteDocuments(db, user.id, 'school'); // keep only the fact that it was checked
    if ((kind === 'background' || kind === 'training') && result === 'failed') removed = removeFromProtectedTeams(db, user.id);
    // Losing a school form or parent consent ends a student's place on their team.
    if ((kind === 'school' || kind === 'parent') && result === 'failed') db.run("UPDATE project_members SET status = 'removed' WHERE user_id = ? AND status = 'active'", user.id);
    db.audit(me.email, `${kind} ${result}`, `user ${user.id}`);
  });
  return c.redirect(`/portal/admin/people/${user.id}?done=${removed ? 'unteamed' : 'saved'}`, 303);
});

admin.post('/people/:id/decide', async (c) => {
  const db = c.get('db'), me = c.get('user')!;
  const user = person(db, c.req.param('id'));
  if (!user) return c.notFound();
  const get = reader(await c.req.parseBody());
  const to = get('decision'), note = get('note', 1000);
  const error = user.status === 'draft' ? "They haven't sent their application yet."
    : to === 'approved' ? (user.status === 'approved' ? 'Already approved.' : approvalBlockers(db, user)[0] ?? '')
    : to === 'needs_info' ? (user.status === 'approved' ? 'They are already approved.' : note ? '' : 'Tell them what you need.')
    : to === 'declined' ? (db.one("SELECT 1 FROM projects WHERE stakeholder_id = ? AND status IN ('open','active','review')", user.id) ? 'Finish or decline their open projects first.' : '')
    : 'Choose a decision.';
  if (error) return personPage(c, user, error);
  db.tx(() => {
    db.run('UPDATE users SET status = ?, status_note = ?, decided_at = ? WHERE id = ?', to, note, Date.now(), user.id);
    if (to === 'declined') db.run("UPDATE project_members SET status = 'removed' WHERE user_id = ? AND status = 'active'", user.id);
    db.audit(me.email, to, `user ${user.id}`);
  });
  const next = { student: "We'll email you when we've matched you with a project team.", mentor: "We'll email you when we've matched you with a project team.", nonprofit: "Next, we'll build a team for your project.", admin: '' }[user.role];
  const mail = {
    approved: { subject: 'Welcome to DataKindCollective', lines: ['Your application is approved. Welcome!', next] },
    needs_info: { subject: 'We need a little more from you', lines: ['Thank you for applying. Before we can go further, we need a little more:'] },
    declined: { subject: 'About your application', lines: [user.status === 'approved' ? 'Your participation in DataKindCollective has ended.' : "Thank you for applying. We can't take your application forward right now."] },
  }[to as 'approved'];
  const sent = await notify(c, user.email, { subject: mail.subject, lines: [`Hello ${user.name},`, ...mail.lines, ...(note ? [note] : [])], button: to === 'declined' ? undefined : { label: 'Open your account', url: portalLink(c) } });
  return c.redirect(`/portal/admin/people/${user.id}?done=${sent ? 'saved' : 'nomail'}`, 303);
});

admin.post('/people/:id/delete', async (c) => {
  const db = c.get('db'), me = c.get('user')!;
  const user = person(db, c.req.param('id'));
  if (!user) return c.notFound();
  if (reader(await c.req.parseBody())('confirm') !== 'yes') return personPage(c, user, 'Tick the box to confirm.');
  if (db.one("SELECT 1 FROM projects WHERE stakeholder_id = ? AND status IN ('open','active','review')", user.id)) return personPage(c, user, 'Finish or decline their open projects first.');
  db.tx(() => {
    db.run("UPDATE project_members SET status = 'removed' WHERE user_id = ? AND status = 'active'", user.id);
    const history = db.one('SELECT 1 FROM project_members WHERE user_id = ?1 UNION SELECT 1 FROM hours WHERE user_id = ?1 UNION SELECT 1 FROM projects WHERE stakeholder_id = ?1', user.id);
    db.run('DELETE FROM login_tokens WHERE email = ?', user.email);
    db.run('UPDATE audit_log SET actor = ? WHERE actor = ?', `user ${user.id}`, user.email);
    if (!history) db.run('DELETE FROM users WHERE id = ?', user.id);
    else {
      for (const t of ['sessions', 'checks', 'signatures', 'documents', 'student_profiles', 'mentor_profiles', 'nonprofit_profiles']) db.run(`DELETE FROM ${t} WHERE user_id = ?`, user.id);
      db.run("UPDATE hours SET note = '' WHERE user_id = ?", user.id);
      db.run("UPDATE users SET name = 'Former member', email = ?, status = 'declined', status_note = '' WHERE id = ?", `deleted-${user.id}@invalid`, user.id);
    }
    db.audit(me.email, 'deleted personal information', `user ${user.id}`);
  });
  return c.redirect('/portal/admin/applications?done=deleted', 303);
});

admin.get('/documents/:id', (c) => {
  const db = c.get('db');
  const found = readDocument(db, Number(c.req.param('id')) || 0);
  if (!found) return c.notFound();
  db.audit(c.get('user')!.email, 'downloaded document', `user ${found.doc.user_id}`);
  return c.body(new Blob(found.parts).stream() as ReadableStream, 200, { 'Content-Type': found.doc.mime, 'Content-Disposition': `attachment; filename="${found.doc.filename}"` });
});

// ---- Activity: who did what, newest first

admin.get('/activity', (c) => {
  const db = c.get('db');
  const rows = db.all<{ at: number; actor: string; action: string; target: string }>('SELECT at, actor, action, target FROM audit_log ORDER BY at DESC, rowid DESC LIMIT 200');
  const link = (target: string) => {
    const [kind, id] = target.split(' ');
    const name = kind === 'user' ? person(db, id)?.name : kind === 'project' ? project(db, id)?.title : undefined;
    return name ? <a href={`/portal/admin/${kind === 'user' ? 'people' : 'projects'}/${id}`}>{name}</a> : target;
  };
  return page(c, { title: 'Activity' }, <>
    <h1>Activity</h1>
    <p>The latest 200 recorded actions.</p>
    {rows.length ? <div class="scroll"><table>
      <thead><tr><th scope="col">Date</th><th scope="col">Who</th><th scope="col">Action</th><th scope="col">About</th></tr></thead>
      <tbody>{rows.map((r) => <tr><td>{showDate(today(r.at))}</td><td>{r.actor}</td><td>{r.action}</td><td>{link(r.target)}</td></tr>)}</tbody>
    </table></div> : <p class="note">Nothing recorded yet.</p>}
  </>);
});

// ---- Projects and matching

const project = (db: Db, id: unknown) => db.one<Project & { legal_name: string }>('SELECT p.*, o.legal_name FROM projects p JOIN organizations o ON o.id = p.org_id WHERE p.id = ?', Number(id) || 0);

admin.get('/projects', (c) => {
  const db = c.get('db');
  const rows = db.all<Project & { legal_name: string; volunteers: number; mentors: number }>(`
    SELECT p.*, o.legal_name,
      (SELECT count(*) FROM project_members m WHERE m.project_id = p.id AND m.role = 'volunteer' AND m.status != 'removed') volunteers,
      (SELECT count(*) FROM project_members m WHERE m.project_id = p.id AND m.role = 'mentor' AND m.status != 'removed') mentors
    FROM projects p JOIN organizations o ON o.id = p.org_id JOIN users u ON u.id = p.stakeholder_id WHERE u.status != 'draft'
    ORDER BY CASE p.status WHEN 'requested' THEN 0 WHEN 'open' THEN 1 WHEN 'review' THEN 2 WHEN 'active' THEN 3 ELSE 4 END, p.id`);
  return page(c, { title: 'Projects' }, <>
    <h1>Projects</h1>
    {rows.length ? <div class="scroll"><table>
      <thead><tr><th scope="col">Project</th><th scope="col">Nonprofit</th><th scope="col">Status</th><th scope="col">Volunteers</th><th scope="col">Mentors</th></tr></thead>
      <tbody>{rows.map((p) => <tr><td><a href={`/portal/admin/projects/${p.id}`}>{p.title}</a></td><td>{p.legal_name}</td><td>{projectStatus[p.status]}</td><td>{p.volunteers}</td><td>{p.mentors}</td></tr>)}</tbody>
    </table></div> : <p class="note">No projects yet. They arrive with nonprofit applications.</p>}
  </>);
});

function projectPage(c: Ctx, p: Project & { legal_name: string }, error?: string, values?: Values) {
  const db = c.get('db');
  const members = team(db, p.id);
  const matching = p.status === 'open' || p.status === 'active';
  const available = matching ? db.all<User>("SELECT * FROM users WHERE status = 'approved' AND role IN ('student','mentor') ORDER BY name").filter((u) => !members.some((m) => m.user_id === u.id)) : [];
  const describe = (u: User) => {
    const busy = activeProjects(db, u.id);
    if (u.role === 'mentor') {
      const m = mentorProfile(db, u.id)!;
      return `${u.name}: ${m.expertise.slice(0, 60)} (${busy} of ${m.capacity} projects${isScreened(db, u.id) ? '' : ', adult teams only'})`;
    }
    const s = studentProfile(db, u.id)!;
    return `${u.name}: ${s.skills.slice(0, 60) || 'no skills listed'} (${s.hours_per_week} hours a week${needsScreenedMentor(s) ? ', needs a screened team' : !inSchool(s) && !isScreened(db, u.id) ? ', adult teams only' : ''}${busy ? ', already on a project' : ''})`;
  };
  const rank = (u: User) => activeProjects(db, u.id);
  const adder = (role: 'student' | 'mentor') => {
    const people = available.filter((u) => u.role === role).sort((a, b) => rank(a) - rank(b));
    return people.length ? <form class="stack" method="post" action={`/portal/admin/projects/${p.id}/add`}>
      <Field id={`add-${role}`} name="user_id" label={role === 'student' ? 'Add a volunteer' : 'Add a mentor'} type="select" required options={people.map((u) => [String(u.id), describe(u)] as const)} />
      <Field id={`reason-${role}`} name="exception" label="Reason for an exception" max={300} hint={role === 'student' ? 'Only if they are already on another project.' : 'Only if they are already on as many projects as they offered.'} />
      <Submit>Add to the team</Submit>
    </form> : <p>No approved {role === 'student' ? 'volunteers' : 'mentors'} to add.</p>;
  };
  const move = (to: string, text: string, quiet = false) => <button class={quiet ? 'btn btn--outline' : 'btn btn--accent'} name="to" value={to} type="submit">{text}</button>;
  const seats = { volunteer: members.filter((m) => m.role === 'volunteer').length, mentor: members.filter((m) => m.role === 'mentor').length };

  return page(c, { title: p.title, error, status: error ? 422 : 200 }, <>
    <h1>{p.title}</h1>
    <p><span class="pill">{projectStatus[p.status]}</span> for <a href={`/portal/admin/people/${p.stakeholder_id}`}>{p.legal_name}</a></p>
    <Facts rows={[['Type', label(projectTypes, p.type)], ['Dates', `${showDate(p.start_date)} to ${showDate(p.end_date)}`], ['Private data', p.sensitive_data || 'None'], ['Objective', p.objective], ['Success', p.success]]} />

    {!['completed', 'declined'].includes(p.status) && <section class="panel">
      <h2>Next step</h2>
      {p.status === 'open' && !(seats.volunteer && seats.mentor) && <p>Add at least one volunteer and one mentor to start.</p>}
      <form class="stack" method="post" action={`/portal/admin/projects/${p.id}/move`}>
        <Field id="move-note" name="note" label="Message to everyone involved" max={500} />
        <div class="row">
          {p.status === 'requested' && <>{move('open', 'Approve and build a team')}{move('declined', 'Decline', true)}</>}
          {p.status === 'open' && <>{seats.volunteer > 0 && seats.mentor > 0 && move('active', 'Start the project')}{move('declined', 'Cancel it', true)}</>}
          {p.status === 'active' && move('review', 'Ask the nonprofit to review')}
          {p.status === 'review' && <>{move('completed', 'Mark as complete')}{move('active', 'Back to work', true)}</>}
        </div>
      </form>
    </section>}

    <section class="panel" id="team">
      <h2>Team</h2>
      {members.length ? <div class="scroll"><table>
        <thead><tr><th scope="col">Name</th><th scope="col">Role</th><th scope="col">Exception</th><th scope="col">Change</th></tr></thead>
        <tbody>{members.map((m) => <tr><td><a href={`/portal/admin/people/${m.user_id}`}>{m.name}</a></td><td>{m.role === 'mentor' ? 'Mentor' : 'Volunteer'}</td><td>{m.exception_reason || 'None'}</td>
          <td><form method="post" action={`/portal/admin/projects/${p.id}/remove`}><input type="hidden" name="member_id" value={String(m.id)} /><button class="linkish" type="submit" aria-label={`Remove ${m.name}`}>Remove</button></form></td></tr>)}</tbody>
      </table></div> : <p>Nobody yet.</p>}
      {matching && <div class="two">{adder('student')}{adder('mentor')}</div>}
    </section>

    {p.status !== 'completed' && <details class="panel" open={Boolean(values)}><summary>Edit the scope</summary>
      <form class="stack" method="post" action={`/portal/admin/projects/${p.id}/edit`}>
        <ProjectFields values={values ?? { ...p }} />
        <Field name="workspace_url" label="Shared workspace link" type="url" max={300} values={values ?? { ...p }} hint="Where the team talks and shares files, such as a Slack channel or Drive folder. The whole team sees it." />
        <Submit>Save scope</Submit>
      </form>
    </details>}
  </>);
}

admin.get('/projects/:id', (c) => { const p = project(c.get('db'), c.req.param('id')); return p ? projectPage(c, p) : c.notFound(); });

admin.post('/projects/:id/edit', async (c) => {
  const db = c.get('db');
  const p = project(db, c.req.param('id'));
  if (!p || p.status === 'completed') return c.notFound();
  const body = await c.req.parseBody();
  const { row, error } = readProject(body);
  const url = reader(body)('workspace_url', 300);
  const problem = error || (url && !isHttpUrl(url) ? 'Please enter the full workspace link, starting with https://' : '');
  if (problem) return projectPage(c, p, problem, body);
  db.tx(() => { saveProject(db, row, p.org_id, p.stakeholder_id, p.id); db.run('UPDATE projects SET workspace_url = ? WHERE id = ?', url, p.id); });
  return c.redirect(`/portal/admin/projects/${p.id}?done=saved`, 303);
});

admin.post('/projects/:id/add', async (c) => {
  const db = c.get('db');
  const p = project(db, c.req.param('id'));
  if (!p) return c.notFound();
  const get = reader(await c.req.parseBody());
  const user = person(db, get('user_id'));
  const exception = get('exception', 300);
  const error = joinProblem(db, p, user, exception);
  if (error) return projectPage(c, p, error);
  addMember(db, p, user!, exception);
  db.audit(c.get('user')!.email, `added user ${user!.id}`, `project ${p.id}`);
  const sent = await notify(c, user!.email, {
    subject: `You're on a project team: ${p.title}`, lines: [`Hello ${user!.name},`, `We've matched you with "${p.title}" for ${p.legal_name}.`, `It's planned for ${showDate(p.start_date)} to ${showDate(p.end_date)}.`],
    button: { label: 'See your project', url: portalLink(c) },
  });
  return c.redirect(`/portal/admin/projects/${p.id}?done=${sent ? 'saved' : 'nomail'}#team`, 303);
});

admin.post('/projects/:id/remove', async (c) => {
  const db = c.get('db');
  const p = project(db, c.req.param('id'));
  if (!p) return c.notFound();
  const id = Number(reader(await c.req.parseBody())('member_id')) || 0;
  db.run("UPDATE project_members SET status = 'removed' WHERE id = ? AND project_id = ? AND status = 'active'", id, p.id);
  db.audit(c.get('user')!.email, `removed member ${id}`, `project ${p.id}`);
  return c.redirect(`/portal/admin/projects/${p.id}?done=saved#team`, 303);
});

/** Tells the stakeholder and the team that a project moved on. Returns false if any email failed. */
export async function announce(c: Ctx, p: Project, to: Project['status'], recipients: string[], note = '') {
  const text = {
    requested: '', open: `"${p.title}" is approved. We're now building the team.`, active: p.status === 'review' ? `"${p.title}" needs a little more work before it's finished.` : `"${p.title}" has started.`,
    review: `"${p.title}" is ready for the nonprofit to review.`, completed: `"${p.title}" is complete. Thank you for everything you did!`, declined: `We can't take "${p.title}" forward right now.`,
  }[to];
  const results = await Promise.all([...new Set(recipients)].map((email) => notify(c, email, { subject: `Project update: ${p.title}`, lines: [text, ...(note ? [note] : [])], button: { label: 'Open your dashboard', url: portalLink(c) } })));
  return results.every(Boolean);
}
export const everyone = (db: Db, p: Project) => [db.one<User>('SELECT * FROM users WHERE id = ?', p.stakeholder_id)!.email, ...team(db, p.id).map((m) => m.email)];

admin.post('/projects/:id/move', async (c) => {
  const db = c.get('db');
  const p = project(db, c.req.param('id'));
  if (!p) return c.notFound();
  const get = reader(await c.req.parseBody());
  const to = get('to') as Project['status'], note = get('note', 500);
  const recipients = everyone(db, p); // read before moving, which can clear the team
  const error = moveProject(db, p, to, c.get('user')!.email, note);
  if (error) return projectPage(c, p, error);
  const sent = await announce(c, p, to, recipients, note);
  return c.redirect(`/portal/admin/projects/${p.id}?done=${sent ? 'saved' : 'nomail'}`, 303);
});
