import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { ADMIN, start } from './harness.mjs';
import { org, person, project } from './samples.mjs';

let s;
before(async () => {
  s = await start({ registry: {
    123456789: { name: 'Sample Food Bank Inc', city: 'Oakland', state: 'CA', subsection_code: 3 },
    111111111: { name: 'Trade League', city: 'Reno', state: 'NV', subsection_code: 6 },
  } });
});
after(() => s.stop());

test('a 501(c)(3) can apply from start to finish', async () => {
  const go = await s.signIn('dana@food.example.org', 'nonprofit');
  assert.match((await go('/portal/')).text, /Get help for your nonprofit/);
  assert.match((await go('/portal/apply/nonprofit/organization', { form: org })).text, /Saved/);
  assert.match((await go('/portal/apply/nonprofit/submit', { form: {} })).text, /finish every step/);
  await go('/portal/apply/nonprofit/stakeholder', { form: person });
  await go('/portal/apply/nonprofit/project', { form: project });
  const done = await go('/portal/apply/nonprofit/submit', { form: {} });
  assert.match(done.text, /on its way to us/);
  assert.match(done.text, /Donor dashboard/);
  assert.match((await s.mails(ADMIN)).at(-1).subject, /New nonprofit application/);
  // Locked while it is being reviewed.
  assert.doesNotMatch((await go('/portal/apply/nonprofit/organization', { form: { ...org, legal_name: 'Changed' } })).text, /Changed/);
});

test('what the applicant typed is kept when something is wrong', async () => {
  const go = await s.signIn('lee@food.example.org', 'nonprofit');
  const bad = async (path, form, expected) => {
    const res = await go(`/portal/apply/nonprofit/${path}`, { form });
    assert.equal(res.status, 422);
    assert.match(res.text, expected);
    return res;
  };
  assert.match((await bad('organization', { ...org, ein: '12-34' }, /nine digits/)).html, /Sample Food Bank/);
  await bad('organization', { ...org, ein: '' }, /add your EIN/);
  await bad('organization', { ...org, website: 'javascript:alert(1)' }, /https/);
  await bad('organization', { ...org, org_type: 'school', ein: '' }, /make an exception/);
  await go('/portal/apply/nonprofit/organization', { form: { ...org, org_type: 'school', ein: '', exception_reason: 'We run a free tutoring center.' } });
  await bad('stakeholder', { ...person, has_authority: '' }, /tick the box/);
  await bad('project', { ...project, end_date: project.start_date }, /after the start/);
  await bad('project', { ...project, type: 'hack' }, /every required/);
});

test('text is escaped', async () => {
  const go = await s.signIn('xss@food.example.org', 'nonprofit');
  const res = await go('/portal/apply/nonprofit/organization', { form: { ...org, legal_name: '"><script>alert(1)</script>' } });
  assert.doesNotMatch(res.main, /<script>alert/);
});

test('only nonprofits can use this form', async () => {
  const go = await s.signIn('kid@example.org', 'student');
  assert.equal((await go('/portal/apply/nonprofit/organization', { form: org })).status, 404);
  assert.match((await s.visitor()('/portal/apply/nonprofit/organization', { form: org })).text, /Email me a link/);
});
