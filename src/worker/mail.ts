import { type Db } from './db.ts';
import { CONTACT, ORG, type Env } from './env.ts';
import { sendSmtp, type SmtpError } from './smtp.ts';
import { hash } from './util.ts';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const HOUR = 36e5;

export interface Message { to: string; subject: string; lines: string[]; button?: { label: string; url: string }; footer?: string }

/**
 * Sends one email. Returns false if it could not be sent, so pages can say so.
 * Limits stop the portal from being used to flood someone's inbox. Pass 'system' as the ip for
 * notices we send ourselves: those only count towards the daily total.
 */
export async function sendMail(env: Env, db: Db, ip: string, m: Message): Promise<boolean> {
  const recipient = await hash(m.to);
  const from = await hash(ip);
  const now = Date.now();
  db.run('DELETE FROM mail_log WHERE sent_at < ?', now - 24 * HOUR);
  const count = (where: string, value: string) =>
    db.one<{ n: number }>(`SELECT count(*) n FROM mail_log WHERE ${where} = ? AND sent_at > ?`, value, now - HOUR)!.n;
  const total = db.one<{ n: number }>('SELECT count(*) n FROM mail_log')!.n;
  if (total >= 500 || (ip !== 'system' && (count('recipient', recipient) >= 6 || count('ip', from) >= 40))) {
    console.warn('mail limit reached');
    return false;
  }
  db.run('INSERT INTO mail_log VALUES (?,?,?)', ip === 'system' ? '' : recipient, from, now);

  const footer = m.footer ?? `Questions? Reply to this email or write to ${CONTACT}.`;
  const text = [...m.lines, ...(m.button ? [`${m.button.label}: ${m.button.url}`] : []), footer].join('\n\n');
  const html = `<div style="font:16px/1.6 system-ui,sans-serif;color:#111;max-width:560px">
${m.lines.map((l) => `<p>${esc(l)}</p>`).join('\n')}
${m.button ? `<p><a href="${esc(m.button.url)}" style="display:inline-block;background:#9d00ff;color:#fff;padding:12px 22px;border-radius:99px;text-decoration:none;font-weight:600">${esc(m.button.label)}</a></p><p style="font-size:14px;color:#555">Or copy this link: ${esc(m.button.url)}</p>` : ''}
<p style="font-size:14px;color:#555">${esc(footer)}</p><p style="font-size:14px;color:#555">${ORG}</p></div>`;
  try {
    const login = {
      server: env.SMTP_SERVER ?? 'smtp.gmail.com:465',
      user: env.GMAIL_USER?.trim() || CONTACT,
      password: env.GMAIL_APP_PASSWORD!.replace(/\s/g, ''), // Google shows it in groups of four
    };
    await sendSmtp(login, { to: m.to, from: { email: CONTACT, name: ORG }, subject: m.subject.replace(/\s+/g, ' '), html, text });
    return true;
  } catch (e) {
    // Log the reason only: addresses stay out of the logs.
    console.error('mail failed', (e as SmtpError).code ?? (e as Error).name);
    return false;
  }
}
