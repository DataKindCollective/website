// /portal/apply: each kind of participant gets their own onboarding.
import { Hono } from 'hono';
import { only } from './auth.tsx';
import * as mentors from './mentor.tsx';
import * as nonprofits from './nonprofit.tsx';
import * as students from './student.tsx';
import type { App } from './ui.tsx';

export const applications = new Hono<App>({ strict: false });
applications.get('/', only(), (c) => {
  switch (c.get('user')!.role) {
    case 'nonprofit': return nonprofits.applyPage(c);
    case 'student': return students.applyPage(c);
    case 'mentor': return mentors.applyPage(c);
    default: return c.redirect('/portal/'); // admins don't apply
  }
});
applications.route('/nonprofit', nonprofits.nonprofit);
applications.route('/student', students.student);
applications.route('/mentor', mentors.mentor);
