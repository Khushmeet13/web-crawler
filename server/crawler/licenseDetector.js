'use strict';

/**
 * Detects license signals on a page — separate from robots.txt, which
 * only governs whether a crawler may FETCH a page, not whether its
 * content may legally be used for something like LLM training. This is
 * directly relevant to the current AI-training-data copyright debate:
 * a page can be fully crawlable per robots.txt while still being "all
 * rights reserved" content that shouldn't feed a training corpus.
 *
 * Heuristic-only — this is a signal to filter/flag on, not a legal
 * determination. Always have a human review before using crawled
 * content for training at any real scale.
 */

const CC_URL_PATTERN = /creativecommons\.org\/(licenses|publicdomain)\/([a-z0-9.-]+)/i;
const ALL_RIGHTS_RESERVED_PATTERN = /all\s+rights\s+reserved|©\s*\d{4}.*(all rights reserved)?/i;
const TOS_LINK_PATTERN = /terms\s*(of\s*(service|use))?|conditions\s*of\s*use/i;

function detectLicenseSignal({ links = [], metaTags = {}, rawText = '' }) {
  // 1. Explicit <link rel="license"> or an anchor pointing at
  //    creativecommons.org — the strongest, most explicit signal.
  const ccLink = links.find((href) => CC_URL_PATTERN.test(href));
  if (ccLink) {
    const match = ccLink.match(CC_URL_PATTERN);
    return {
      signal: 'cc-licensed',
      detail: match ? `${match[1]}/${match[2]}` : ccLink,
      source: 'link',
    };
  }

  // 2. A license declared via meta tags (some sites use a `license` or
  //    `dc.rights` meta name).
  const metaLicense = metaTags.license || metaTags['dc.rights'];
  if (metaLicense && CC_URL_PATTERN.test(metaLicense)) {
    return { signal: 'cc-licensed', detail: metaLicense, source: 'meta' };
  }

  // 3. Explicit "all rights reserved" text — common in footers.
  if (ALL_RIGHTS_RESERVED_PATTERN.test(rawText)) {
    return { signal: 'all-rights-reserved', detail: null, source: 'text' };
  }

  // 4. A Terms of Service link exists but no explicit license — treat
  //    as "has terms, check them manually" rather than assuming
  //    either permissive or restrictive.
  const tosLink = links.find((href) => TOS_LINK_PATTERN.test(href));
  if (tosLink) {
    return { signal: 'has-terms-unclear', detail: tosLink, source: 'link' };
  }

  return { signal: 'unknown', detail: null, source: null };
}

module.exports = { detectLicenseSignal };
