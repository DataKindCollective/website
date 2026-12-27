import { connect } from 'cloudflare:sockets';

export interface Mail { to: string; from: { email: string; name: string }; subject: string; html: string; text: string }
export interface Login { server: string; user: string; password: string }

/** Carries the mail server's reply code only, because replies can repeat the address. */
export class SmtpError extends Error { constructor(public code: string) { super(`smtp ${code}`); } }

const TIMEOUT = 15_000;
const bytes = (s: string) => new TextEncoder().encode(s);
const base64 = (s: string) => {
  let out = '';
  for (const b of bytes(s)) out += String.fromCharCode(b);
  return btoa(out);
};
const oneLine = (s: string) => s.replace(/[\r\n]+/g, ' ');

/** Header text: plain ASCII stays readable, anything else is encoded in short pieces (RFC 2047). */
function headerText(s: string) {
  const clean = oneLine(s);
  if (/^[\x20-\x7e]*$/.test(clean) && !clean.includes('=?')) return clean;
  const pieces = [''];
  for (const ch of clean) bytes(pieces.at(-1)! + ch).length > 42 ? pieces.push(ch) : (pieces[pieces.length - 1] += ch);
  return pieces.map((p) => `=?UTF-8?B?${base64(p)}?=`).join('\r\n ');
}

function mime(m: Mail) {
  const boundary = `b-${crypto.randomUUID()}`;
  // Base64 lines never start with a dot, so the message can't end the SMTP conversation early.
  const part = (type: string, body: string) =>
    [`--${boundary}`, `Content-Type: ${type}; charset=utf-8`, 'Content-Transfer-Encoding: base64', '', base64(body).replace(/.{76}/g, '$&\r\n')];
  return [
    `From: ${m.from.name} <${m.from.email}>`,
    `To: <${m.to}>`,
    `Subject: ${headerText(m.subject)}`,
    `Date: ${new Date().toUTCString().replace('GMT', '+0000')}`,
    `Message-ID: <${crypto.randomUUID()}@${m.from.email.split('@')[1]}>`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    '',
    ...part('text/plain', m.text),
    ...part('text/html', m.html),
    `--${boundary}--`,
  ].join('\r\n');
}

/** Sends one email over an encrypted connection. Throws if the server doesn't accept it. */
export async function sendSmtp({ server, user, password }: Login, m: Mail) {
  if (/[\s<>]/.test(m.to + m.from.email)) throw new SmtpError('address');
  // Only the fake mail server used in tests and local development is reached without encryption.
  const local = /^(localhost|127\.0\.0\.1):/.test(server);
  const socket = connect(server, { secureTransport: local ? 'off' : 'on', allowHalfOpen: false });
  const reader = socket.readable.getReader();
  const writer = socket.writable.getWriter();
  const decoder = new TextDecoder();
  let buffer = '';

  const expect = async (code: string) => {
    // A reply can span lines: "250-..." continues, "250 ..." ends it.
    let end: RegExpMatchArray | null;
    while (!(end = buffer.match(/^(\d{3})(?: .*)?\r?\n/m))) {
      const { value, done } = await reader.read();
      if (done) throw new SmtpError('closed');
      buffer += decoder.decode(value, { stream: true });
    }
    buffer = buffer.slice(end.index! + end[0].length);
    if (end[1] !== code) throw new SmtpError(end[1]);
  };
  const say = async (line: string, code: string) => { await writer.write(bytes(`${line}\r\n`)); await expect(code); };

  const talk = async () => {
    await expect('220');
    await say(`EHLO ${m.from.email.split('@')[1]}`, '250');
    await say(`AUTH PLAIN ${base64(`\0${user}\0${password}`)}`, '235');
    await say(`MAIL FROM:<${m.from.email}>`, '250');
    await say(`RCPT TO:<${m.to}>`, '250');
    await say('DATA', '354');
    await say(`${mime(m)}\r\n.`, '250');
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tooSlow = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new SmtpError('timeout')), TIMEOUT); });
  try {
    await Promise.race([talk(), tooSlow]);
    await writer.write(bytes('QUIT\r\n')).catch(() => {}); // already accepted: a failed goodbye doesn't matter
  } finally {
    clearTimeout(timer);
    socket.closed.catch(() => {});
    await socket.close().catch(() => {});
  }
}
