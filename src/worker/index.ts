import { DurableObject } from 'cloudflare:workers';
import { createApp } from './app.tsx';
import { Db } from './db.ts';
import type { Env } from './env.ts';

/** Holds all portal data and serves every /portal page. There is exactly one instance. */
export class PortalStore extends DurableObject<Env> {
  private app;
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    const db = new Db(ctx.storage);
    db.migrate();
    this.app = createApp(db);
  }
  fetch(request: Request) { return this.app.fetch(request, this.env); }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;
    if (pathname !== '/portal' && !pathname.startsWith('/portal/')) return env.ASSETS.fetch(request);
    if (url.protocol === 'http:' && url.hostname !== 'localhost') {
      url.protocol = 'https:'; // sign-in cookies only work over HTTPS
      return Response.redirect(url.href, 308);
    }
    // Previews have no database: the portal still renders, as closed.
    if (!env.PORTAL) return createApp().fetch(request, env);
    return env.PORTAL.get(env.PORTAL.idFromName('main')).fetch(request);
  },
};
