/**
 * Sultan X – Investors & partners form → Google Sheet
 *
 * Paste this whole file into the sheet's Apps Script editor
 * (Extensions → Apps Script), then deploy it as a Web app.
 * Full steps: docs/google-sheets/SETUP.md
 */

// ---- Settings you can change -------------------------------------------

/** Tab that receives the rows. Created automatically if it doesn't exist. */
const SHEET_NAME = "Leads";

/** Email address that gets an alert for each new message. Leave "" for no email. */
const NOTIFY_EMAIL = "";

// ------------------------------------------------------------------------

const HEADERS = ["Timestamp", "Name", "Company", "Email", "Partnership type", "Message", "Language", "Page"];

const TYPES = {
  investment: "Investment",
  publishing: "Publishing",
  brand: "Brands",
  creator: "Creators",
  other: "Other",
};

const LIMITS = { name: 120, company: 160, email: 254, message: 4000, page: 200 };

/** Opening the URL in a browser shows this, so you can check the deployment works. */
function doGet() {
  return json_({ ok: true, service: "sultanx-contact" });
}

function doPost(e) {
  try {
    const p = (e && e.parameter) || {};

    // Honeypot: real people never see or fill the "website" field. Pretend it worked.
    if (clean_(p.website, 200)) return json_({ ok: true });

    // "Get Pitch Deck" form: email only. Label it so the team can filter these rows.
    const deck = p.request === "pitch_deck";

    const row = {
      name: clean_(p.name, LIMITS.name),
      company: clean_(p.company, LIMITS.company),
      email: clean_(p.email, LIMITS.email).toLowerCase(),
      type: deck ? "Pitch deck request" : TYPES[clean_(p.type, 40)] || "",
      message: clean_(p.message, LIMITS.message),
      lang: p.lang === "ar" ? "ar" : "en",
      page: clean_(p.page, LIMITS.page),
    };

    if (deck) {
      row.name = row.name || "Pitch deck request";
      row.message = row.message || "Pitch deck request";
    }
    if (!row.name || !row.type || !row.message || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(row.email)) {
      return json_({ ok: false, error: "invalid" });
    }

    const lock = LockService.getScriptLock();
    lock.waitLock(10000);
    try {
      const sheet = sheet_();
      sheet.appendRow([
        new Date(),
        safe_(row.name),
        safe_(row.company),
        safe_(row.email),
        row.type,
        safe_(row.message),
        row.lang,
        safe_(row.page),
      ]);
    } finally {
      lock.releaseLock();
    }

    if (NOTIFY_EMAIL) notify_(row);
    return json_({ ok: true });
  } catch (err) {
    console.error(err);
    return json_({ ok: false, error: "server" });
  }
}

// ---- Helpers -------------------------------------------------------------

function sheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) sheet = ss.insertSheet(SHEET_NAME);
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(HEADERS);
    sheet.getRange(1, 1, 1, HEADERS.length).setFontWeight("bold");
    sheet.setFrozenRows(1);
  }
  return sheet;
}

/** Trim, collapse control characters and cap the length. */
function clean_(value, max) {
  return String(value == null ? "" : value)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .trim()
    .slice(0, max);
}

/** Stop text that starts with = + - @ from running as a spreadsheet formula. */
function safe_(value) {
  return /^[=+\-@]/.test(value) ? "'" + value : value;
}

function notify_(row) {
  try {
    MailApp.sendEmail({
      to: NOTIFY_EMAIL,
      replyTo: row.email,
      subject: "Sultan X partner enquiry: " + row.type + " – " + row.name,
      body: [
        "Name: " + row.name,
        "Company: " + (row.company || "-"),
        "Email: " + row.email,
        "Type: " + row.type,
        "Language: " + row.lang,
        "Page: " + row.page,
        "",
        row.message,
      ].join("\n"),
    });
  } catch (err) {
    console.error("Email alert failed", err); // the row is already saved
  }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
