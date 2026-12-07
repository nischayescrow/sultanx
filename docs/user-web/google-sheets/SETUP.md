# Partners form → Google Sheet

The "Get in touch" form in the Investors & partners section saves each message as a
row in a Google Sheet. It's free and needs no server. Google Apps Script receives the
form and writes the row.

## One-time setup (about 10 minutes)

1. **Create the sheet.** Use the company Google account (it owns the data).
   Create a new Google Sheet, e.g. "Sultan X – Partner Leads". You don't need to add
   headers: the script creates a `Leads` tab with headers on the first message.

2. **Add the script.** In the sheet: **Extensions → Apps Script**. Delete the sample
   code, paste in everything from [`contact-form.gs`](contact-form.gs), and click
   **Save**.
   - Optional: to get an email for each message, set `NOTIFY_EMAIL` near the top,
     e.g. `const NOTIFY_EMAIL = "partners@yourcompany.com";`

3. **Deploy it.** Click **Deploy → New deployment**, choose the type **Web app**, then:
   - **Execute as:** Me
   - **Who has access:** Anyone

   Click **Deploy**. Google asks you to authorize: pick your account, then
   **Advanced → Go to (project name) (unsafe) → Allow**. The warning appears because
   it's your own unpublished script; that's expected.

4. **Copy the Web app URL.** It looks like
   `https://script.google.com/macros/s/AKfy.../exec`. Open it in a browser: you should
   see `{"ok":true,"service":"sultanx-contact"}`.

5. **Put the URL in the website.** Paste it into `CONTACT_ENDPOINT` in
   [`src/data/contact.ts`](../../src/data/contact.ts), then build and deploy the site.

6. **Test.** Send a message from the live site. A new row should appear in the sheet
   within a few seconds.

## Changing the script later

Use **Deploy → Manage deployments → ✏️ Edit → Version: New version → Deploy**.
That keeps the same URL. **Don't** use "New deployment" again: that creates a new
URL, and the website would need updating.

## What gets saved

| Column | Source |
|---|---|
| Timestamp | When the message arrived |
| Name, Company, Email, Message | The form fields (length-limited) |
| Partnership type | Investment / Publishing / Brands / Creators / Other |
| Language | `en` or `ar`: which version of the site was used |
| Page | The page path the form was sent from |

## Good to know

- **Who can see the data:** only people you share the Google Sheet with. The web app
  URL can only add rows; nobody can read the sheet through it.
- **Spam:** the form has a hidden "honeypot" field that bots fill in and people
  never see. Those submissions are silently dropped. If spam still gets through, add
  Cloudflare Turnstile (free).
- **Limits:** a free Google account has plenty of quota for a contact form. Email
  alerts are capped at about 100 a day.
- **Privacy Policy:** mention that partner enquiries are stored in Google Sheets
  (Google Workspace).
