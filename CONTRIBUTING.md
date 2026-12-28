# Contributing

Thanks for helping DataKindCollective! Student volunteers and mentors are welcome to contribute.

## Workflow

1. Open or pick an issue describing the change.
2. Create a branch from `main` (e.g. `content/update-students-page`).
3. Make your change and run `npm test` locally.
4. Open a pull request. Automated checks run, and a preview link is posted.
5. A code owner reviews and approves. Only then can it merge, and merging deploys to the live site.

`main` is protected: no direct pushes, and every change needs a passing check and an approval.

## Local setup

```bash
npm install
npm run dev     # http://localhost:4321
npm test        # build + HTML/accessibility validation + link check
```

## Where things live

- `src/site.ts`: organization facts (name, EIN, mission, contact email, nav)
- `src/styles/global.css`: brand colors and fonts (the `:root` block)
- `src/pages/`: one file per page
- `src/content/blog/`: blog posts, one Markdown file each. Copy an existing one; the file name becomes the web address
- `src/components/`: header, footer, logo, sign-up panel
- `src/worker/`: the portal: sign-in, onboarding, projects and dashboards (see `docs/portal.md`)
