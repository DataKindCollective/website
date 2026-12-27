import assert from 'node:assert/strict';
import { test } from 'node:test';
import { start } from './harness.mjs';
import { teen } from './samples.mjs';

test('emails arrive whole, from our address, with names in any alphabet', async () => {
  const s = await start();
  try {
    const go = await s.signIn('student@example.org', 'student');
    const name = 'Zoë Nguyễn-Martínez सिंह 🎓 Example';
    await go('/portal/apply/student/profile', { form: { ...teen, name } });
    await go('/portal/apply/student/parent/invite', { form: { contact_name: 'Pat Example', contact_email: 'parent@example.org' } });
    const mail = (await s.mails('parent@example.org')).at(-1);
    assert.equal(mail.from, 'hello@datakindcollective.com');
    assert.equal(mail.subject, `${name} needs your permission to volunteer`);
    assert.ok(mail.text.includes(name) && mail.html.includes(name));
    assert.ok(mail.raw.split('\r\n').every((line) => line.length <= 100 && /^[\x20-\x7e]*$/.test(line)));
  } finally { await s.stop(); }
});

test('a refused app password is reported on the page', async () => {
  const s = await start({ password: 'wrong' });
  try {
    const res = await s.visitor()('/portal/signin', { form: { email: 'student@example.org', as: 'student' } });
    assert.match(res.text, /couldn't send/);
    assert.equal((await s.mails()).length, 0);
  } finally { await s.stop(); }
});
