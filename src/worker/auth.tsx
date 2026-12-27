import { Hono } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { Role, User } from './db.ts';
import { adminEmails } from './env.ts';
import { sendMail } from './mail.ts';
import { Field, page, Submit, type App, type Ctx } from './ui.tsx';
import { hash, isEmail, newToken, reader } from './util.ts';

const COOKIE = '__Host-portal';
const DAY = 864e5;
const LINK_MINUTES = 30;

export async function loadUser(c: Ctx) {
  const token = getCookie(c, COOKIE);
  if (!token) return;
  c.set('user', c.get('db').one<User>(
    'SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.hash = ? AND s.expires_at > ?', await hash(token), Date.now()));
}

export const joinable: Record<string, { title: string; lead: string }> = {
  nonprofit: { title: 'Get help for your nonprofit', lead: 'Create an account to tell us about your organization and the project you need help with.' },
  student: { title: 'Volunteer as a student', lead: 'Create an account to tell us about your skills and join a project team.' },
  mentor: { title: 'Become a mentor', lead: 'Create an account to share your expertise with student teams.' },
};

export const auth = new Hono<App>({ strict: false });

const emailForm = (c: Ctx, as: string, error?: string, email = '') => {
  const join = Object.hasOwn(joinable, as) ? joinable[as] : undefined;
  return page(c, { title: join?.title ?? 'Sign in', role: join ? (as as Role) : undefined, error, status: error ? 422 : 200 }, <>
    <h1>{join?.title ?? 'Sign in'}</h1>
    <p class="lead">{join?.lead ?? 'Enter the email you signed up with.'} We'll email you a link, so there's no password to remember.</p>
    <form class="stack" method="post" action="/portal/signin">
      <input type="hidden" name="as" value={join ? as : ''} />
      <Field name="email" label="Email" type="email" required autocomplete="email" values={{ email }}
        hint={as === 'nonprofit' ? "Use your work email if you have one. It helps us confirm you're with the organization." : undefined} />
      <Submit>Email me a link</Submit>
    </form>
    <p class="hint">By continuing you agree to our <a href="/privacy/">privacy notice</a>.</p>
    {join && <p>Already have an account? <a href="/portal/signin">Sign in</a></p>}
  </>);
};

auth.get('/start', (c) => emailForm(c, c.req.query('as') ?? ''));
auth.get('/signin', (c) => (c.get('user') ? c.redirect('/portal/') : emailForm(c, '')));

auth.post('/signin', async (c) => {
  const db = c.get('db');
  const get = reader(await c.req.parseBody());
  const email = get('email').toLowerCase();
  const as = Object.hasOwn(joinable, get('as')) ? get('as') : '';
  if (!isEmail(email)) return emailForm(c, as, 'Please enter a valid email address.', email);

  const known = db.one('SELECT 1 FROM users WHERE email = ?', email) || adminEmails(c.env).includes(email);
  // The page looks the same whether or not the account exists, so it can't be used to look people up.
  if (known || as) {
    const token = newToken();
    db.run('DELETE FROM login_tokens WHERE expires_at < ?', Date.now());
    db.run('INSERT INTO login_tokens VALUES (?,?,?,?)', await hash(token), email, as || null, Date.now() + LINK_MINUTES * 6e4);
    const sent = await sendMail(c.env, db, c.get('ip'), {
      to: email, subject: 'Your DataKindCollective sign-in link',
      lines: [`Use this link to sign in. It works once and expires in ${LINK_MINUTES} minutes.`],
      button: { label: 'Sign in', url: new URL(`/portal/verify?token=${token}`, c.req.url).href },
      footer: "If you didn't ask for this, you can ignore this email.",
    });
    if (!sent) return emailForm(c, as, "We couldn't send your email just now. Please try again later.", email);
  }
  return page(c, { title: 'Check your email', role: (as || undefined) as Role | undefined }, <>
    <h1>Check your email</h1>
    <p class="lead">If {email} can sign in, a link is on its way. It expires in {LINK_MINUTES} minutes.</p>
    <p>Nothing there? Check your spam folder, or <a href="/portal/signin">try again</a>.</p>
  </>);
});

// Opening the link only shows a button, because some email scanners open links and would use it up.
auth.get('/verify', (c) => page(c, { title: 'Finish signing in' }, <>
  <h1>Finish signing in</h1>
  <form method="post" action="/portal/verify">
    <input type="hidden" name="token" value={c.req.query('token') ?? ''} />
    <Submit>Continue</Submit>
  </form>
</>));

auth.post('/verify', async (c) => {
  const db = c.get('db');
  const tokenHash = await hash(reader(await c.req.parseBody())('token'));
  const session = newToken();
  const sessionHash = await hash(session);
  const ok = db.tx(() => {
    const login = db.one('DELETE FROM login_tokens WHERE hash = ? RETURNING *', tokenHash);
    if (!login || login.expires_at < Date.now()) return false;
    const isAdmin = adminEmails(c.env).includes(login.email);
    let user = db.one<User>('SELECT * FROM users WHERE email = ?', login.email);
    if (!user) {
      if (!isAdmin && !login.role) return false;
      const id = db.insert('users', { email: login.email, role: isAdmin ? 'admin' : login.role, status: isAdmin ? 'approved' : 'draft', created_at: Date.now() });
      user = db.one<User>('SELECT * FROM users WHERE id = ?', id)!;
    } else if (isAdmin && user.role !== 'admin') {
      db.run("UPDATE users SET role = 'admin', status = 'approved' WHERE id = ?", user.id);
    }
    // Someone removed from ADMIN_EMAILS loses access at their next sign-in, and their sessions end.
    if (!isAdmin && user.role === 'admin') { db.run('DELETE FROM sessions WHERE user_id = ?', user.id); return false; }
    db.run('DELETE FROM sessions WHERE expires_at < ?', Date.now());
    db.run('INSERT INTO sessions VALUES (?,?,?)', sessionHash, user.id, Date.now() + 14 * DAY);
    return true;
  });
  if (!ok) {
    return page(c, { title: 'Link expired', status: 410 }, <>
      <h1>This link has expired</h1><p>Sign-in links work once. <a href="/portal/signin">Get a new one</a>.</p>
    </>);
  }
  setCookie(c, COOKIE, session, { path: '/', secure: true, httpOnly: true, sameSite: 'Lax', maxAge: (14 * DAY) / 1000 });
  return c.redirect('/portal/', 303);
});

auth.post('/signout', async (c) => {
  const token = getCookie(c, COOKIE);
  if (token) c.get('db').run('DELETE FROM sessions WHERE hash = ?', await hash(token));
  deleteCookie(c, COOKIE, { path: '/', secure: true });
  return c.redirect('/portal/signin?done=signedout', 303);
});

/** Middleware: only signed-in people, optionally with one of the given roles. Admin access is rechecked every time. */
export const only = (...roles: Role[]) => async (c: Ctx, next: () => Promise<void>) => {
  const user = c.get('user');
  if (!user) return c.redirect('/portal/signin', 303);
  if (user.role === 'admin' && !adminEmails(c.env).includes(user.email)) return c.redirect('/portal/signin', 303);
  if (roles.length && !roles.includes(user.role)) return c.notFound();
  await next();
};
