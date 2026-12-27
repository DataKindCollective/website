// What the three applications share: the step list, the status banner and sending for review.
import type { Child } from 'hono/jsx';
import type { User } from './db.ts';
import { adminEmails } from './env.ts';
import { sendMail } from './mail.ts';
import { Submit, type Ctx } from './ui.tsx';

export type StepState = 'done' | 'todo' | 'waiting' | 'problem';
export interface Step { id: string; title: string; state: StepState; text: string }
const stateLabel = { done: 'Done', todo: 'To do', waiting: 'Waiting', problem: 'Needs attention' };

export const Steps = ({ steps }: { steps: Step[] }) => (
  <ol class="steps">
    {steps.map((s) => (
      <li class={`steps__item steps__item--${s.state}`}>
        <a href={`#${s.id}`}>{s.title}</a> <span class="pill">{stateLabel[s.state]}</span>
        <p>{s.text}</p>
      </li>
    ))}
  </ol>
);

export const StatusBanner = ({ user }: { user: User }) => {
  const text = {
    draft: '', approved: '',
    submitted: "Your application is with us. We'll email you when there's news.",
    needs_info: `We need a little more from you: ${user.status_note}`,
    declined: `We can't take this application forward right now. ${user.status_note}`,
  }[user.status];
  return text ? <p class="note">{text}</p> : null;
};

export const SubmitPanel = ({ user, ready, children }: { user: User; ready: boolean; children?: Child }) => (
  <section class="panel" id="submit">
    <h2>Send for review</h2>
    {children}
    {ready
      ? <form method="post" action={`/portal/apply/${user.role}/submit`}><Submit>{user.status === 'needs_info' ? 'Send again' : 'Send my application'}</Submit></form>
      : <p>Finish the steps marked "To do" first.</p>}
  </section>
);

export async function submitApplication(c: Ctx) {
  const db = c.get('db');
  const user = c.get('user')!;
  db.run("UPDATE users SET status = 'submitted', status_note = '', submitted_at = ? WHERE id = ?", Date.now(), user.id);
  db.audit(user.email, 'submitted application', `user ${user.id}`);
  for (const to of adminEmails(c.env)) {
    await sendMail(c.env, db, 'system', {
      to, subject: `New ${user.role} application`, lines: [`A ${user.role} application is ready for you to review.`],
      button: { label: 'Review applications', url: new URL('/portal/admin/applications', c.req.url).href },
    });
  }
  return c.redirect('/portal/apply?done=submitted', 303);
}
