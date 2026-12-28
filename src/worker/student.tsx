import { Hono } from 'hono';
import { StatusBanner, Steps, SubmitPanel, submitApplication, type Step } from './apply.tsx';
import { only } from './auth.tsx';
import { canEdit, getChecks, setCheck, type CheckRow } from './checks.ts';
import type { Db, User } from './db.ts';
import { documentsOf, saveDocument } from './documents.ts';
import { grades, has, label } from './options.ts';
import { latestSignature, requestSignature, type SignKind } from './signatures.tsx';
import { inSchool, isMinor, levelOf, studentProfile } from './student-rules.ts';
import { Field, page, Submit, type App, type Ctx, type Values } from './ui.tsx';
import { ageOn, isDate, isEmail, isLinkedIn, reader, today } from './util.ts';

const checkState = (row?: CheckRow): Step['state'] => (!row ? 'todo' : ({ requested: 'waiting', signed: 'done', passed: 'done', failed: 'problem' } as const)[row.status]);

function progress(db: Db, user: User) {
  const profile = studentProfile(db, user.id);
  const checks = getChecks(db, user.id);
  const minor = profile ? isMinor(profile) : false;
  const ok = (row?: CheckRow) => Boolean(row && row.status !== 'failed');
  const school = !profile || inSchool(profile);
  const ready = Boolean(profile && (!school || ok(checks.school)) && (!minor || ok(checks.parent)));
  const steps: Step[] = [
    { id: 'profile', title: 'About you', state: profile ? 'done' : 'todo', text: 'Your background, skills and hours.' },
    ...(school ? [{ id: 'school', title: 'School form', state: checkState(checks.school), text: !profile ? 'Only if you are a student.' : profile.level === 'college' ? 'Proof that you are enrolled.' : 'Your school confirms you are enrolled and approves.' }] : []),
    ...(profile && !minor ? [] : [{ id: 'parent', title: 'Parent consent', state: checkState(checks.parent), text: 'Only if you are under 18.' }]),
    { id: 'submit', title: 'Review', state: user.status === 'submitted' ? 'waiting' : 'todo', text: school ? 'We review your application, then match you with a team.' : 'We confirm who you are on a short call, then match you with a team.' },
  ];
  return { profile, checks, minor, school, steps, ready };
}

/** School and parent steps stay open while we review, because other people can be slow to answer. */
const canProve = (user: User, row?: CheckRow) => ['draft', 'needs_info', 'submitted'].includes(user.status) && row?.status !== 'passed';

export function applyPage(c: Ctx, { error, form, values = {} }: { error?: string; form?: string; values?: Values } = {}) {
  const db = c.get('db'), user = c.get('user')!;
  const { profile, checks, minor, school, steps, ready } = progress(db, user);
  const open = canEdit(user);
  const saved: Values = { ...profile, name: user.name };
  const val = form === 'profile' ? values : saved;

  const proof = (kind: SignKind, who: string, help: string) => {
    const row = checks[kind];
    const sig = latestSignature(db, user.id, kind);
    const file = documentsOf(db, user.id).find((d) => d.kind === kind);
    const typed = form === kind ? values : { contact_name: sig?.contact_name, contact_email: sig?.contact_email };
    return <>
      {row?.status === 'requested' && sig && <p class="note">We emailed {sig.contact_name} at {sig.contact_email}. We're waiting for them to sign.</p>}
      {row?.status === 'signed' && <p class="note">{file ? `We received ${file.filename}.` : `${sig?.signed_name} has signed.`} We'll check it when we review your application.</p>}
      {row?.status === 'passed' && <p class="note">Checked and confirmed.</p>}
      {row?.status === 'failed' && <p class="note note--error">{row.note || "We couldn't accept this."} Please try again below.</p>}
      {canProve(user, row) && row?.status !== 'signed' && <div class="stack">
        <form class="stack" method="post" action={`/portal/apply/student/${kind}/invite`}>
          <p>{help}</p>
          <div class="row">
            <Field id={`${kind}-name`} name="contact_name" label={`${who} name`} required max={100} values={typed} />
            <Field id={`${kind}-email`} name="contact_email" label={`${who} email`} type="email" required values={typed} />
          </div>
          <Submit>{row?.status === 'requested' ? 'Send again' : 'Send the form'}</Submit>
        </form>
        <details>
          <summary>Upload a document instead</summary>
          <form class="stack" method="post" action={`/portal/apply/student/${kind}/upload`} enctype="multipart/form-data">
            <Field id={`${kind}-file`} name="file" label="Document" type="file" required hint={
              kind === 'parent' ? 'A letter giving permission, signed by your parent or guardian. PDF, JPG or PNG, under 5 MB.'
              : profile?.level === 'college' ? 'An enrollment letter, current student ID or class schedule. PDF, JPG or PNG, under 5 MB.'
              : 'A signed school letter that says you are enrolled and that the school approves of you volunteering. PDF, JPG or PNG, under 5 MB.'} />
            <Submit quiet>Upload</Submit>
          </form>
        </details>
      </div>}
    </>;
  };

  return page(c, { title: 'Your application', error, status: error ? 422 : 200 }, <>
    <h1>Become a volunteer</h1>
    <StatusBanner user={user} />
    <Steps steps={steps} />

    <section class="panel" id="profile">
      <h2>About you</h2>
      {open ? (
        <form class="stack" method="post" action="/portal/apply/student/profile">
          <Field name="name" label="Your full name" required max={100} autocomplete="name" values={val} />
          <Field name="birth_date" label="Date of birth" type="date" required autocomplete="bday" values={val} hint="We use this to know if we need a parent's permission. Your team never sees it." />
          <Field name="grade" label="What describes you best?" type="select" required options={grades} values={val} />
          <Field name="school" id="my-school" label="School" values={val} hint="Required if you are in high school, college or university." />
          <Field name="linkedin" label="LinkedIn profile" type="url" max={300} values={val} hint="If you're not a student, this helps us confirm who you are. Paste the full link, starting with https://." />
          <Field name="skills" label="Skills and tools you know" type="textarea" rows={3} max={1000} values={val} hint="For example: Excel, Python, web design, Claude. It's fine to say you're just starting out." />
          <Field name="causes" label="Causes you care about" type="textarea" rows={2} max={1000} values={val} />
          <Field name="hours_per_week" label="Hours per week you can give" type="number" required min={1} max={40} values={val} />
          <Submit>Save my profile</Submit>
        </form>
      ) : profile && <p>{user.name}, {label(grades, profile.grade)}{profile.school && `, ${profile.school}`}</p>}
    </section>

    {school && <section class="panel" id="school">
      <h2>School form</h2>
      {profile ? proof('school', 'School contact', profile.level === 'high_school'
        ? 'Give us a counselor or teacher at your school. We email them a short form to confirm that you are enrolled and that the school approves of you volunteering. Use their school email address.'
        : 'Give us an advisor, professor or registrar at your college or university. We email them a short form to confirm that you are enrolled. Use their school email address.') : <p>Only needed if you are in high school, college or university. Save your profile first.</p>}
    </section>}

    {!school && <section class="panel" id="screening">
      <h2>Safety screening</h2>
      <p>You don't need this to start. Before you join a team with someone in high school or under 18, you need a background check and child-safety training. We'll email you how to do both if it comes up.</p>
    </section>}

    {(!profile || minor) && <section class="panel" id="parent">
      <h2>Parent consent</h2>
      {profile ? proof('parent', 'Parent or guardian', 'You are under 18, so a parent or guardian needs to give permission. We email them a form to read and sign.') : <p>Only needed if you are under 18. Save your profile first.</p>}
    </section>}

    {open && <SubmitPanel user={user} ready={ready}><p>{school ? "You can send your application while you wait for others to sign. You can join a project once everything is signed and we've checked it." : "We'll look at your profile, then set up a short call."}</p></SubmitPanel>}
  </>);
}

export const student = new Hono<App>({ strict: false });
student.use(only('student'));

student.post('/profile', async (c) => {
  const db = c.get('db'), user = c.get('user')!;
  if (!canEdit(user)) return c.redirect('/portal/apply', 303);
  const body = await c.req.parseBody();
  const get = reader(body);
  const name = get('name', 100), hours = Number(get('hours_per_week'));
  const grade = get('grade');
  const level = levelOf(grade);
  const row = {
    birth_date: get('birth_date'), level, grade, school: level === 'not_in_school' ? '' : get('school'),
    skills: get('skills', 1000), causes: get('causes', 1000), hours_per_week: hours, linkedin: get('linkedin', 300),
  };
  const error = !name || !has(grades, grade) ? 'Please fill in every required field.'
    : level !== 'not_in_school' && !row.school ? 'Please enter your school.'
    : row.linkedin && !isLinkedIn(row.linkedin) ? 'Please paste the full link to your LinkedIn profile.'
    : !isDate(row.birth_date) || row.birth_date > today() || ageOn(row.birth_date) > 100 ? 'Please check your date of birth.'
    : !Number.isInteger(hours) || hours < 1 || hours > 40 ? 'Please enter between 1 and 40 hours.' : '';
  if (error) return applyPage(c, { error, form: 'profile', values: body });

  if (ageOn(row.birth_date) < 13) {
    db.run('DELETE FROM users WHERE id = ?', user.id); // we don't keep anything about children under 13
    c.set('user', undefined);
    return page(c, { title: 'Come back soon', role: 'student' }, <><h1>Thank you for wanting to help</h1><p class="lead">You need to be at least 13 to volunteer with us. We've deleted what you entered, and we hope you'll come back.</p></>);
  }
  if (level === 'not_in_school' && ageOn(row.birth_date) < 18) return applyPage(c, { error: 'If you are under 18, please choose your school grade.', form: 'profile', values: body });
  db.tx(() => {
    const old = studentProfile(db, user.id);
    // A signature only covers what was true when it was signed.
    const reset = (kind: SignKind) => {
      db.run('DELETE FROM checks WHERE user_id = ? AND kind = ?', user.id, kind);
      db.run('DELETE FROM signatures WHERE user_id = ? AND kind = ?', user.id, kind);
      db.run('DELETE FROM documents WHERE user_id = ? AND kind = ?', user.id, kind);
    };
    if (old && (old.school !== row.school || old.level !== row.level || user.name !== name)) reset('school');
    if (old && (old.birth_date !== row.birth_date || user.name !== name)) reset('parent');
    db.run('UPDATE users SET name = ? WHERE id = ?', name, user.id);
    db.saveProfile('student_profiles', user.id, row);
  });
  return c.redirect(`/portal/apply?done=saved#${level === 'not_in_school' ? 'submit' : 'school'}`, 303);
});

student.post('/:kind{school|parent}/:how{invite|upload}', async (c) => {
  const db = c.get('db'), user = c.get('user')!;
  const kind = c.req.param('kind') as SignKind;
  const { profile, checks, minor, school } = progress(db, user);
  const row = checks[kind];
  if (!profile || (kind === 'parent' && !minor) || (kind === 'school' && !school) || !canProve(user, row) || row?.status === 'signed') return c.redirect('/portal/apply', 303);
  const body = await c.req.parseBody();

  if (c.req.param('how') === 'upload') {
    const error = await saveDocument(db, user.id, kind, body.file);
    if (error) return applyPage(c, { error, form: kind });
    db.run('DELETE FROM signatures WHERE user_id = ? AND kind = ? AND signed_at IS NULL', user.id, kind);
    setCheck(db, user.id, kind, 'signed', 'Document uploaded');
    return c.redirect(`/portal/apply?done=uploaded#${kind}`, 303);
  }
  const get = reader(body);
  const name = get('contact_name', 100), email = get('contact_email').toLowerCase();
  const other = latestSignature(db, user.id, kind === 'parent' ? 'school' : 'parent')?.contact_email;
  const error = !name || !isEmail(email) ? 'Please enter their name and a valid email address.'
    : email === user.email ? 'Please enter their email address, not yours.'
    : email === other ? 'Your parent and your school contact need different email addresses.' : '';
  if (error) return applyPage(c, { error, form: kind, values: body });
  if (!(await requestSignature(c, user, kind, name, email))) return applyPage(c, { error: "We couldn't send that email just now. Please check the address or try again later.", form: kind, values: body });
  return c.redirect(`/portal/apply?done=sent#${kind}`, 303);
});

student.post('/submit', (c) => {
  if (!canEdit(c.get('user')!)) return c.redirect('/portal/apply', 303);
  return progress(c.get('db'), c.get('user')!).ready ? submitApplication(c) : applyPage(c, { error: 'Please finish every step first.' });
});
