export interface Env {
  ASSETS: { fetch(input: Request | string | URL): Promise<Response> };
  PORTAL?: DurableObjectNamespace;
  /** App password of the Google account that sends our email. A secret: never commit it. */
  GMAIL_APP_PASSWORD?: string;
  /** That account's address, when it isn't CONTACT (for example when CONTACT is only an alias of it). A secret. */
  GMAIL_USER?: string;
  /** Tests and local development point this at a fake mail server. */
  SMTP_SERVER?: string;
  /** Comma-separated admin sign-in addresses. A secret: never commit it. */
  ADMIN_EMAILS?: string;
}

export const CONTACT = 'hello@datakindcollective.com';
export const ORG = 'DataKindCollective';

export const adminEmails = (env: Env) =>
  (env.ADMIN_EMAILS ?? '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);

/** The portal opens only when it has a database, email and at least one admin. */
export const isOpen = (env: Env) => Boolean(env.PORTAL && env.GMAIL_APP_PASSWORD && adminEmails(env).length);
