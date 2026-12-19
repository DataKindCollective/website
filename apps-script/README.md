# Form backend: Google Sheets

The website's three forms (students, mentors, nonprofits) post to a small Google Apps Script
web app that adds each submission as a row in a Google Sheet. It's free and the data stays in
the organization's Google account.

## One-time setup (about 10 minutes)

1. In Google Drive, create a new Google Sheet named **Website sign-ups**.
2. In the Sheet, open **Extensions → Apps Script**.
3. Replace the contents of `Code.gs` with [`Code.gs`](./Code.gs) from this folder. Optionally set
   `NOTIFY_EMAIL` to get an email for every new sign-up. Click **Save**.
4. Click **Deploy → New deployment**. Choose type **Web app**.
   - Execute as: **Me**
   - Who has access: **Anyone**
5. Click **Deploy**, approve the permissions, and copy the **Web app URL**.
6. In the hosting dashboard (Cloudflare Pages → Settings → Environment variables), set
   `PUBLIC_FORM_ENDPOINT` to that URL for Production and Preview, then redeploy.

Each form type gets its own tab (Students, Mentors, Nonprofits), created on the first submission.

## Updating the script

After editing, use **Deploy → Manage deployments → Edit → New version** so the URL stays the same.

## Privacy

Submissions include personal data, and some student volunteers may be under 18. Share the Sheet
only with people who need it, and don't copy its contents into other tools without consent.
