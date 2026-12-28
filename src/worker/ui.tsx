import type { Context } from 'hono';
import type { Child } from 'hono/jsx';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import type { Db, Role, User } from './db.ts';
import type { Env } from './env.ts';

export type App = { Bindings: Env; Variables: { db: Db; user?: User; ip: string } };
export type Ctx = Context<App>;

const themes: Record<Role, string> = { student: 'lavender', mentor: 'dark', nonprofit: 'light', admin: 'light' };

/** Short messages shown after a redirect, as ?done=key. */
export const notices: Record<string, string> = {
  saved: 'Saved.',
  submitted: 'Your application is on its way to us. Thank you!',
  sent: 'Email sent.',
  uploaded: 'Document uploaded.',
  nomail: "Saved, but we couldn't send the email. Please contact them yourself.",
  unteamed: 'Saved. They were also taken off teams with someone in high school or under 18.',
  deleted: 'Their information is deleted.',
  logged: 'Hours logged. Thank you!',
  requested: 'Your request is with us. We will be in touch.',
  signedout: 'You are signed out.',
};

interface PageOptions { title: string; role?: Role; error?: string; status?: ContentfulStatusCode }

/** Renders content inside the site's own header, left bar and footer (src/pages/portal-shell). */
export async function page(c: Ctx, { title, role, error, status = 200 }: PageOptions, content: Child) {
  const user = c.get('user');
  const theme = themes[role ?? user?.role ?? 'nonprofit'];
  const notice = Object.hasOwn(notices, c.req.query('done') ?? '') ? notices[c.req.query('done')!] : '';
  const body = await (
    <div class="container portal">
      {user && (
        <nav class="portal__nav" aria-label="Portal">
          {user.role === 'admin' ? <>
            <a href="/portal/admin">Admin</a>
            <a href="/portal/admin/applications">Applications</a>
            <a href="/portal/admin/applications?show=all">People</a>
            <a href="/portal/admin/projects">Projects</a>
            <a href="/portal/admin/activity">Activity</a>
          </> : <a href="/portal/">Dashboard</a>}
          <span class="portal__who">{user.name || user.email}</span>
          <form method="post" action="/portal/signout"><button class="linkish" type="submit">Sign out</button></form>
        </nav>
      )}
      {error && <p class="note note--error" role="alert">{error}</p>}
      {!error && notice && <p class="note" role="status">{notice}</p>}
      {content}
    </div>
  ).toString();
  const shell = await (await c.env.ASSETS.fetch(new URL(`/portal-shell/${theme}/`, c.req.url))).text();
  const safeTitle = title.replace(/[&<>"]/g, (ch) => `&#${ch.charCodeAt(0)};`);
  const [before, after] = shell.split('<div id="portal-root"></div>');
  return c.html(before.replaceAll('Portal shell', () => safeTitle) + body + after, status);
}

export type Values = Record<string, unknown>;
interface FieldProps {
  name: string; label: string; type?: string; required?: boolean; hint?: string; values?: Values;
  options?: readonly (readonly [string, string])[]; rows?: number; max?: number; min?: string | number; autocomplete?: string; step?: string; id?: string;
}
export function Field({ name, label, type = 'text', required, hint, values = {}, options, rows = 4, max, min, autocomplete, step, id = name }: FieldProps) {
  const value = String(values[name] ?? '');
  const common = { id, name, required, 'aria-describedby': hint ? `${id}-hint` : undefined };
  return (
    <div class="field">
      <label for={id}>{label}{!required && <span class="optional"> (optional)</span>}</label>
      {hint && <p class="hint" id={`${id}-hint`}>{hint}</p>}
      {type === 'textarea' ? <textarea {...common} rows={rows} maxlength={max ?? 2000}>{value}</textarea>
        : type === 'select' ? (
          <select {...common}>
            <option value="">Choose one</option>
            {options!.map(([v, text]) => <option value={v} selected={v === value}>{text}</option>)}
          </select>
        ) : <input {...common} type={type} value={type === 'file' ? undefined : value} autocomplete={autocomplete}
              maxlength={['text', 'email', 'url', 'tel'].includes(type) ? max ?? 200 : undefined}
              min={min} max={type === 'number' || type === 'date' ? max : undefined} step={step}
              accept={type === 'file' ? '.pdf,.jpg,.jpeg,.png' : undefined} />}
    </div>
  );
}
export const Check = ({ name, label, checked }: { name: string; label: Child; checked?: boolean }) => (
  <div class="tick"><input type="checkbox" id={name} name={name} value="yes" required checked={checked} /><label for={name}>{label}</label></div>
);
export const Submit = ({ children, quiet }: { children: Child; quiet?: boolean }) =>
  <button class={quiet ? 'btn btn--outline' : 'btn btn--accent'} type="submit">{children}</button>;
