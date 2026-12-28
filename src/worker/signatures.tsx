// Links emailed to a parent or a school contact, who confirm and sign without needing an account.
import { Hono } from 'hono';
import { setCheck } from './checks.ts';
import type { Db, User } from './db.ts';
import { CONTACT, ORG } from './env.ts';
import { sendMail } from './mail.ts';
import { studentProfile, type StudentProfile } from './student-rules.ts';
import { Check, Field, page, Submit, type App, type Ctx, type Values } from './ui.tsx';
import { hash, newToken, reader } from './util.ts';

export type SignKind = 'parent' | 'school';
export interface Signature {
  id: number; user_id: number; kind: SignKind; contact_name: string; contact_email: string; expires_at: number; created_at: number;
  signed_name: string | null; signed_title: string | null; statement: string | null; signed_at: number | null; declined_at: number | null;
}
const DAYS = 14;

export const latestSignature = (db: Db, userId: number, kind: SignKind) =>
  db.one<Signature>('SELECT * FROM signatures WHERE user_id = ? AND kind = ? ORDER BY id DESC LIMIT 1', userId, kind);

/** Exactly what the signer agrees to. A copy is stored with their signature. */
export function statementFor(kind: SignKind, name: string, profile: StudentProfile): string[] {
  if (kind === 'school') {
    return [
      `${name} is currently enrolled at ${profile.school}.`,
      ...(profile.level === 'high_school' ? [`The school approves of ${name} volunteering with ${ORG}.`] : []),
      'I work for the school and can confirm this on its behalf.',
    ];
  }
  return [
    `I am the parent or legal guardian of ${name}.`,
    `I give permission for ${name} to volunteer with ${ORG} on technology projects for nonprofits, working with other volunteers, some of them adults, and adult mentors, mostly online.`,
    `I agree to ${ORG} collecting and using ${name}'s information as described in its privacy notice.`,
    `I understand that I can withdraw this permission at any time by writing to ${CONTACT}.`,
  ];
}

export async function requestSignature(c: Ctx, student: User, kind: SignKind, contactName: string, contactEmail: string): Promise<boolean> {
  const db = c.get('db');
  const token = newToken();
  const tokenHash = await hash(token);
  const isParent = kind === 'parent';
  const sent = await sendMail(c.env, db, c.get('ip'), {
    to: contactEmail,
    subject: isParent ? `${student.name} needs your permission to volunteer` : `Please confirm a student: ${student.name}`,
    lines: [
      `Hello ${contactName},`,
      isParent
        ? `${student.name} has applied to volunteer with ${ORG}, a 501(c)(3) nonprofit that connects volunteers with nonprofits that need help with technology. Because they are under 18, we need permission from a parent or guardian.`
        : `${student.name} has applied to volunteer with ${ORG}, a 501(c)(3) nonprofit that connects volunteers with nonprofits that need help with technology. They gave your name as their school contact.`,
      `It takes about two minutes. The link works for ${DAYS} days.`,
    ],
    button: { label: isParent ? 'Read and sign' : 'Confirm this student', url: new URL(`/portal/sign/${token}`, c.req.url).href },
    footer: `Don't know this student? Ignore this email, or tell us at ${CONTACT}.`,
  });
  if (!sent) return false;
  db.tx(() => {
    db.run('DELETE FROM signatures WHERE user_id = ? AND kind = ?', student.id, kind); // older links stop working
    db.insert('signatures', { user_id: student.id, kind, contact_name: contactName, contact_email: contactEmail, token_hash: tokenHash, expires_at: Date.now() + DAYS * 864e5, created_at: Date.now() });
    setCheck(db, student.id, kind, 'requested');
  });
  return true;
}

export const signatures = new Hono<App>({ strict: false });

async function load(c: Ctx) {
  const db = c.get('db');
  const sig = db.one<Signature>('SELECT * FROM signatures WHERE token_hash = ?', await hash(c.req.param('token') ?? ''));
  const student = sig && db.one<User>('SELECT * FROM users WHERE id = ?', sig.user_id);
  const profile = sig && studentProfile(db, sig.user_id);
  if (!sig || !student || !profile || (!sig.signed_at && sig.expires_at < Date.now())) return undefined;
  return { db, sig, student, profile };
}
const gone = (c: Ctx) => page(c, { title: 'Link not working', status: 410 }, <>
  <h1>This link no longer works</h1><p>It may have expired, or been replaced by a newer one. Please ask the volunteer to send it again.</p>
</>);
const finished = (c: Ctx, signed: boolean) => page(c, { title: 'Thank you' }, signed
  ? <><h1>Thank you</h1><p class="lead">Your answer is recorded. There's nothing else you need to do.</p></>
  : <><h1>Thank you for telling us</h1><p class="lead">We've recorded that you did not confirm this. The volunteer can't join a project.</p></>);

function form(c: Ctx, { sig, student, profile }: NonNullable<Awaited<ReturnType<typeof load>>>, error?: string, values: Values = { signed_name: sig.contact_name }) {
  const isParent = sig.kind === 'parent';
  return page(c, { title: isParent ? 'Parent or guardian permission' : 'School confirmation', error, status: error ? 422 : 200 }, <>
    <h1>{isParent ? 'Parent or guardian permission' : 'School confirmation'}</h1>
    <p class="lead">For {student.name}, {isParent ? 'who wants' : 'a student who wants'} to volunteer with {ORG}.</p>
    {isParent && <p>Volunteers work in small teams on projects such as websites and dashboards for nonprofits. An adult mentor guides each team. Mentors, and adult volunteers who aren't in school, must pass a background check and child-safety training before joining a team with someone in high school or under 18. Read our <a href="/privacy/">privacy notice</a>.</p>}
    <form class="panel stack" method="post">
      <h2>What you're signing</h2>
      <ul>{statementFor(sig.kind, student.name, profile).map((l) => <li>{l}</li>)}</ul>
      <Field name="signed_name" label="Your full name" required autocomplete="name" values={values} hint="Typing your name is your signature." />
      {!isParent && <Field name="signed_title" label="Your role at the school" required values={values} />}
      <Check name="agree" label="Everything above is true and I agree to it." />
      <Submit>{isParent ? 'Sign and give permission' : 'Sign and confirm'}</Submit>
    </form>
    <form method="post" action={`/portal/sign/${c.req.param('token')}/decline`}><Submit quiet>I can't confirm this</Submit></form>
  </>);
}

signatures.get('/:token', async (c) => {
  const found = await load(c);
  if (!found) return gone(c);
  if (found.sig.signed_at || found.sig.declined_at) return finished(c, Boolean(found.sig.signed_at));
  return form(c, found);
});

signatures.post('/:token', async (c) => {
  const body = await c.req.parseBody();
  const found = await load(c);
  if (!found) return gone(c);
  const { db, sig, student, profile } = found;
  if (sig.signed_at || sig.declined_at) return finished(c, Boolean(sig.signed_at));
  const get = reader(body);
  const name = get('signed_name', 100), title = get('signed_title', 100);
  if (!name || get('agree') !== 'yes' || (sig.kind === 'school' && !title)) return form(c, found, 'Please fill in every field and tick the box.', body);
  db.tx(() => {
    db.run('UPDATE signatures SET signed_name = ?, signed_title = ?, statement = ?, signed_at = ? WHERE id = ?',
      name, title, statementFor(sig.kind, student.name, profile).join('\n'), Date.now(), sig.id);
    setCheck(db, student.id, sig.kind, 'signed', `Signed online by ${name}`);
    db.audit(sig.contact_email, `signed ${sig.kind} form`, `user ${student.id}`);
  });
  await sendMail(c.env, db, 'system', {
    to: student.email, subject: sig.kind === 'parent' ? 'Your parent or guardian has signed' : 'Your school has confirmed',
    lines: ['Good news: this step of your application is done.'], button: { label: 'See your application', url: new URL('/portal/', c.req.url).href },
  });
  return finished(c, true);
});

signatures.post('/:token/decline', async (c) => {
  const found = await load(c);
  if (!found) return gone(c);
  const { db, sig, student } = found;
  if (!sig.signed_at && !sig.declined_at) {
    db.tx(() => {
      db.run('UPDATE signatures SET declined_at = ? WHERE id = ?', Date.now(), sig.id);
      setCheck(db, student.id, sig.kind, 'failed', 'They told us they can\'t confirm this.');
      db.audit(sig.contact_email, `declined ${sig.kind} form`, `user ${student.id}`);
    });
  }
  return finished(c, Boolean(sig.signed_at));
});
