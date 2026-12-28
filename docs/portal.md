# The portal: sign-in, onboarding, projects and dashboards

Everything under `/portal/` is served by the Worker in `src/worker`. The rest of the site is static.

## Turning it on

The portal shows "Online sign-up opens soon" until both secrets below exist. It sends email through the Google
account behind hello@datakindcollective.com, so Cloudflare's free plan is enough.

1. **App password.** Sign in to that Google account, turn on 2-Step Verification, then create an app password at
   [myaccount.google.com/apppasswords](https://myaccount.google.com/apppasswords).
2. **Secrets.** In Cloudflare: Workers & Pages → `datakindcollective-website` → Settings → Variables and Secrets. Add
   each one as a **secret**:
   - `GMAIL_APP_PASSWORD`: the app password.
   - `ADMIN_EMAILS`: the admins' email addresses, separated by commas.
   - `GMAIL_USER`: only if hello@ is an alias of another account. The address of that account.
3. **Email records.** Set up SPF, DKIM and DMARC for the domain so emails don't land in spam:
   [SPF](https://support.google.com/a/answer/33786), [DKIM](https://support.google.com/a/answer/174124).

To close the portal again, delete the `ADMIN_EMAILS` secret. No data is lost.

If emails stop, look for `mail failed` in the Worker's logs. Code 535 means Google refused the app password: changing
the Google account's password cancels it, so create a new one. The portal sends at most 500 emails a day, which stays
under Google's limit.

## The admin area

Anyone listed in `ADMIN_EMAILS` signs in at `/portal/signin` and lands on **Admin** (`/portal/admin`, or `/admin` for
short). It covers applications, people, projects and the activity log. Each address must be able to receive email,
because sign-in is by emailed link.

## From application to finished project

1. **Applications:** confirm each check, then approve, ask for more information or decline.
2. **Projects:** approve the request, then add at least one volunteer and one mentor. The portal explains any rule that stops you.
3. **Start** the project. The mentor adds milestones, and everyone logs hours.
4. The mentor asks the nonprofit to review. The stakeholder accepts the work or sends it back.

A project shows as "Falling behind" when a milestone is overdue, or when the share of milestones done trails the
share of time used by more than 25 points. The dashboard numbers are worked out in `src/worker/analytics.ts`.

## Who can volunteer

- **In high school, college or university:** the school confirms enrollment. Under 18 also needs a parent's or guardian's consent.
- **Not a student** (early career, returning to work, changing careers): 18 or over. An admin confirms their identity and
  holds a short call. They can't join a team with someone in high school or under 18 until their background check and
  child-safety training are confirmed.

In the code and database, the role `student` means any volunteer. The rules are in `student-rules.ts` and `matching.ts`.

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

Local emails aren't sent. They are printed in the terminal, so you can open the sign-in link.

## Privacy rules for contributors

- Never commit real names, emails or applications, and never log them.
- Team pages show first name and last initial only. Volunteers' ages, schools and emails are for admins.
