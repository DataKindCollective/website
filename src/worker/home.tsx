import { Hono } from 'hono';
import { only } from './auth.tsx';
import { page, type App } from './ui.tsx';

export const home = new Hono<App>({ strict: false });

home.get('/', only(), (c) => page(c, { title: 'Your account' }, <>
  <h1>Your account is ready</h1>
  <p class="lead">You're signed in as {c.get('user')!.email}.</p>
</>));
