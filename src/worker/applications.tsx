// /portal/apply: each kind of participant gets their own onboarding.
import { Hono } from 'hono';
import { only } from './auth.tsx';
import * as nonprofits from './nonprofit.tsx';
import * as students from './student.tsx';
import { page, type App } from './ui.tsx';

export const applications = new Hono<App>({ strict: false });
applications.get('/', only(), (c) => {
  switch (c.get('user')!.role) {
    case 'nonprofit': return nonprofits.applyPage(c);
    case 'student': return students.applyPage(c);
    case 'admin': return c.redirect('/portal/');
    default: return page(c, { title: 'Your application' }, <><h1>Your account is ready</h1><p class="lead">The next steps open soon. We'll email you.</p></>);
  }
});
applications.route('/nonprofit', nonprofits.nonprofit);
applications.route('/student', students.student);
