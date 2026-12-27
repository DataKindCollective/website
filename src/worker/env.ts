export interface Mail {
  to: string;
  from: { email: string; name: string };
  subject: string;
  html: string;
  text: string;
}
export interface Env {
  ASSETS: { fetch(input: Request | string | URL): Promise<Response> };
  PORTAL?: DurableObjectNamespace;
  EMAIL?: { send(mail: Mail): Promise<unknown> };
  /** Comma-separated admin sign-in addresses. A secret: never commit it. */
  ADMIN_EMAILS?: string;
}

export const CONTACT = 'hello@datakindcollective.com';
export const ORG = 'DataKindCollective';

export const adminEmails = (env: Env) =>
  (env.ADMIN_EMAILS ?? '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);

/** The portal opens only when it has a database, email and at least one admin. */
export const isOpen = (env: Env) => Boolean(env.PORTAL && env.EMAIL && adminEmails(env).length);
