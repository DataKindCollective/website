import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { start } from './harness.mjs';
import { journeys } from './journeys.mjs';
import { adult, career, project, teen } from './samples.mjs';

let s, j;
before(async () => { s = await start({ registry: { 123456789: { name: 'SAMPLE FOOD BANK INC', city: 'Oakland', state: 'CA', subsection_code: 3 } } }); j = await journeys(s); });
after(() => s.stop());

test('only admins can open the admin pages', async () => {
  const kid = await s.signIn('nosy@example.org', 'student');
  for (const path of ['', 'activity', 'applications', 'projects', 'people/1', 'documents/1', 'projects/1']) {
    assert.equal((await kid(`/portal/admin/${path}`)).status, 404, path);
    assert.match((await s.visitor()(`/portal/admin/${path}`)).text, /Email me a link/, path);
  }
  assert.equal((await kid('/portal/admin/people/1/decide', { form: { decision: 'approved' } })).status, 404);
});

test('a nonprofit is approved only after every check, then its project opens', async () => {
  const n = await j.nonprofit('Nora Example', 'Volunteer finder', { approve: false });
  assert.match((await j.admin(`/portal/admin/people/${n.id}`)).text, /IRS record: SAMPLE FOOD BANK INC, Oakland, CA/);
  assert.match((await j.move(n.projectId, 'open')).text, /Approve the nonprofit first/);
  assert.match((await j.decide(n.id, 'approved')).text, /Confirm the organization/);
  for (const k of ['kyb', 'stakeholder', 'call']) await j.check(n.id, k);
  assert.match((await j.decide(n.id, 'approved')).text, /Approved on/);
  assert.match((await s.mails(n.email)).at(-1).subject, /Welcome/);
  assert.match((await j.move(n.projectId, 'open')).text, /Building the team/);
});

test('an organization that is not a 501(c)(3) needs a recorded exception', async () => {
  const n = await j.nonprofit('Chris Example', 'School site', { approve: false, details: { org_type: 'school', ein: '', exception_reason: 'Free tutoring.' } });
  assert.match((await j.check(n.id, 'kyb')).text, /Add a note/);
  assert.match((await j.check(n.id, 'kyb', 'passed', 'Public school, verified.')).text, /Public school, verified/);
});

test('asking for more information reopens the application', async () => {
  const st = await j.student('Quinn Example', adult, { approve: false });
  assert.match((await j.decide(st.id, 'needs_info')).text, /Tell them what you need/);
  await j.decide(st.id, 'needs_info', 'Please list your skills.');
  assert.match((await st.go('/portal/')).text, /Please list your skills/);
  assert.match((await st.go('/portal/apply/student/submit', { form: {} })).text, /on its way/);
});

test('a teen cannot be approved without parent consent, and a school document is deleted once checked', async () => {
  const st = await j.student('Teddy Example', teen, { approve: false });
  let html = (await j.admin(`/portal/admin/people/${st.id}`)).main;
  const docs = [...html.matchAll(/documents\/(\d+)/g)].map((m) => m[1]);
  assert.equal(docs.length, 2);
  const file = await j.admin(`/portal/admin/documents/${docs[0]}`, { raw: true });
  assert.equal(file.headers.get('content-type'), 'application/pdf');
  assert.equal((await file.arrayBuffer()).byteLength, 2009);
  await j.check(st.id, 'school');
  assert.equal((await j.admin(`/portal/admin/documents/${docs[0]}`)).status, 404);
  assert.match((await j.decide(st.id, 'approved')).text, /Confirm the parent consent/);
  await j.check(st.id, 'parent');
  assert.match((await j.decide(st.id, 'approved')).text, /Approved on/);
});

test('matching follows the relationship rules', async () => {
  const a = await j.nonprofit('Ann Example', 'Project A'), b = await j.nonprofit('Bob Example', 'Project B');
  const vol = await j.student('Val Example'), kid = await j.student('Kit Example', teen);
  const plain = await j.mentor('Pim Example', { capacity: '1' }), safe = await j.mentor('Sky Example', { screened: true });
  assert.match((await j.add(a.projectId, vol)).text, /Open the project/);
  await j.move(a.projectId, 'open'); await j.move(b.projectId, 'open');

  // A project needs both a volunteer and a mentor.
  await j.add(a.projectId, vol);
  assert.match((await j.move(a.projectId, 'active')).text, /one volunteer and one mentor/);
  await j.add(a.projectId, plain);
  assert.match((await j.move(a.projectId, 'active')).text, /In progress/);
  assert.match((await s.mails(vol.email)).at(-1).text, /has started/);

  // One project per volunteer, unless there is a recorded exception.
  assert.match((await j.add(b.projectId, vol)).text, /one at a time/);
  assert.match((await j.add(b.projectId, vol, 'Only person who knows SQL')).text, /Only person who knows SQL/);
  assert.match((await j.add(b.projectId, vol, 'again')).text, /already on this project/);

  // Mentors can be on several projects, up to what they offered.
  assert.match((await j.add(b.projectId, plain)).text, /offered to take 1/);
  await j.add(a.projectId, safe);
  assert.doesNotMatch((await j.add(b.projectId, safe)).text, /offered to take/);

  // High schoolers only join teams whose mentors are all screened.
  assert.match((await j.add(a.projectId, kid)).text, /Finish safety screening for Pim Example/);
  await j.add(b.projectId, kid);
  assert.match((await j.add(b.projectId, plain, 'extra')).text, /Finish safety screening for Pim Example/);

  // Losing screening takes a mentor off teams with a high schooler, and only those.
  assert.match((await j.check(safe.id, 'background', 'failed')).text, /taken off teams/);
  assert.doesNotMatch((await j.admin(`/portal/admin/projects/${b.projectId}`)).main.match(/id="team"[\s\S]*?<\/table>/)[0], /Sky Example/);
  assert.match((await j.admin(`/portal/admin/projects/${a.projectId}`)).main.match(/id="team"[\s\S]*?<\/table>/)[0], /Sky Example/);

  // Finishing frees the volunteer.
  await j.move(a.projectId, 'review');
  assert.match((await j.move(a.projectId, 'completed')).text, /Complete/);
  assert.match((await j.move(a.projectId, 'active')).text, /can't move/);
});

test('scope can be edited, and unapproved people cannot be added', async () => {
  const n = await j.nonprofit('Eve Example', 'Editable'), st = await j.student('Uma Example', adult, { approve: false });
  await j.move(n.projectId, 'open');
  assert.match((await j.add(n.projectId, st)).text, /approved volunteer or mentor/);
  const edit = (form) => j.admin(`/portal/admin/projects/${n.projectId}/edit`, { form: { ...project, ...form } });
  assert.match((await edit({ title: 'New name', workspace_url: 'https://chat.example.org' })).text, /New name/);
  assert.match((await edit({ workspace_url: 'javascript:alert(1)' })).text, /starting with https/);
});

test('a person can be deleted, with or without project history', async () => {
  const fresh = await j.student('Fay Example'), vet = await j.student('Vic Example'), n = await j.nonprofit('Hal Example', 'History');
  await j.move(n.projectId, 'open'); await j.add(n.projectId, vet);
  const del = (id, form = { confirm: 'yes' }) => j.admin(`/portal/admin/people/${id}/delete`, { form });
  assert.match((await del(fresh.id, {})).text, /Tick the box/);
  assert.match((await del(fresh.id)).text, /information is deleted/);
  assert.equal((await j.admin(`/portal/admin/people/${fresh.id}`)).status, 404);
  assert.match((await del(vet.id)).text, /information is deleted/);
  const left = await j.admin(`/portal/admin/people/${vet.id}`);
  assert.match(left.text, /Former member/);
  assert.doesNotMatch(left.text, /Vic|vicexample/);
  assert.match((await del(n.id)).text, /Finish or decline their open projects/);
  assert.match((await vet.go('/portal/')).text, /Email me a link/, 'signed out');
});

test('every listed admin lands on the admin page and sees people, projects and activity', async () => {
  const many = await start({ admin: 'one@example.org, Two@example.org,three@example.org' });
  try {
    for (const email of ['one@example.org', 'two@example.org', 'three@example.org']) {
      const go = await many.signIn(email);
      const home = await go('/portal/');
      assert.equal(home.path, '/portal/admin');
      assert.match(home.text, /Admin Applications People Projects Activity/);
      for (const path of ['applications?show=all', 'projects', 'activity']) assert.equal((await go(`/portal/admin/${path}`)).status, 200, path);
    }
  } finally { await many.stop(); }
  assert.match((await j.admin('/portal/admin/activity')).text, /admin@example\.org/);
});

test('volunteers who are not in school are checked, and kept apart from minors until screened', async () => {
  const waiting = await j.student('Rae Example', career, { approve: false });
  assert.match((await j.decide(waiting.id, 'approved')).text, /Confirm their identity/);
  assert.equal((await j.check(waiting.id, 'school')).status, 404);

  const a = await j.nonprofit('Ida Example', 'Team A'), b = await j.nonprofit('Ike Example', 'Team B');
  await j.move(a.projectId, 'open'); await j.move(b.projectId, 'open');
  const back = await j.student('Bea Example', career), kid = await j.student('Kai Example', teen), kid2 = await j.student('Kim Example', teen);
  await j.add(a.projectId, kid);
  assert.match((await j.add(a.projectId, back)).text, /Finish safety screening for Bea Example/, 'adult joining a teen');
  await j.add(b.projectId, back);
  assert.match((await j.add(b.projectId, kid2)).text, /Finish safety screening for Bea Example/, 'teen joining an adult');
  await j.check(back.id, 'background'); await j.check(back.id, 'training');
  assert.match((await j.add(b.projectId, kid2)).main, />Kim Example<\/a>/);
  assert.match((await j.check(back.id, 'background', 'failed')).text, /taken off teams/);
  assert.doesNotMatch((await j.admin(`/portal/admin/projects/${b.projectId}`)).main.match(/id="team"[\s\S]*?<\/table>/)[0], /Bea Example/);
});
