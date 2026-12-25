'use strict';
// Contact form spam filter (2026-12-25).
//
// A bot posting as "RobertSnort" sent about 290 enquiries in December 2026, with a new email address each time. The
// site sends the enquiry email itself, so a mailbox rule or blocked sender cannot stop this; it has to stop here.
//
// verdict():
//   'block' - a known spammer. Nothing is stored or emailed.
//   'hold'  - several spam signs together. Stored in `enquiries` with a note, but not emailed.
//   'ok'    - everything else. One weak sign alone never holds an enquiry, so real people still get through.

// Compared with letters only, so "Robert Snort", "robert-snort" and "RobertSnort" all match.
const BLOCKED_NAMES = ['robertsnort'];

const HOLD_SCORE = 3;
// This many earlier senders using the same name with different addresses within a week is a bot, whatever it is called.
const REPEAT_SENDERS = 3;

const letters = value => String(value || '').normalize('NFKC').toLowerCase().replace(/[^a-z]/g, '');

const JOINED_NAME = /^[A-Z][a-z]{2,}[A-Z][a-z]{2,}$/; // "ThomasGurne"
const LINK = /(https?:\/\/|www\.|\[url|<a\s|\bt\.me\/)/i;
const CHAT_APP = /\b(telegram|whats\s?app)\b/i;
const CHAT_PITCH = /(\b(message|contact|write|text|add|reach)\s+(to\s+)?me\s+(on|in|at|via)\s+(telegram|whats\s?app)\b|\bt\.me\/)/i;
const PRICE_PITCH = /\b(wrote|write|writing)\b.*\b(price|prices|reseller)\b/i;
const MONEY_PITCH = /(\b(earn|make)\s+(up\s+to\s+)?[$€£]\s?\d|\b(online casino|viagra|cialis|backlinks?)\b)/i;

/** Adds up spam signs. `fill` is the route's fillTime() result; 'unknown' means the page script did not run. */
function score({ name, company, role, message, fill }) {
  let total = 0;
  if (fill === 'unknown') total += 1;
  if (JOINED_NAME.test(name || '') && name === company) total += 2;
  if (LINK.test(name || '')) total += 2;
  if (CHAT_APP.test(name || '')) total += 2;
  if (LINK.test(message || '')) total += 1;
  if (CHAT_PITCH.test(message || '')) total += 1;
  if (PRICE_PITCH.test(role || '')) total += 2;
  if (MONEY_PITCH.test(`${role || ''}\n${message || ''}`)) total += 2;
  return total;
}

function verdict(enquiry) {
  const names = [letters(enquiry.name), letters(enquiry.company)];
  if (BLOCKED_NAMES.some(blocked => names.some(n => n.includes(blocked)))) return 'block';
  return score(enquiry) >= HOLD_SCORE ? 'hold' : 'ok';
}

/** True when this name has lately been used with several other email addresses. Never throws: a failure means "no". */
async function isRepeatName(db, { name, email }) {
  try {
    const { rows } = await db.query(
      `SELECT COUNT(DISTINCT email)::int AS senders FROM enquiries
       WHERE type = 'contact' AND LOWER(name) = LOWER($1) AND email <> $2
         AND created_at >= NOW() - INTERVAL '7 days'`,
      [name, email]
    );
    return Boolean(rows.length) && rows[0].senders >= REPEAT_SENDERS;
  } catch (_) {
    return false;
  }
}

module.exports = { verdict, isRepeatName };
