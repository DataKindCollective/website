import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { csrf } from 'hono/csrf';
import { secureHeaders } from 'hono/secure-headers';
import { admin } from './admin.tsx';
import { auth, loadUser } from './auth.tsx';
import type { Db } from './db.ts';
import { CONTACT, isOpen } from './env.ts';
import { home } from './home.tsx';
import { applications } from './applications.tsx';
import { projectPages } from './project-pages.tsx';
import { signatures } from './signatures.tsx';
import { page, type App } from './ui.tsx';

export function createApp(db?: Db) {
  const app = new Hono<App>({ strict: false });

  app.use(secureHeaders({
    referrerPolicy: 'same-origin',
    contentSecurityPolicy: {
      defaultSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      fontSrc: ['https://fonts.gstatic.com'],
      imgSrc: ["'self'", 'data:'],
      formAction: ["'self'"],
      frameAncestors: ["'none'"],
      baseUri: ["'none'"],
      objectSrc: ["'none'"],
    },
  }));
  app.use(async (c, next) => { await next(); c.header('Cache-Control', 'private, no-store'); });
  app.use(csrf());
  app.use(bodyLimit({
    maxSize: 6 * 1024 * 1024,
    onError: (c) => page(c as never, { title: 'File too large', status: 413 }, <><h1>That file is too large</h1><p>Please go back and choose a file under 5 MB.</p></>),
  }));

  app.use(async (c, next) => {
    if (!db || !isOpen(c.env)) {
      return page(c, { title: 'Opening soon' }, <>
        <h1>Online sign-up opens soon</h1>
        <p>Until then, email us at <a href={`mailto:${CONTACT}`}>{CONTACT}</a> and we will help you get started.</p>
      </>);
    }
    c.set('db', db);
    c.set('ip', c.req.header('cf-connecting-ip') ?? 'local');
    await loadUser(c);
    await next();
  });

  app.route('/portal', auth);
  app.route('/portal/admin', admin);
  app.route('/portal/projects', projectPages);
  app.route('/portal/sign', signatures);
  app.route('/portal/apply', applications);
  app.route('/portal', home);

  app.notFound((c) => page(c, { title: 'Page not found', status: 404 }, <><h1>Page not found</h1><p><a href="/portal/">Go to your dashboard</a></p></>));
  app.onError((e, c) => {
    console.error(e.name, e.message, e.stack);
    if ('getResponse' in e) return (e as unknown as { getResponse(): Response }).getResponse();
    return page(c, { title: 'Something went wrong', status: 500 }, <><h1>Something went wrong</h1><p>Please try again. If it keeps happening, write to <a href={`mailto:${CONTACT}`}>{CONTACT}</a>.</p></>);
  });
  return app;
}
