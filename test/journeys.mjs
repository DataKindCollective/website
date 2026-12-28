// Shortcuts that take people through onboarding, so tests can start from an approved team.
import { mentor, org, pdf, person, project, teen, adult, career } from './samples.mjs';
import { ADMIN } from './harness.mjs';

export async function journeys(s) {
  const admin = await s.signIn(ADMIN);
  const idOf = async (name, show = 'all') => {
    const html = (await admin(`/portal/admin/applications?show=${show}`)).main;
    return Number(html.match(new RegExp(`people/(\\d+)">${name}<`))?.[1]);
  };
  const check = (id, kind, result = 'passed', note = '') => admin(`/portal/admin/people/${id}/check/${kind}`, { form: { result, note } });
  const decide = (id, decision, note = '') => admin(`/portal/admin/people/${id}/decide`, { form: { decision, note } });
  const base = '/portal/apply';

  async function student(name, sample = adult, { approve = true } = {}) {
    const email = `${name.toLowerCase().replace(/\W/g, '')}@example.org`;
    const go = await s.signIn(email, 'student');
    await go(`${base}/student/profile`, { form: { ...sample, name } });
    if (sample !== career) await go(`${base}/student/school/upload`, { form: { file: pdf() } });
    if (sample === teen) await go(`${base}/student/parent/upload`, { form: { file: pdf('consent.pdf') } });
    await go(`${base}/student/submit`, { form: {} });
    const id = await idOf(name);
    if (approve) {
      for (const kind of sample === career ? ['identity', 'call'] : ['school']) await check(id, kind);
      if (sample === teen) await check(id, 'parent');
      await decide(id, 'approved');
    }
    return { go, id, email, name };
  }
  async function mentorNamed(name, { screened = false, capacity = '2' } = {}) {
    const email = `${name.toLowerCase().replace(/\W/g, '')}@example.org`;
    const go = await s.signIn(email, 'mentor');
    await go(`${base}/mentor/profile`, { form: { ...mentor, name, capacity } });
    await go(`${base}/mentor/conduct`, { form: { agree: 'yes' } });
    await go(`${base}/mentor/submit`, { form: {} });
    const id = await idOf(name);
    for (const kind of ['identity', 'call', ...(screened ? ['background', 'training'] : [])]) await check(id, kind);
    await decide(id, 'approved');
    return { go, id, email, name };
  }
  async function nonprofit(name, title, { approve = true, details = {} } = {}) {
    const email = `${name.toLowerCase().replace(/\W/g, '')}@example.org`;
    const go = await s.signIn(email, 'nonprofit');
    await go(`${base}/nonprofit/organization`, { form: { ...org, ...details } });
    await go(`${base}/nonprofit/stakeholder`, { form: { ...person, name } });
    await go(`${base}/nonprofit/project`, { form: { ...project, title } });
    await go(`${base}/nonprofit/submit`, { form: {} });
    const id = await idOf(name);
    if (approve) {
      for (const kind of ['kyb', 'stakeholder', 'call']) await check(id, kind);
      await decide(id, 'approved');
    }
    const projectId = Number((await admin('/portal/admin/projects')).main.match(new RegExp(`projects/(\\d+)">${title}<`))?.[1]);
    return { go, id, email, name, projectId };
  }
  const move = (projectId, to, note = '') => admin(`/portal/admin/projects/${projectId}/move`, { form: { to, note } });
  const add = (projectId, who, exception = '') => admin(`/portal/admin/projects/${projectId}/add`, { form: { user_id: String(who.id), exception } });
  return { admin, idOf, check, decide, student, mentor: mentorNamed, nonprofit, move, add };
}
