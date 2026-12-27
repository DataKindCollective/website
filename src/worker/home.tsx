import { Hono } from 'hono';
import { only } from './auth.tsx';
import { page, type App } from './ui.tsx';

export const home = new Hono<App>({ strict: false });

home.get('/', only(), (c) => {
  const user = c.get('user')!;
  if (user.status !== 'approved') return c.redirect('/portal/apply');
  return page(c, { title: 'Dashboard' }, <><h1>Dashboard</h1><p class="lead">You're signed in as {user.email}.</p></>);
});
