// A fake mail server for tests and local development. It speaks just enough SMTP to receive the portal's
// emails and never sends anything on. `npm run dev:portal` runs it next to the Worker and prints each email.
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { pathToFileURL } from 'node:url';

export const PASSWORD = 'fake-app-password';

function parse(raw, to) {
  const [head, ...rest] = raw.split('\r\n\r\n');
  const subject = head.match(/^Subject: (.*(?:\r\n .*)*)/m)[1]
    .replace(/\r\n /g, '').replace(/=\?UTF-8\?B\?(.*?)\?=/g, (_, b) => Buffer.from(b, 'base64').toString());
  const parts = rest.join('\r\n\r\n').split(/--b-[\w-]+/).filter((p) => p.includes('base64'));
  const body = (type) => {
    const p = parts.find((x) => x.includes(type)) ?? '';
    return Buffer.from(p.slice(p.indexOf('base64') + 6), 'base64').toString();
  };
  return { to, from: head.match(/^From: .*<(.*)>/m)[1], subject, text: body('text/plain'), html: body('text/html'), raw };
}

export async function fakeMail({ port = 0, onMail } = {}) {
  const box = [];
  const server = createServer((socket) => {
    let buffer = '', data = false, to = '', loggedIn = false;
    const reply = (s) => socket.write(`${s}\r\n`);
    socket.on('error', () => {});
    socket.on('data', (chunk) => {
      buffer += chunk;
      for (;;) {
        const end = buffer.indexOf(data ? '\r\n.\r\n' : '\r\n');
        if (end < 0) return;
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + (data ? 5 : 2));
        if (data) { data = false; const mail = parse(line, to); box.push(mail); onMail?.(mail); reply('250 ok'); }
        else if (line.startsWith('EHLO')) reply('250-fake\r\n250-AUTH PLAIN\r\n250 8BITMIME');
        else if (line.startsWith('AUTH PLAIN ')) {
          loggedIn = Buffer.from(line.slice(11), 'base64').toString().split('\0')[2] === PASSWORD;
          reply(loggedIn ? '235 ok' : '535 bad login');
        } else if (!loggedIn) reply('530 sign in first');
        else if (line.startsWith('RCPT TO:<')) { to = line.slice(9, -1); reply(to.startsWith('bounce') ? '550 no such user' : '250 ok'); }
        else if (line === 'DATA') { data = true; reply('354 go'); }
        else if (line === 'QUIT') { reply('221 bye'); socket.end(); }
        else reply('250 ok');
      }
    });
    reply('220 fake');
  });
  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
  server.unref();
  return { address: `127.0.0.1:${server.address().port}`, box, stop: () => server.close() };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { address } = await fakeMail({ onMail: (m) => console.log(`\nEmail to ${m.to}: ${m.subject}\n${m.text}\n`) });
  const vars = ['--var', `SMTP_SERVER:${address}`, '--var', `GMAIL_APP_PASSWORD:${PASSWORD}`];
  const dev = spawn(process.execPath, ['node_modules/wrangler/bin/wrangler.js', 'dev', ...vars, ...process.argv.slice(2)], { stdio: 'inherit' });
  dev.on('exit', (code) => process.exit(code ?? 0));
  for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => dev.kill(s));
}
