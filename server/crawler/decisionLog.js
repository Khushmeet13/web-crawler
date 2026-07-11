'use strict';

/**
 * The crawl loop makes a lot of silent decisions — this URL was skipped
 * because robots.txt disallowed it, that one because it was an exact
 * duplicate, another because it looked semantically identical to a page
 * crawled ten minutes ago. Without this, all of that reasoning
 * evaporates the moment the process moves on — "why didn't page X get
 * crawled" becomes an unanswerable question after the fact.
 *
 * A bounded ring buffer, not unbounded storage — this is a debugging/
 * observability aid for a single job, not a permanent audit log. For
 * long-term compliance auditing, persist entries to Mongo instead (swap
 * `record()`'s destination, same interface).
 */
class DecisionLog {
  constructor({ maxEntries = 2000 } = {}) {
    this.maxEntries = maxEntries;
    this.entries = [];
  }

  record(url, decision, reason, detail = null) {
    this.entries.push({ url, decision, reason, detail, at: Date.now() });
    if (this.entries.length > this.maxEntries) {
      this.entries.shift();
    }
  }

  /** All logged decisions for a specific URL, most recent first. */
  forUrl(url) {
    return this.entries.filter((e) => e.url === url).reverse();
  }

  /** Counts grouped by reason — e.g. { robots_blocked: 12, exact_duplicate: 3 }. */
  summary() {
    const counts = {};
    for (const entry of this.entries) {
      const key = `${entry.decision}:${entry.reason}`;
      counts[key] = (counts[key] || 0) + 1;
    }
    return counts;
  }

  recent(limit = 50) {
    return this.entries.slice(-limit).reverse();
  }
}

module.exports = { DecisionLog };
