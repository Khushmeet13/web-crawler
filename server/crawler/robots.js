'use strict';

const axios = require('axios');

/**
 * Fetches and caches robots.txt per host with a TTL, so we don't re-fetch
 * it for every single page on a site. Implements a longest-matching-prefix
 * Allow/Disallow check, which covers the common cases — full wildcard
 * (`*`) and end-anchor (`$`) patterns from the extended robots.txt spec
 * are not implemented; see docs/ARCHITECTURE.md for the known limitation.
 */
class RobotsCache {
  constructor(userAgent, ttlMs = 3600_000) {
    this.userAgent = userAgent;
    this.ttlMs = ttlMs;
    this.cache = new Map(); // host -> { rules, crawlDelay, fetchedAt }
    this.pending = new Map(); // host -> in-flight fetch promise
  }

  async _fetch(host, scheme) {
    const robotsUrl = `${scheme}://${host}/robots.txt`;
    const rules = { disallow: [], allow: [] };
    let crawlDelay = null;
    try {
      const res = await axios.get(robotsUrl, { timeout: 10000, validateStatus: () => true });
      if (res.status === 200 && typeof res.data === 'string') {
        let applies = false;
        for (const rawLine of res.data.split('\n')) {
          const line = rawLine.split('#')[0].trim();
          if (!line) continue;
          const colonIdx = line.indexOf(':');
          if (colonIdx === -1) continue;
          const key = line.slice(0, colonIdx).trim().toLowerCase();
          const value = line.slice(colonIdx + 1).trim();

          if (key === 'user-agent') {
            applies = value === '*' || value.toLowerCase() === this.userAgent.toLowerCase();
          } else if (applies && key === 'disallow' && value) {
            rules.disallow.push(value);
          } else if (applies && key === 'allow' && value) {
            rules.allow.push(value);
          } else if (applies && key === 'crawl-delay') {
            const parsed = parseFloat(value);
            if (!Number.isNaN(parsed)) crawlDelay = parsed;
          }
        }
      }
    } catch {
      // No robots.txt, or host unreachable => allow everything by convention.
    }
    return { rules, crawlDelay, fetchedAt: Date.now() };
  }

  async _getEntry(host, scheme) {
    const cached = this.cache.get(host);
    if (cached && Date.now() - cached.fetchedAt < this.ttlMs) return cached;

    if (this.pending.has(host)) return this.pending.get(host);

    const promise = this._fetch(host, scheme).then((entry) => {
      this.cache.set(host, entry);
      this.pending.delete(host);
      return entry;
    });
    this.pending.set(host, promise);
    return promise;
  }

  async isAllowed(url, scheme, host) {
    const entry = await this._getEntry(host, scheme);
    const path = new URL(url).pathname || '/';

    let allowed = true;
    let bestMatchLength = -1;
    for (const rule of entry.rules.disallow) {
      if (path.startsWith(rule) && rule.length > bestMatchLength) {
        allowed = false;
        bestMatchLength = rule.length;
      }
    }
    for (const rule of entry.rules.allow) {
      if (path.startsWith(rule) && rule.length > bestMatchLength) {
        allowed = true;
        bestMatchLength = rule.length;
      }
    }
    return allowed;
  }

  async crawlDelay(host, scheme) {
    const entry = await this._getEntry(host, scheme);
    return entry.crawlDelay;
  }
}

module.exports = { RobotsCache };
