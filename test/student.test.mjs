import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { start } from './harness.mjs';
import { adult, career, pdf, teen } from './samples.mjs';

let s;
before(async () => { s = await start(); });
after(() => s.stop());
const base = '/portal/apply/student';
const open = async (email) => { const l = s.linkIn((await s.mails(email)).at(-1)); return l.pathname; };

test('a high schooler needs both the school and a parent', async () => {
  const go = await s.signIn('riley@example.org', 'student');
  assert.match((await go(`${base}/profile`, { form: teen })).text, /You are under 18/);
  assert.match((await go(`${base}/submit`, { form: {} })).text, /finish every step/);

  assert.match((await go(`${base}/school/invite`, { form: { contact_name: 'Pat Counselor', contact_email: 'pat@school.example.org' } })).text, /We emailed Pat Counselor/);
  const school = await open('pat@school.example.org');
  const visitor = s.visitor();
  assert.match((await visitor(school)).text, /school approves of Riley Example volunteering/);
  assert.equal((await visitor(school, { form: { signed_name: 'Pat Counselor', agree: 'yes' } })).status, 422);
  assert.match((await visitor(school, { form: { signed_name: 'Pat Counselor', signed_title: 'Counselor', agree: 'yes' } })).text, /Your answer is recorded/);
  assert.match((await go('/portal/apply')).text, /Pat Counselor has signed/);
  assert.match((await go(`${base}/submit`, { form: {} })).text, /finish every step/, 'parent consent is still missing');

  await go(`${base}/parent/invite`, { form: { contact_name: 'Jo Example', contact_email: 'jo@example.org' } });
  // They can send the application while the parent has yet to sign.
  assert.match((await go(`${base}/submit`, { form: {} })).text, /on its way to us/);
  const parent = await open('jo@example.org');
  assert.match((await s.visitor()(parent)).text, /parent or legal guardian of Riley Example/);
  await s.visitor()(parent, { form: { signed_name: 'Jo Example', agree: 'yes' } });
  assert.match((await go('/portal/apply')).text, /Jo Example has signed/);
  assert.match((await s.mails('riley@example.org')).at(-1).subject, /parent or guardian has signed/);
});

test('an adult college student only proves enrollment', async () => {
  const go = await s.signIn('avery@example.org', 'student');
  const res = await go(`${base}/profile`, { form: adult });
  assert.doesNotMatch(res.text, /Parent consent/);
  await go(`${base}/school/invite`, { form: { contact_name: 'Dr. Lee', contact_email: 'lee@college.example.org' } });
  assert.doesNotMatch((await s.visitor()(await open('lee@college.example.org'))).text, /approves/);
  assert.match((await go(`${base}/school/upload`, { form: { file: pdf('schedule.pdf', 3_000_000) } })).text, /We received schedule.pdf/);
  assert.match((await go(`${base}/submit`, { form: {} })).text, /on its way to us/);
});

test('a parent can say no', async () => {
  const go = await s.signIn('no@example.org', 'student');
  await go(`${base}/profile`, { form: teen });
  await go(`${base}/parent/invite`, { form: { contact_name: 'Jo', contact_email: 'nojo@example.org' } });
  const link = await open('nojo@example.org');
  assert.match((await s.visitor()(`${link}/decline`, { form: {} })).text, /did not confirm/);
  assert.match((await s.visitor()(link, { form: { signed_name: 'Jo', agree: 'yes' } })).text, /did not confirm/, 'the answer cannot be changed with the old link');
  assert.match((await go('/portal/apply')).text, /can't confirm this/);
});

test('changing the school or birth date cancels earlier signatures, and old links stop working', async () => {
  const go = await s.signIn('move@example.org', 'student');
  await go(`${base}/profile`, { form: teen });
  await go(`${base}/school/invite`, { form: { contact_name: 'A', contact_email: 'first@school.example.org' } });
  const first = await open('first@school.example.org');
  await go(`${base}/school/invite`, { form: { contact_name: 'B', contact_email: 'second@school.example.org' } });
  assert.equal((await s.visitor()(first)).status, 410);
  const second = await open('second@school.example.org');
  await go(`${base}/profile`, { form: { ...teen, school: 'Another High School' } });
  assert.equal((await s.visitor()(second)).status, 410);
});

test('students cannot sign for themselves, and uploads are checked', async () => {
  const go = await s.signIn('sly@example.org', 'student');
  await go(`${base}/profile`, { form: teen });
  assert.match((await go(`${base}/parent/invite`, { form: { contact_name: 'Me', contact_email: 'SLY@example.org' } })).text, /not yours/);
  await go(`${base}/school/invite`, { form: { contact_name: 'P', contact_email: 'p@example.org' } });
  assert.match((await go(`${base}/parent/invite`, { form: { contact_name: 'P', contact_email: 'p@example.org' } })).text, /different email/);
  assert.match((await go(`${base}/parent/upload`, { form: { file: new File(['<html>'], 'fake.pdf') } })).text, /PDF, JPG or PNG/);
  assert.match((await go(`${base}/parent/upload`, { form: { file: pdf('big.pdf', 5_500_000) } })).text, /under 5 MB/);
  assert.equal((await go(`${base}/parent/upload`, { form: { file: pdf('huge.pdf', 7_000_000) } })).status, 413);
});

test('children under 13 are turned away and nothing is kept', async () => {
  const go = await s.signIn('young@example.org', 'student');
  assert.match((await go(`${base}/profile`, { form: { ...teen, birth_date: `${new Date().getFullYear() - 10}-01-01` } })).text, /at least 13/);
  assert.match((await go('/portal/')).text, /Email me a link/);
  await s.visitor()('/portal/signin', { form: { email: 'young@example.org' } });
  assert.equal((await s.mails('young@example.org')).length, 1, 'the account is gone');
});

test('someone returning to work needs no school form, and must be 18', async () => {
  const go = await s.signIn('robin@example.org', 'student');
  const year = new Date().getFullYear();
  assert.match((await go(`${base}/profile`, { form: { ...career, birth_date: `${year - 16}-01-01` } })).text, /choose your school grade/);
  assert.match((await go(`${base}/profile`, { form: { ...career, linkedin: 'https://notlinkedin.com/in/x' } })).text, /LinkedIn/);
  assert.match((await go(`${base}/profile`, { form: { ...adult, school: '' } })).text, /enter your school/);
  const saved = await go(`${base}/profile`, { form: career });
  assert.doesNotMatch(saved.text, /School form|Parent consent/);
  await go(`${base}/school/invite`, { form: { contact_name: 'X', contact_email: 'x@school.example.org' } });
  assert.equal((await s.mails('x@school.example.org')).length, 0);
  assert.match((await go(`${base}/submit`, { form: {} })).text, /on its way to us/);
});
