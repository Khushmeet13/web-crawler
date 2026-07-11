'use strict';

/**
 * Priority in frontier.js is a static number set at add() time. This
 * makes it dynamic and economics-driven: if a host's last N pages were
 * mostly duplicates or low-quality content, its "yield" is low, and
 * further crawling from it should be deprioritized automatically —
 * rather than continuing to spend the same crawl budget on a host that
 * has stopped producing anything new or useful.
 *
 * Tracks a rolling window per host (not a lifetime average) so a host
 * that WAS low-yield but has since published fresh content can recover
 * its priority — this deliberately avoids permanently blacklisting a
 * host from one bad batch of pages.
 */
class HostBudgetTracker {
  constructor({ windowSize = 20, lowYieldThreshold = 0.7 } = {}) {
    this.windowSize = windowSize;
    this.lowYieldThreshold = lowYieldThreshold;
    this.hostOutcomes = new Map(); // host -> array of booleans (true = was duplicate/low-quality)
  }

  /** Call once per fetched page for that host. `wasLowValue` should be
   * true if the page was an exact/near/semantic duplicate, or scored
   * very low on content quality. */
  record(host, wasLowValue) {
    if (!this.hostOutcomes.has(host)) this.hostOutcomes.set(host, []);
    const outcomes = this.hostOutcomes.get(host);
    outcomes.push(wasLowValue);
    if (outcomes.length > this.windowSize) outcomes.shift();
  }

  /** Fraction of the host's recent pages that were low-value, 0-1. */
  yieldRate(host) {
    const outcomes = this.hostOutcomes.get(host);
    if (!outcomes || outcomes.length === 0) return 0;
    const lowValueCount = outcomes.filter(Boolean).length;
    return lowValueCount / outcomes.length;
  }

  isLowYield(host) {
    const outcomes = this.hostOutcomes.get(host);
    if (!outcomes || outcomes.length < Math.min(5, this.windowSize)) return false; // not enough data yet
    return this.yieldRate(host) >= this.lowYieldThreshold;
  }
}

module.exports = { HostBudgetTracker };
