import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { ADMIN, start } from './harness.mjs';

let s;
before(async () => { s = await start(); });
after(() => s.stop());

test('the portal stays closed until an admin is set, and without a database', async () => {
  for (const options of [{ admin: '' }, { database: false }, { password: '' }]) {
    const closed = await start(options);
    try {
      const go = closed.visitor();
      for (const path of ['/portal/', '/portal/start?as=student']) assert.match((await go(path)).text, /opens soon/);
      assert.match((await go('/portal/signin', { form: { email: 'a@example.org', as: 'student' } })).text, /opens soon/);
      assert.equal((await closed.mails()).length, 0);
    } finally { await closed.stop(); }
  }
});

test('pages outside the portal are served as static files', async () => {
  assert.equal((await s.visitor()('/about/')).main, 'asset');
});

test('someone new can sign up, sign out and sign back in', async () => {
  const go = await s.signIn('sam@example.org', 'student');
  assert.match((await go('/portal/')).text, /sam@example.org/);
  assert.match((await go('/portal/signout', { form: {} })).text, /signed out/);
  assert.match((await go('/portal/')).text, /Email me a link/);
  assert.equal((await (await s.signIn('sam@example.org'))('/portal/')).status, 200);
});

test('a sign-in link works once, and opening it does not use it up', async () => {
  const go = s.visitor();
  await go('/portal/signin', { form: { email: 'once@example.org', as: 'mentor' } });
  const link = s.linkIn((await s.mails('once@example.org'))[0]);
  await go(link.pathname + link.search);
  await go(link.pathname + link.search);
  const form = { token: link.searchParams.get('token') };
  assert.equal((await go('/portal/verify', { form })).status, 200);
  assert.equal((await s.visitor()('/portal/verify', { form })).status, 410);
});

test('unknown emails get the same page but no email', async () => {
  const res = await s.visitor()('/portal/signin', { form: { email: 'nobody@example.org' } });
  assert.match(res.text, /Check your email/);
  assert.equal((await s.mails('nobody@example.org')).length, 0);
});

test('nobody can sign up as an admin', async () => {
  const go = s.visitor();
  await go('/portal/signin', { form: { email: 'evil@example.org', as: 'admin' } });
  assert.equal((await s.mails('evil@example.org')).length, 0);
  assert.match((await (await s.signIn(ADMIN))('/portal/')).text, /Applications/);
});

test('bad emails, failed sends and floods are reported', async () => {
  const go = s.visitor();
  assert.equal((await go('/portal/signin', { form: { email: 'nope', as: 'student' } })).status, 422);
  assert.match((await go('/portal/signin', { form: { email: 'bounce@example.org', as: 'student' } })).text, /couldn't send/);
  for (let i = 0; i < 8; i++) await go('/portal/signin', { form: { email: 'flood@example.org', as: 'student' } });
  assert.equal((await s.mails('flood@example.org')).length, 6);
});

test('forms sent from another website are refused', async () => {
  const res = await s.visitor()('/portal/signin', { form: { email: 'x@example.org', as: 'student' }, origin: 'https://evil.example' });
  assert.equal(res.status, 403);
});
