import { Hono } from 'hono';
import { SubmitPanel, StatusBanner, Steps, submitApplication, type Step } from './apply.tsx';
import { only } from './auth.tsx';
import { canEdit, getChecks } from './checks.ts';
import type { Db, User } from './db.ts';
import { has, label, orgSizes, orgTypes } from './options.ts';
import { ProjectFields, readProject, saveProject, type Project } from './projects.tsx';
import { formatEin, lookUpEin } from './registry.ts';
import { Check, Field, page, Submit, type App, type Ctx, type Values } from './ui.tsx';
import { isHttpUrl, reader, showDate } from './util.ts';

export interface Org {
  id: number; legal_name: string; org_type: string; ein: string; website: string; city: string; state: string; mission: string;
  size: string; exception_reason: string; registry_status: string; registry_detail: string; registry_checked_at: number | null;
  title: string; phone: string; has_authority: number;
}
/** The nonprofit a stakeholder represents, with their own title and phone. */
export const orgOf = (db: Db, userId: number) =>
  db.one<Org>('SELECT o.*, p.title, p.phone, p.has_authority FROM nonprofit_profiles p JOIN organizations o ON o.id = p.org_id WHERE p.user_id = ?', userId);
const firstProject = (db: Db, userId: number) => db.one<Project>('SELECT * FROM projects WHERE stakeholder_id = ? ORDER BY id LIMIT 1', userId);

function progress(db: Db, user: User) {
  const org = orgOf(db, user.id);
  const project = firstProject(db, user.id);
  const checks = getChecks(db, user.id);
  const you = Boolean(org?.has_authority);
  const ready = Boolean(org && you && project);
  const steps: Step[] = [
    { id: 'organization', title: 'Your organization', state: org ? 'done' : 'todo', text: 'Who you are and what you do.' },
    { id: 'stakeholder', title: 'You, the stakeholder', state: you ? 'done' : 'todo', text: 'The person our team works with.' },
    { id: 'project', title: 'Your project', state: project ? 'done' : 'todo', text: 'What you need help with.' },
    { id: 'submit', title: 'Review and call', state: checks.call?.status === 'passed' ? 'done' : user.status === 'submitted' ? 'waiting' : 'todo', text: 'We check your details, then agree the scope with you on a call.' },
  ];
  return { org, project, steps, ready };
}

export function applyPage(c: Ctx, { error, form, values }: { error?: string; form?: string; values?: Values } = {}) {
  const user = c.get('user')!;
  const { org, project, steps, ready } = progress(c.get('db'), user);
  const open = canEdit(user);
  const val = (name: string, saved?: object): Values => (form === name ? values! : { ...saved });
  return page(c, { title: 'Your application', error, status: error ? 422 : 200 }, <>
    <h1>Get help for your nonprofit</h1>
    <StatusBanner user={user} />
    <Steps steps={steps} />

    <section class="panel" id="organization">
      <h2>Your organization</h2>
      {open ? (
        <form class="stack" method="post" action="/portal/apply/nonprofit/organization">
          <Field name="legal_name" label="Legal name" required autocomplete="organization" values={val('org', org)} />
          <Field name="org_type" label="Type of organization" type="select" required options={orgTypes} values={val('org', org)} />
          <Field name="ein" label="EIN" values={val('org', org)} max={12} hint="Nine digits, like 12-3456789. Required for 501(c)(3) nonprofits." />
          <Field name="exception_reason" label="Why should we make an exception?" type="textarea" rows={3} max={1000} values={val('org', org)}
            hint="Only if you're not a 501(c)(3). We mostly work with registered nonprofits, and look at other groups one by one." />
          <Field name="website" label="Website" type="url" autocomplete="url" values={val('org', org)} hint="Paste the full link, starting with https://" />
          <div class="row">
            <Field name="city" label="City" required values={val('org', org)} autocomplete="address-level2" />
            <Field name="state" label="State" required values={val('org', org)} max={40} autocomplete="address-level1" />
          </div>
          <Field name="mission" label="Mission" type="textarea" rows={3} max={1000} required values={val('org', org)} />
          <Field name="size" label="Size" type="select" required options={orgSizes} values={val('org', org)} />
          <Submit>Save organization</Submit>
        </form>
      ) : org && <dl class="facts-list">
        <div><dt>Name</dt><dd>{org.legal_name}</dd></div><div><dt>Type</dt><dd>{label(orgTypes, org.org_type)}</dd></div>
        <div><dt>EIN</dt><dd>{org.ein || 'Not given'}</dd></div><div><dt>Location</dt><dd>{org.city}, {org.state}</dd></div>
      </dl>}
    </section>

    <section class="panel" id="stakeholder">
      <h2>You, the stakeholder</h2>
      {!open ? org && <p>{user.name}, {org.title}</p>
        : !org ? <p>Save your organization first.</p> : (
          <form class="stack" method="post" action="/portal/apply/nonprofit/stakeholder">
            <p>The stakeholder sets the goal, answers the team's questions and accepts the finished work.</p>
            <Field name="name" label="Your full name" required autocomplete="name" values={val('person', { name: user.name })} />
            <Field name="title" id="person-title" label="Your role there" required autocomplete="organization-title" values={val('person', org)} />
            <Field name="phone" label="Organization's phone number" type="tel" required max={30} autocomplete="tel" values={val('person', org)} hint="A number published on your website is best. We may call it to confirm your role." />
            <Check name="has_authority" checked={Boolean(org.has_authority)} label="I work for this organization and can speak for it on this project." />
            <Submit>Save my details</Submit>
          </form>
        )}
    </section>

    <section class="panel" id="project">
      <h2>Your project</h2>
      {!open ? project && <><h3>{project.title}</h3><p>{project.objective}</p><p>{showDate(project.start_date)} to {showDate(project.end_date)}</p></>
        : !org ? <p>Save your organization first.</p> : (
          <form class="stack" method="post" action="/portal/apply/nonprofit/project">
            <p>A rough idea is fine. We'll agree the details together on a call.</p>
            <ProjectFields values={val('project', project)} />
            <Submit>Save project</Submit>
          </form>
        )}
    </section>
    {open && <SubmitPanel user={user} ready={ready}><p>We'll check your details in public nonprofit records, then set up a short call.</p></SubmitPanel>}
  </>);
}

export const nonprofit = new Hono<App>({ strict: false });
nonprofit.use(only('nonprofit'), async (c, next) => (canEdit(c.get('user')!) ? next() : c.redirect('/portal/apply', 303)));

nonprofit.post('/organization', async (c) => {
  const db = c.get('db'), user = c.get('user')!;
  const body = await c.req.parseBody();
  const get = reader(body);
  const typedEin = get('ein');
  const row = {
    legal_name: get('legal_name'), org_type: get('org_type'), ein: formatEin(typedEin), website: get('website', 300), city: get('city', 100),
    state: get('state', 40), mission: get('mission', 1000), size: get('size'), exception_reason: get('exception_reason', 1000),
  };
  const is501c3 = row.org_type === '501c3';
  const error = !row.legal_name || !row.city || !row.state || !row.mission || !has(orgTypes, row.org_type) || !has(orgSizes, row.size) ? 'Please fill in every required field.'
    : typedEin && !row.ein ? 'An EIN has nine digits, like 12-3456789.'
    : is501c3 && !row.ein ? 'Please add your EIN. We need it to look up your nonprofit.'
    : !is501c3 && !row.exception_reason ? "Please tell us why we should make an exception, since you're not a 501(c)(3)."
    : row.website && !isHttpUrl(row.website) ? 'Please enter the full website link, starting with https://' : '';
  if (error) return applyPage(c, { error, form: 'org', values: body });

  if (is501c3) row.exception_reason = '';
  const found = row.ein ? await lookUpEin(row.ein, row.legal_name) : { status: 'not_checked', detail: 'No EIN given.' };
  const all = { ...row, registry_status: found.status, registry_detail: found.detail, registry_checked_at: Date.now() };
  db.tx(() => {
    const current = orgOf(db, user.id);
    if (current) {
      db.run(`UPDATE organizations SET ${Object.keys(all).map((k) => `${k} = ?`).join(',')} WHERE id = ?`, ...Object.values(all), current.id);
      // New details need a new review.
      if (current.ein !== row.ein || current.legal_name !== row.legal_name || current.org_type !== row.org_type) db.run("DELETE FROM checks WHERE user_id = ? AND kind = 'kyb'", user.id);
    } else db.saveProfile('nonprofit_profiles', user.id, { org_id: db.insert('organizations', all) });
  });
  return c.redirect('/portal/apply?done=saved#stakeholder', 303);
});

nonprofit.post('/stakeholder', async (c) => {
  const db = c.get('db'), user = c.get('user')!;
  const org = orgOf(db, user.id);
  if (!org) return c.redirect('/portal/apply', 303);
  const body = await c.req.parseBody();
  const get = reader(body);
  const name = get('name', 100), title = get('title', 100), phone = get('phone', 30);
  if (!name || !title || phone.replace(/\D/g, '').length < 7 || get('has_authority') !== 'yes') {
    return applyPage(c, { error: 'Please fill in your details, add a full phone number and tick the box.', form: 'person', values: body });
  }
  db.tx(() => {
    db.run('UPDATE users SET name = ? WHERE id = ?', name, user.id);
    db.saveProfile('nonprofit_profiles', user.id, { org_id: org.id, title, phone, has_authority: 1 });
  });
  return c.redirect('/portal/apply?done=saved#project', 303);
});

nonprofit.post('/project', async (c) => {
  const db = c.get('db'), user = c.get('user')!;
  const org = orgOf(db, user.id);
  if (!org) return c.redirect('/portal/apply', 303);
  const body = await c.req.parseBody();
  const { row, error } = readProject(body);
  if (error) return applyPage(c, { error, form: 'project', values: body });
  saveProject(db, row, org.id, user.id, firstProject(db, user.id)?.id);
  return c.redirect('/portal/apply?done=saved#submit', 303);
});

nonprofit.post('/submit', (c) => (progress(c.get('db'), c.get('user')!).ready ? submitApplication(c) : applyPage(c, { error: 'Please finish every step first.' })));
