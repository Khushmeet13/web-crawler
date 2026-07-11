'use strict';

/**
 * When a site redesigns its HTML, an extractor built against the old
 * structure doesn't crash — it just silently starts pulling garbage (an
 * empty title, boilerplate mistaken for content, a mostly-empty
 * clean-text). Nobody notices until someone eventually looks at the
 * output. This tracks each domain's typical extraction "shape" over
 * time and flags a page whose shape suddenly looks abnormal for that
 * domain — turning extraction quality into an observable, alertable
 * metric instead of a silent black box.
 *
 * Uses a simple running mean + variance (Welford's algorithm) per
 * domain rather than storing full history — O(1) memory per domain
 * regardless of how many pages from it have been crawled.
 */
class ExtractionHealthTracker {
  constructor({ minSamplesBeforeChecking = 5, deviationThreshold = 3 } = {}) {
    this.minSamplesBeforeChecking = minSamplesBeforeChecking;
    this.deviationThreshold = deviationThreshold;
    this.domainStats = new Map(); // domain -> { count, mean, m2 (for variance) }
  }

  _getStats(domain) {
    if (!this.domainStats.has(domain)) {
      this.domainStats.set(domain, { count: 0, mean: 0, m2: 0 });
    }
    return this.domainStats.get(domain);
  }

  /**
   * Call once per successfully-parsed page. `ratio` is expected to be
   * the boilerplate ratio (clean text length / raw text length) from
   * qualityScore.js, but any bounded 0-1 shape metric works.
   *
   * Returns `{ driftSuspected, domainMean, sampleCount, zScore }`.
   * Always updates the domain's running stats, even when a page IS
   * flagged — a genuine site-wide redesign should become the new normal
   * quickly rather than being flagged forever.
   */
  check(domain, ratio) {
    const stats = this._getStats(domain);
    const priorCount = stats.count;
    const priorMean = stats.mean;

    // Welford's online algorithm — numerically stable running mean/variance.
    stats.count += 1;
    const delta = ratio - stats.mean;
    stats.mean += delta / stats.count;
    const delta2 = ratio - stats.mean;
    stats.m2 += delta * delta2;

    if (priorCount < this.minSamplesBeforeChecking) {
      return { driftSuspected: false, domainMean: stats.mean, sampleCount: stats.count, zScore: 0 };
    }

    const variance = stats.m2 / Math.max(1, stats.count - 1);
    const stdDev = Math.sqrt(variance) || 0.01; // avoid divide-by-zero for a perfectly stable domain
    const zScore = Math.abs(ratio - priorMean) / stdDev;

    return {
      driftSuspected: zScore > this.deviationThreshold,
      domainMean: Math.round(stats.mean * 1000) / 1000,
      sampleCount: stats.count,
      zScore: Math.round(zScore * 100) / 100,
    };
  }
}

module.exports = { ExtractionHealthTracker };
