import { Hono } from 'hono';
import { StatusBanner, Steps, SubmitPanel, submitApplication, type Step } from './apply.tsx';
import { only } from './auth.tsx';
import { canEdit, getChecks } from './checks.ts';
import type { Db, User } from './db.ts';
import { Check, Field, page, Submit, type App, type Ctx, type Values } from './ui.tsx';
import { isHttpUrl, reader } from './util.ts';

export interface MentorProfile {
  user_id: number; company: string; job_title: string; expertise: string; linkedin: string; hours_per_month: number; capacity: number;
  company_program: number; conduct_agreed_at: number | null;
}
export const mentorProfile = (db: Db, userId: number) => db.one<MentorProfile>('SELECT * FROM mentor_profiles WHERE user_id = ?', userId);

/** Background check and training both confirmed: may join teams with high school students. */
export const isScreened = (db: Db, userId: number) => {
  const checks = getChecks(db, userId);
  return checks.background?.status === 'passed' && checks.training?.status === 'passed';
};

export const conduct = [
  'I keep messages with students in the shared project channels, never in private chats or on personal social media.',
  'I never meet a student who is under 18 alone, online or in person.',
  'I treat everyone with respect. Harassment, discrimination and romantic contact with students are never allowed.',
  "I protect the nonprofit's private data and use it only for the project.",
  "I tell DataKindCollective right away if I'm worried about a student's safety.",
];

function progress(db: Db, user: User) {
  const profile = mentorProfile(db, user.id);
  const agreed = Boolean(profile?.conduct_agreed_at);
  const steps: Step[] = [
    { id: 'profile', title: 'About you', state: profile ? 'done' : 'todo', text: 'Your work, expertise and hours.' },
    { id: 'conduct', title: 'Code of conduct', state: agreed ? 'done' : 'todo', text: 'How we keep students safe.' },
    { id: 'submit', title: 'Review and call', state: user.status === 'approved' ? 'done' : user.status === 'submitted' ? 'waiting' : 'todo', text: 'We confirm who you are on a short call.' },
    { id: 'screening', title: 'Safety screening', state: isScreened(db, user.id) ? 'done' : 'waiting', text: 'Needed before you join a team with a high school student.' },
  ];
  return { profile, agreed, steps, ready: Boolean(profile && agreed) };
}

export function applyPage(c: Ctx, { error, values }: { error?: string; values?: Values } = {}) {
  const user = c.get('user')!;
  const { profile, agreed, steps, ready } = progress(c.get('db'), user);
  const open = canEdit(user);
  const val: Values = values ?? { ...profile, name: user.name, company_program: profile ? (profile.company_program ? 'yes' : 'no') : '' };
  return page(c, { title: 'Your application', error, status: error ? 422 : 200 }, <>
    <h1>Become a mentor</h1>
    <StatusBanner user={user} />
    <Steps steps={steps} />

    <section class="panel" id="profile">
      <h2>About you</h2>
      {open ? (
        <form class="stack" method="post" action="/portal/apply/mentor/profile">
          <Field name="name" label="Your full name" required max={100} autocomplete="name" values={val} />
          <Field name="company" label="Company" required autocomplete="organization" values={val} />
          <Field name="job_title" label="Job title" required autocomplete="organization-title" values={val} />
          <Field name="expertise" label="Areas of expertise" type="textarea" rows={3} max={1000} required values={val} hint="For example: data engineering, dashboards, machine learning, product management." />
          <Field name="linkedin" label="LinkedIn profile" type="url" required max={300} values={val} hint="Paste the full link, starting with https://. We use it to confirm who you are." />
          <div class="row">
            <Field name="hours_per_month" label="Hours per month" type="number" required min={1} max={80} values={val} />
            <Field name="capacity" label="Projects at once" type="number" required min={1} max={10} values={val} />
          </div>
          <Field name="company_program" label="Is your company interested in volunteering as a team?" type="select" options={[['yes', 'Yes or maybe'], ['no', 'No']]} values={val} />
          <Submit>Save my profile</Submit>
        </form>
      ) : profile && <p>{user.name}, {profile.job_title} at {profile.company}. Up to {profile.capacity} {profile.capacity === 1 ? 'project' : 'projects'} at once.</p>}
    </section>

    <section class="panel" id="conduct">
      <h2>Code of conduct</h2>
      <ul>{conduct.map((rule) => <li>{rule}</li>)}</ul>
      {agreed ? <p class="note">You agreed to this.</p> : !profile ? <p>Save your profile first.</p> : (
        <form class="stack" method="post" action="/portal/apply/mentor/conduct">
          <Check name="agree" label="I have read these rules and will follow them." />
          <Submit>Agree</Submit>
        </form>
      )}
    </section>

    <section class="panel" id="screening">
      <h2>Safety screening</h2>
      <p>Before you join a team with a high school student, you need a background check and training on recognizing and reporting child abuse. We'll email you how to do both. You can work with college teams in the meantime.</p>
    </section>
    {open && <SubmitPanel user={user} ready={ready}><p>We'll look at your profile, then set up a short call.</p></SubmitPanel>}
  </>);
}

export const mentor = new Hono<App>({ strict: false });
mentor.use(only('mentor'), async (c, next) => (canEdit(c.get('user')!) ? next() : c.redirect('/portal/apply', 303)));

mentor.post('/profile', async (c) => {
  const db = c.get('db'), user = c.get('user')!;
  const body = await c.req.parseBody();
  const get = reader(body);
  const name = get('name', 100);
  const row = {
    company: get('company'), job_title: get('job_title'), expertise: get('expertise', 1000), linkedin: get('linkedin', 300),
    hours_per_month: Number(get('hours_per_month')), capacity: Number(get('capacity')), company_program: get('company_program') === 'yes' ? 1 : 0,
  };
  const inRange = (n: number, max: number) => Number.isInteger(n) && n >= 1 && n <= max;
  const error = !name || !row.company || !row.job_title || !row.expertise ? 'Please fill in every required field.'
    : !isHttpUrl(row.linkedin) || !/(^|\.)linkedin\.com$/.test(new URL(row.linkedin).hostname) ? 'Please paste the full link to your LinkedIn profile.'
    : !inRange(row.hours_per_month, 80) ? 'Please enter between 1 and 80 hours per month.'
    : !inRange(row.capacity, 10) ? 'Please enter between 1 and 10 projects.' : '';
  if (error) return applyPage(c, { error, values: body });
  db.tx(() => {
    db.run('UPDATE users SET name = ? WHERE id = ?', name, user.id);
    db.saveProfile('mentor_profiles', user.id, row);
  });
  return c.redirect('/portal/apply?done=saved#conduct', 303);
});

mentor.post('/conduct', async (c) => {
  const db = c.get('db'), user = c.get('user')!;
  if (reader(await c.req.parseBody())('agree') !== 'yes') return applyPage(c, { error: 'Please tick the box to agree.' });
  db.run('UPDATE mentor_profiles SET conduct_agreed_at = ? WHERE user_id = ?', Date.now(), user.id);
  db.audit(user.email, 'agreed to code of conduct', `user ${user.id}`);
  return c.redirect('/portal/apply?done=saved#submit', 303);
});

mentor.post('/submit', (c) => (progress(c.get('db'), c.get('user')!).ready ? submitApplication(c) : applyPage(c, { error: 'Please finish every step first.' })));
