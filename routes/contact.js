'use strict';
const express = require('express');
const { isEmail, escape, trim } = require('validator');
const { sendMail } = require('../lib/mailer');
const db = require('../lib/db');
const measurement = require('../lib/enquiry-measurement');
const brandNames = require('../lib/brand-names');
const spamFilter = require('../lib/spam-filter');

const router = express.Router();

// Stable enquiry storage labels; public display formatting adds trademark marks.
const TOPICS = {
  'occupational-vision': 'Occupational vision program',
  'mobile-clinics': 'Mobile vision clinics (under development)',
  'safety-eyewear': 'Prescription safety eyewear program',
  'visual-ergonomics': 'Visual ergonomics & digital eye strain',
  'workplace-eye-health': 'Workplace eye-health education',
  safetyos: 'VPI SafetyOS',
  mires: 'VPI Mires',
  partnership: 'Partnership or investment',
  resources: 'Resources & guides',
  careers: 'Careers',
  media: 'Media',
  general: 'General enquiry',
};
const PHONE_RE = /^[\d\s+\-().]{7,20}$/;

// Bot defences (2026-12-02). Auto-replying to bot submissions made our domain email arbitrary addresses ("backscatter"),
// which hurt the reputation of every message sent from visionperformanceinc.ca, Mires included.
// - The page script sends how long the form was open (formFillMs). Faster than MIN_FILL_MS is a bot: drop silently.
// - The "we received your message" auto-reply goes only to submissions that look human: the script ran (we know the
//   fill time) and neither the name nor the message contains a link. Everything else is still stored and forwarded to
//   the team, so no real enquiry is lost; it just gets no automatic reply.
const MIN_FILL_MS = 3000;
const URL_RE = /(https?:\/\/|www\.|\[url|<a\s)/i;

/** 'too-fast' (a bot), 'ok' (a person took time), or 'unknown' (no script: no-JS browser or a bot). */
function fillTime(value) {
  const ms = Number(value);
  if (value === undefined || value === null || value === '' || !Number.isFinite(ms) || ms < 0) return 'unknown';
  return ms < MIN_FILL_MS ? 'too-fast' : 'ok';
}

// Native (no-JavaScript) form posts get an HTML response; fetch() callers get JSON.
const wantsHtml = req => Boolean(req.is('application/x-www-form-urlencoded')) && req.accepts(['json', 'html']) === 'html';

function fail(req, res, status, error) {
  if (wantsHtml(req)) {
    return res.status(status).type('html').send(
      `<!DOCTYPE html><html lang="en-CA"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">` +
      `<meta name="robots" content="noindex"><title>Message not sent | Vision Performance Inc.</title></head>` +
      `<body style="font-family:system-ui,sans-serif;max-width:40rem;margin:4rem auto;padding:0 1rem;line-height:1.6">` +
      `<h1>Your message was not sent</h1><p>${escape(error)}</p><p><a href="/contact">Return to the contact form</a></p></body></html>`);
  }
  return res.status(status).json({ error });
}

router.post('/', async (req, res) => {
  const body = req.body || {};
  const { name, email, message } = body;

  // Honeypot (bots fill hidden fields) or filled in faster than a person can: pretend success, store and send nothing.
  const fill = fillTime(body.formFillMs);
  const pretendSent = () => (wantsHtml(req) ? res.redirect(303, '/contact/thank-you') : res.json({ message: 'Message sent.' }));
  if (body.website || fill === 'too-fast') return pretendSent();

  if (!name || !email || !message) return fail(req, res, 400, 'Name, email, and message are required.');
  if (!isEmail(String(email))) return fail(req, res, 400, 'Please enter a valid email address.');

  // Accept the new `topic` field; fall back to the legacy free-text `subject`.
  let subjectLabel;
  if (body.topic !== undefined) {
    if (!TOPICS[body.topic]) return fail(req, res, 400, 'Please choose what your message is about.');
    subjectLabel = TOPICS[body.topic];
  } else {
    subjectLabel = trim(String(body.subject || 'General Enquiry')).slice(0, 200);
  }
  const phone = trim(String(body.phone || ''));
  if (phone && !PHONE_RE.test(phone)) return fail(req, res, 400, 'Please enter a valid phone number, or leave it blank.');

  // Raw values for DB storage (trim + length only)
  const rawName    = trim(String(name)).slice(0, 120);
  const rawCompany = trim(String(body.organization || body.company || '')).slice(0, 120) || null;
  const rawRole    = trim(String(body.role || '')).slice(0, 120) || null;
  const rawMessage = trim(String(message)).slice(0, 4000);
  const rawEmail   = trim(String(email)).toLowerCase().slice(0, 254);
  const rawPhone   = phone.slice(0, 50) || null;

  // Known spammers are dropped. Likely spam is stored with a note but not emailed; if it cannot be stored, it carries
  // on as a normal enquiry, so nothing uncertain is lost. Held rows have no submission_id: outside measured totals.
  const spam = spamFilter.verdict({ name: rawName, company: rawCompany, role: rawRole, message: rawMessage, fill });
  if (spam === 'block') return pretendSent();
  if (spam === 'hold' || await spamFilter.isRepeatName(db, { name: rawName, email: rawEmail })) {
    try {
      await db.query(
        `INSERT INTO enquiries (type, name, email, phone, company, subject, message, notes)
         VALUES ('contact', $1, $2, $3, $4, $5, $6, $7)`,
        [rawName, rawEmail, rawPhone, rawCompany, subjectLabel, rawMessage,
          `Suspected spam: not emailed.${rawRole ? ` Role: ${rawRole}` : ''}`]
      );
      return pretendSent();
    } catch (_) { console.error('enquiry_spam_hold_failed'); }
  }

  // HTML-escaped values for email templates
  const safe = v => (v ? escape(v) : '—');
  const attribution = measurement.attribution(body);
  let measuredId = null;
  try {
    const result = await db.query(
      `INSERT INTO enquiries (type, name, email, phone, company, subject, message, notes,
         submission_id, acquisition_channel, landing_path, notification_status, accepted_at)
       VALUES ('contact', $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'pending', NOW())
       ON CONFLICT (submission_id) DO NOTHING RETURNING id`,
      [rawName, rawEmail, rawPhone, rawCompany, subjectLabel, rawMessage, rawRole ? `Role: ${rawRole}` : null,
        attribution.submissionId, attribution.channel, attribution.landingPath]
    );
    // The unique submission ID is the counting boundary. Retries do not insert or email again.
    if (!result.rows.length) {
      return wantsHtml(req) ? res.redirect(303, '/contact/thank-you') : res.json({ message: 'Message sent.' });
    }
    measuredId = result.rows[0].id;
  } catch (_) {
    console.error('enquiry_measurement_storage_failed');
    // Keep the established enquiry path working if migration or measurement storage fails.
    // Legacy fallback rows have no submission_id and are explicitly outside measured totals.
    try {
      await db.query(
        `INSERT INTO enquiries (type, name, email, phone, company, subject, message, notes)
         VALUES ('contact', $1, $2, $3, $4, $5, $6, $7)`,
        [rawName, rawEmail, rawPhone, rawCompany, subjectLabel, rawMessage, rawRole ? `Role: ${rawRole}` : null]
      );
    } catch (_) { console.error('enquiry_storage_failed'); }
  }

  const displaySubject = brandNames(subjectLabel);
  const row = (label, value, shade) =>
    `<tr${shade ? ' style="background:#f9f9f9"' : ''}><td style="padding:8px;color:#666;width:160px;vertical-align:top"><strong>${label}</strong></td>` +
    `<td style="padding:8px;white-space:pre-wrap">${value}</td></tr>`;
  const html = `
    <h2 style="color:#0A1F44;font-family:sans-serif;">New enquiry: ${safe(displaySubject)}</h2>
    <table style="font-family:sans-serif;font-size:14px;border-collapse:collapse;width:100%">
      ${row('Name', safe(rawName))}
      ${row('Organization', safe(rawCompany), true)}
      ${row('Role', safe(rawRole))}
      ${row('Email', `<a href="mailto:${escape(rawEmail)}">${escape(rawEmail)}</a>`, true)}
      ${row('Phone', safe(rawPhone))}
      ${row('Topic', safe(displaySubject), true)}
      ${row('Message', safe(rawMessage))}
    </table>`;

  try {
    await sendMail({
      idempotencyKey: `enquiry-team/${attribution.submissionId}`,
      to: process.env.NOTIFY_EMAIL || 'info@visionperformanceinc.ca',
      subject: `[Enquiry] ${displaySubject} — ${rawName}`,
      html,
      text: `Name: ${rawName}\nOrganization: ${rawCompany || ''}\nRole: ${rawRole || ''}\nEmail: ${rawEmail}\nPhone: ${rawPhone || ''}\nTopic: ${displaySubject}\n\n${rawMessage}`,
    });
    await measurement.notification(measuredId, 'sent');
  } catch (err) {
    await measurement.notification(measuredId, 'failed');
    console.error('enquiry_notification_failed');
    // A durable enquiry is accepted even if its email notification fails. Staff can still
    // find it in the enquiry inbox and the protected report shows the notification failure.
    if (!measuredId) return fail(req, res, 500, 'We could not send your message. Please email us directly at info@visionperformanceinc.ca.');
  }
  const looksHuman = fill === 'ok' && !URL_RE.test(rawMessage) && !URL_RE.test(rawName);
  try {
    if (looksHuman) await sendMail({
      idempotencyKey: `enquiry-receipt/${attribution.submissionId}`,
      to: rawEmail,
      subject: 'We received your message — Vision Performance Inc.',
      html: `<p style="font-family:sans-serif">Hi ${safe(rawName)},</p>
             <p style="font-family:sans-serif">Thanks for contacting Vision Performance Inc. about "${safe(displaySubject)}". We usually reply within two business days.</p>
             <p style="font-family:sans-serif">— Vision Performance Inc.</p>`,
      text: `Hi ${rawName},\n\nThanks for contacting Vision Performance Inc. about "${displaySubject}". We usually reply within two business days.\n\n— Vision Performance Inc.`,
    });
  } catch (_) { console.error('enquiry_receipt_failed'); }

  if (wantsHtml(req)) return res.redirect(303, '/contact/thank-you');
  res.json({ message: 'Message sent.' });
});

module.exports = router;
module.exports.TOPICS = TOPICS;
