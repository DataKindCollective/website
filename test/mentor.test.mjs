import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { ADMIN, start } from './harness.mjs';
import { mentor } from './samples.mjs';

let s;
before(async () => { s = await start(); });
after(() => s.stop());
const base = '/portal/apply/mentor';

test('a mentor can apply from start to finish', async () => {
  const go = await s.signIn('morgan@example.org', 'mentor');
  assert.match((await go('/portal/')).text, /Become a mentor/);
  await go(`${base}/profile`, { form: mentor });
  assert.match((await go(`${base}/submit`, { form: {} })).text, /finish every step/, 'the code of conduct comes first');
  assert.equal((await go(`${base}/conduct`, { form: {} })).status, 422);
  assert.match((await go(`${base}/conduct`, { form: { agree: 'yes' } })).text, /You agreed to this/);
  const done = await go(`${base}/submit`, { form: {} });
  assert.match(done.text, /on its way to us/);
  assert.match(done.text, /Data engineer at Example Co. Up to 2 projects/);
  assert.match((await s.mails(ADMIN)).at(-1).subject, /New mentor application/);
  await go(`${base}/profile`, { form: { ...mentor, company: 'Changed' } });
  assert.doesNotMatch((await go('/portal/apply')).text, /Changed/, 'locked during review');
});

test('mentor details are checked', async () => {
  const go = await s.signIn('sam@example.org', 'mentor');
  for (const bad of [{ linkedin: 'https://notlinkedin.com/in/x' }, { capacity: '0' }, { capacity: '11' }, { hours_per_month: '1.5' }, { company: '' }]) {
    const res = await go(`${base}/profile`, { form: { ...mentor, ...bad } });
    assert.equal(res.status, 422, JSON.stringify(bad));
    assert.match(res.html, /Morgan Example/);
  }
});
