'use strict';
const { randomUUID } = require('node:crypto');
const db = require('./db');
const { load } = require('./pages');
const publicPaths = new Set([...load().pages.values()]
  .filter(p => p.meta.sitemap !== false && !/noindex/i.test(p.meta.robots || ''))
  .map(p => p.meta.path));
const CHANNELS = new Set(['google-search', 'bing-search', 'other-search', 'referral', 'direct', 'paid', 'email', 'social', 'unknown']);
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;

function attribution(body) {
  return {
    channel: CHANNELS.has(body.acquisitionChannel) ? body.acquisitionChannel : 'unknown',
    landingPath: publicPaths.has(body.landingPath) ? body.landingPath : null,
    submissionId: typeof body.submissionId === 'string' && UUID.test(body.submissionId) ? body.submissionId.toLowerCase() : randomUUID(),
  };
}

async function ensureSchema() {
  // Additive migration; old enquiry rows remain unchanged and outside measured totals.
  await db.query(`ALTER TABLE enquiries
    ADD COLUMN IF NOT EXISTS submission_id UUID,
    ADD COLUMN IF NOT EXISTS acquisition_channel VARCHAR(30),
    ADD COLUMN IF NOT EXISTS landing_path VARCHAR(200),
    ADD COLUMN IF NOT EXISTS accepted_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS notification_status VARCHAR(20);
    CREATE UNIQUE INDEX IF NOT EXISTS enquiries_submission_id_unique ON enquiries(submission_id);`);
}

async function notification(id, status) {
  if (!id) return;
  try { await db.query('UPDATE enquiries SET notification_status=$1 WHERE id=$2', [status, id]); }
  catch (_) { console.error('enquiry_notification_status_failed'); }
}

module.exports = { attribution, ensureSchema, notification };
