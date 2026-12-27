import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { start } from './harness.mjs';
import { journeys } from './journeys.mjs';
import { adult, day, project } from './samples.mjs';

let s, j;
before(async () => { s = await start(); j = await journeys(s); });
after(() => s.stop());
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format();

test('a project from kickoff to acceptance, seen from all four dashboards', async () => {
  const n = await j.nonprofit('Nell Example', 'Donor site'), v = await j.student('Vera Example'), m = await j.mentor('Max Example');
  assert.match((await v.go('/portal/')).text, /looking for a project/);
  assert.match((await m.go('/portal/')).text, /looking for a team/);
  assert.match((await j.admin('/portal/')).text, /Donor site: new project request/);
  await j.move(n.projectId, 'open');
  assert.match((await j.admin('/portal/')).text, /Donor site: needs a mentor and volunteers/);
  await j.add(n.projectId, v); await j.add(n.projectId, m);
  const url = `/portal/projects/${n.projectId}`;
  assert.equal((await v.go(`${url}/hours`, { form: { work_date: today(), hours: '1' } })).status, 404, 'not before it starts');
  await j.move(n.projectId, 'active');
  assert.match((await j.admin('/portal/')).text, /Donor site: has no milestones/);

  // The mentor plans. Volunteers and the nonprofit can't.
  const milestone = (go, form) => go(`${url}/milestones`, { form });
  assert.equal((await milestone(v.go, { title: 'x', due_date: day(5) })).status, 404);
  assert.equal((await milestone(n.go, { title: 'x', due_date: day(5) })).status, 404);
  assert.match((await milestone(m.go, { title: 'Too late', due_date: day(400) })).text, /Pick a due date/);
  await milestone(m.go, { title: 'Wireframes', due_date: day(-3) });
  await milestone(m.go, { title: 'Launch', due_date: day(5) });
  assert.match((await j.admin('/portal/')).text, /Donor site: falling behind/);

  // The volunteer finishes one of two milestones: 50%, and no longer overdue.
  const ids = [...(await v.go(url)).main.matchAll(/milestones\/(\d+)"/g)].map((x) => x[1]);
  assert.equal(ids.length, 2);
  assert.match((await v.go(`${url}/milestones/${ids[0]}`, { form: { status: 'done' } })).text, /50%.*1 of 2 milestones done, 3[23]% of the time used/);
  assert.match((await m.go('/portal/')).text, /On track/);

  // Hours add up everywhere.
  const log = (go, hours, date = today()) => go(`${url}/hours`, { form: { work_date: date, hours, note: 'Pages' } });
  await log(v.go, '2.5'); await log(m.go, '1');
  for (const bad of [['0'], ['1.1'], ['17'], ['14'], ['1', day(3)], ['1', day(-90)]]) assert.equal((await log(v.go, ...bad)).status, 422, bad.join());
  assert.equal((await log(n.go, '1')).status, 404);
  assert.match((await v.go('/portal/')).text, /Your hours 2.5 All time/);
  assert.match((await m.go('/portal/')).text, /Your projects 1 of 2 .*Volunteers you guide 1 Your hours this month 1 You offered 6/);
  assert.match((await n.go('/portal/')).text, /Hours given to you 3.5 .*Milestones done 1 of 2/);
  assert.match((await j.admin('/portal/')).text, /Hours this month 3.5/);

  // People can delete their own hours only.
  const entry = (await v.go(url)).main.match(/hours\/(\d+)\/delete/)[1];
  await m.go(`${url}/hours/${entry}/delete`, { form: {} });
  assert.match((await v.go('/portal/')).text, /Your hours 2.5/);

  // Hand over, send back, hand over again, accept.
  await v.go(`${url}/milestones/${ids[1]}`, { form: { status: 'done' } });
  assert.equal((await v.go(`${url}/review`, { form: {} })).status, 404, 'volunteers cannot hand over');
  assert.equal((await m.go(`${url}/accept`, { form: {} })).status, 404, 'mentors cannot accept');
  await m.go(`${url}/review`, { form: {} });
  assert.match((await n.go('/portal/')).text, /Donor site is ready/);
  assert.equal((await n.go(`${url}/return`, { form: { note: '' } })).status, 422);
  await n.go(`${url}/return`, { form: { note: 'Please fix the logo' } });
  assert.match((await v.go(url)).text, /Please fix the logo/);
  await m.go(`${url}/review`, { form: {} });
  assert.match((await n.go(`${url}/accept`, { form: {} })).text, /Complete/);
  assert.match((await v.go('/portal/')).text, /Projects finished 1/);
  assert.match((await v.go(url)).text, /Complete/, 'the team can still look back');
  assert.equal((await log(v.go, '1')).status, 404);
  assert.match((await s.mails(v.email)).at(-1).text, /is complete/);
});

test('people only see their own projects, and team pages hide private details', async () => {
  const n = await j.nonprofit('Pat Example', 'Private one'), other = await j.nonprofit('Rob Example', 'Other');
  const v = await j.student('Zoe Lastname'), outsider = await j.student('Out Sider'), m = await j.mentor('Moe Example');
  await j.move(n.projectId, 'open'); await j.add(n.projectId, v); await j.add(n.projectId, m);
  const url = `/portal/projects/${n.projectId}`;
  for (const go of [outsider.go, other.go]) assert.equal((await go(url)).status, 404);
  assert.match((await s.visitor()(url)).text, /Email me a link/);
  for (const go of [n.go, m.go]) {
    const { main, text } = await go(url);
    assert.match(text, /Zoe L\., volunteer/);
    assert.doesNotMatch(main, /Lastname|zoelastname@|Example College/);
  }
  await j.decide(v.id, 'declined');
  assert.match((await v.go(url)).text, /can't take this application forward/, 'access ends with participation');
});

test('an approved nonprofit can ask for another project', async () => {
  const n = await j.nonprofit('Gil Example', 'First');
  assert.equal((await n.go('/portal/projects/new', { form: { ...project, title: '' } })).status, 422);
  assert.match((await n.go('/portal/projects/new', { form: { ...project, title: 'Second' } })).text, /Your request is with us.*Second/);
  const st = await j.student('Ned Example', adult);
  assert.equal((await st.go('/portal/projects/new')).status, 404);
});
