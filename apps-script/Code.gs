/**
 * Google Apps Script web app that saves website form submissions to Google Sheets.
 * Each form type (student, mentor, nonprofit) gets its own tab, created on first use.
 * Setup steps: see apps-script/README.md.
 */
const NOTIFY_EMAIL = ''; // Optional: an address to email on each new submission.
const ALLOWED_TYPES = ['student', 'mentor', 'nonprofit'];
const MAX_FIELD_LENGTH = 5000;

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const params = e.parameter || {};
    const type = String(params.formType || '');
    if (!ALLOWED_TYPES.includes(type)) return json({ ok: false, error: 'unknown form' });
    if (params.company_website_hp) return json({ ok: true }); // bot trap

    const sheet = getSheet(type);
    const fields = Object.keys(params).filter((k) => k !== 'formType' && k !== 'company_website_hp');
    let headers = sheet.getLastRow() > 0 ? sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0] : [];
    for (const f of fields) {
      if (!headers.includes(f)) {
        headers.push(f);
        sheet.getRange(1, headers.length).setValue(f);
      }
    }
    // Prefix values that spreadsheets would treat as formulas.
    const row = headers.map((h) => {
      const v = String(params[h] ?? '').slice(0, MAX_FIELD_LENGTH);
      return /^[=+\-@]/.test(v) ? "'" + v : v;
    });
    sheet.appendRow(row);

    if (NOTIFY_EMAIL) {
      MailApp.sendEmail(NOTIFY_EMAIL, `New ${type} sign-up on the website`, fields.map((f) => `${f}: ${params[f]}`).join('\n'));
    }
    return json({ ok: true });
  } finally {
    lock.releaseLock();
  }
}

function getSheet(type) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const name = type.charAt(0).toUpperCase() + type.slice(1) + 's';
  return ss.getSheetByName(name) || ss.insertSheet(name);
}

function json(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
