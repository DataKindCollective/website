# The portal: sign-in, onboarding, projects and dashboards

Everything under `/portal/` is served by the Worker in `src/worker`. The rest of the site is static.

## Turning it on

The portal shows "Online sign-up opens soon" until these are done once in the Cloudflare dashboard:

1. **Workers paid plan.** The free plan only sends email to addresses you have verified, so students and
   nonprofits would never get their sign-in links. See [pricing](https://developers.cloudflare.com/email-service/platform/pricing/).
2. **Email sending.** Compute → Email Service → Email Sending → Onboard Domain → `datakindcollective.com`.
3. **Admin list.** Workers & Pages → `datakindcollective-website` → Settings → Variables and Secrets → add a
   **secret** named `ADMIN_EMAILS` with the admins' email addresses, separated by commas. This opens the portal.

To close the portal again, delete the `ADMIN_EMAILS` secret. No data is lost.

## From application to finished project

1. **Applications:** confirm each check, then approve, ask for more information or decline.
2. **Projects:** approve the request, then add at least one volunteer and one mentor. The portal explains any rule that stops you.
3. **Start** the project. The mentor adds milestones, and everyone logs hours.
4. The mentor asks the nonprofit to review. The stakeholder accepts the work or sends it back.

A project shows as "Falling behind" when a milestone is overdue, or when the share of milestones done trails the
share of time used by more than 25 points. The dashboard numbers are worked out in `src/worker/analytics.ts`.

## How data is stored

One SQLite database inside one Durable Object (`PortalStore`). Cloudflare creates it on the first deploy.
The schema and the relationship model are in `src/worker/schema.ts`.

- To change the schema, add a new entry to the end of `migrations`. Never edit one that has shipped.
- Never rename or remove `PortalStore` in `wrangler.jsonc`: Cloudflare could delete the data.
- Pull request previews have no database or email, so the portal shows as closed there.

## Running it locally

```bash
npm run dev:portal     # needs a .dev.vars file with ADMIN_EMAILS=you@example.org
npm run test:portal    # end-to-end tests against the real Worker runtime
```

Local emails aren't sent. Wrangler prints where it saved each one, so you can open the sign-in link.

## Privacy rules for contributors

- Never commit real names, emails or applications, and never log them.
- Team pages show first name and last initial only. Student ages, schools and emails are for admins.
