// Runs the real Worker and database locally (workerd), with a fake mailbox and a fake nonprofit registry.
import { readFile } from 'node:fs/promises';
import { build } from 'esbuild';
import { HtmlValidate } from 'html-validate';
import { convertV4MiniflareOptions, Miniflare } from 'miniflare';

export const ADMIN = 'admin@example.org';
const ORIGIN = 'https://portal.test';
const mailer = `import { WorkerEntrypoint } from 'cloudflare:workers';
let box = [];
export default class extends WorkerEntrypoint {
  async send(m) { if (m.to.startsWith('bounce')) throw Object.assign(new Error('no'), { code: 'E_DELIVERY_FAILED' }); box.push(m); }
  async fetch() { return Response.json(box); }
}`;
const assets = (files) => `const files = ${JSON.stringify(files)};
export default { fetch(r) { const f = files[new URL(r.url).pathname]; return new Response(f ?? 'asset', { status: f ? 200 : 404 }); } };`;

const htmlValidate = new HtmlValidate({ ...JSON.parse(await readFile('.htmlvalidate.json', 'utf8')), root: true });

export async function start({ admin = ADMIN, database = true, registry = {} } = {}) {
  const out = await build({ entryPoints: ['src/worker/index.ts'], bundle: true, write: false, format: 'esm', external: ['cloudflare:*'], tsconfig: 'tsconfig.json', logLevel: 'error' });
  const shells = {};
  for (const t of ['light', 'dark', 'lavender']) shells[`/portal-shell/${t}/`] = await readFile(`dist/portal-shell/${t}/index.html`, 'utf8');
  const base = { compatibilityDate: '2026-12-01', modules: true };
  const mf = new Miniflare(convertV4MiniflareOptions({
    workers: [
      {
        ...base, name: 'site', script: out.outputFiles[0].text,
        bindings: admin ? { ADMIN_EMAILS: admin } : {},
        serviceBindings: { EMAIL: 'mailer', ASSETS: 'assets' },
        durableObjects: database ? { PORTAL: { className: 'PortalStore', useSQLite: true } } : {},
        outboundService: (request) => {
          const ein = new URL(request.url).pathname.match(/(\d+)\.json$/)?.[1];
          return registry[ein] ? Response.json({ organization: registry[ein] }) : new Response('{}', { status: 404 });
        },
      },
      { ...base, name: 'mailer', script: mailer },
      { ...base, name: 'assets', script: assets(shells) },
    ],
  }));
  const mailWorker = await mf.getWorker('mailer');
  const mails = async (to) => (await (await mailWorker.fetch('http://mail/')).json()).filter((m) => !to || m.to === to);

  /** A browser-like visitor: keeps cookies, follows redirects, and checks every page's HTML. */
  function visitor() {
    let cookie = '';
    const go = async (path, { form, origin = ORIGIN, method, raw } = {}) => {
      let body;
      if (form) {
        const files = Object.values(form).some((v) => v instanceof Blob);
        body = files ? new FormData() : new URLSearchParams();
        for (const [k, v] of Object.entries(form)) v instanceof Blob ? body.append(k, v, v.name) : body.append(k, v);
      }
      const init = { method: method ?? (form ? 'POST' : 'GET'), redirect: 'manual', headers: { ...(cookie && { cookie }), ...(form && { origin }) } };
      if (body) {
        const encoded = new Response(body);
        init.headers['content-type'] = encoded.headers.get('content-type');
        init.body = Buffer.from(await encoded.arrayBuffer());
      }
      const res = await mf.dispatchFetch(new URL(path, ORIGIN), init);
      for (const c of res.headers.getSetCookie()) cookie = /max-age=0/i.test(c) ? '' : c.split(';')[0];
      const location = res.headers.get('location');
      if (location) { await res.arrayBuffer(); return go(location); }
      if (raw) return res;
      const html = await res.text();
      if (html.startsWith('<!')) {
        const report = await htmlValidate.validateString(html);
        if (!report.valid) throw new Error(`${path}: ${report.results[0].messages.map((m) => `${m.ruleId}: ${m.message} (line ${m.line})`).join('; ')}`);
      }
      const main = html.match(/<main[\s\S]*<\/main>/)?.[0] ?? html;
      const text = main.replace(/<[^>]+>/g, ' ').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ');
      return { status: res.status, html, main, text, path, headers: res.headers };
    };
    return go;
  }
  const linkIn = (mail) => new URL(mail.text.match(/https:\/\/\S+/)[0]);
  async function signIn(email, as = '') {
    const go = visitor();
    await go('/portal/signin', { form: { email, as } });
    const mail = (await mails(email)).at(-1);
    const done = await go('/portal/verify', { form: { token: linkIn(mail).searchParams.get('token') } });
    if (done.status !== 200) throw new Error(`sign-in failed: ${done.text}`);
    return go;
  }
  return { mf, visitor, signIn, mails, linkIn, stop: () => mf.dispose() };
}
