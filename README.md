# DataKindCollective website

Public website for **Data Kind Collective**, a 501(c)(3) nonprofit (EIN 33-1406124) that connects
high school and college students, guided by industry mentors, with nonprofits that need help with
data, technology and AI.

## Stack

- [Astro](https://astro.build): static site, no server to maintain
- Hosting: Cloudflare Pages (free), with a preview deployment for every pull request
- Forms: Google Apps Script → Google Sheets (see [`apps-script/`](./apps-script))
- CI: GitHub Actions builds the site, validates HTML and accessibility rules, and checks links

## Pages

| Page | Path |
| --- | --- |
| Home and mission | `/` |
| Student volunteers (sign-up form) | `/students/` |
| Corporate mentors (sign-up form) | `/mentors/` |
| Nonprofits: request help (form) | `/nonprofits/` |
| About | `/about/` |

## Quick start

```bash
npm install
npm run dev
```

See [CONTRIBUTING.md](./CONTRIBUTING.md) for the branch and review workflow.

## Configuration

Copy `.env.example` to `.env` for local development. In production these are set in Cloudflare Pages:

| Variable | Purpose |
| --- | --- |
| `PUBLIC_FORM_ENDPOINT` | Google Apps Script web app URL that stores form submissions |
| `PUBLIC_CONTACT_EMAIL` | Contact email shown on the site |
