/* Current-tab enquiry attribution. No cookies, visitor IDs, query values or form contents. */
(function () {
  'use strict';
  var key = 'vpi.enquiry-attribution.v1';
  var now = Date.now();
  var canonical = document.querySelector('link[rel="canonical"]');
  var robots = document.querySelector('meta[name="robots"]');
  if (!canonical || (robots && /noindex/i.test(robots.content))) return;
  var page;
  try { page = new URL(canonical.href); } catch (_) { return; }
  // Canonicals remain on the production host during local preview/testing too.
  if (page.origin !== 'https://visionperformanceinc.ca') return;
  var source = 'direct';
  var query = new URLSearchParams(location.search);
  var medium = (query.get('utm_medium') || '').toLowerCase();
  if (query.has('gclid') || query.has('msclkid') || /^(cpc|ppc|paid|paidsearch|paid-social)$/.test(medium)) source = 'paid';
  else if (medium === 'email') source = 'email';
  else if (/^(social|social-media)$/.test(medium)) source = 'social';
  else if (document.referrer) {
    try {
      var host = new URL(document.referrer).hostname.toLowerCase();
      if (host === location.hostname) source = 'unknown';
      else if (/^(www\.)?google\.(com|ca|co\.uk)$/.test(host)) source = 'google-search';
      else if (/^(www\.)?bing\.com$/.test(host)) source = 'bing-search';
      else if (/^(www\.)?(duckduckgo\.com|search\.yahoo\.com|search\.brave\.com)$/.test(host)) source = 'other-search';
      else source = 'referral';
    } catch (_) { source = 'unknown'; }
  }
  var current = { landingPath: page.pathname, channel: source, expiresAt: now + 30 * 60 * 1000 };
  try {
    var saved = JSON.parse(sessionStorage.getItem(key) || 'null');
    // A new external/campaign arrival starts a new attribution window in the same tab.
    if (saved && saved.expiresAt > now && saved.expiresAt <= now + 30 * 60 * 1000 &&
        typeof saved.landingPath === 'string' && saved.landingPath.charAt(0) === '/' &&
        !query.has('utm_medium') && !query.has('gclid') && !query.has('msclkid') &&
        (!document.referrer || new URL(document.referrer).origin === location.origin)) current = saved;
    sessionStorage.setItem(key, JSON.stringify(current));
  } catch (_) { /* attribution still works on this page when storage is unavailable */ }
  var form = document.querySelector('[data-contact-form]');
  if (!form) return;
  form.elements.landingPath.value = current.landingPath;
  form.elements.acquisitionChannel.value = current.channel;
})();
