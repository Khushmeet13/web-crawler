'use strict';

const crypto = require('crypto');
const { Fetcher } = require('./fetcher');
const { Frontier } = require('./frontier');
const { RobotsCache } = require('./robots');
const { parseHtml } = require('./parser');
const { buildExtractors } = require('./extractors');
const { Priority } = require('./models');
const { computeSimhash, isNearDuplicate } = require('./simhash');
const { AdaptivePoliteness } = require('./adaptivePoliteness');
const { scoreContentQuality } = require('./qualityScore');
const { SemanticDedup } = require('./semanticDedup');
const { detectLicenseSignal } = require('./licenseDetector');
const { ExtractionHealthTracker } = require('./extractionHealth');
const { DecisionLog } = require('./decisionLog');
const { HostBudgetTracker } = require('./hostBudget');
const { RawHtmlStorage } = require('./storage/rawHtmlStorage');

class Crawler {
  constructor(config, storage, state) {
    this.config = config;
    this.storage = storage;
    this.state = state;
    this.extractors = buildExtractors(config.mode || 'all');
    this.maxPages = config.maxPages ?? 500;
    this.maxDepth = config.maxDepth ?? 3;

    this.stats = {
      pagesFetched: 0,
      pagesFailed: 0,
      pagesSkipped: 0,
      duplicatesSkipped: 0,
      semanticDuplicatesSkipped: 0,
      lowQualitySkipped: 0,
      robotsBlocked: 0,
      bytesDownloaded: 0,
      urlsDiscovered: 0,
      schemaDriftFlags: 0,
      hostsDeprioritized: 0,
    };

    this.pagesDone = 0;
    this.contentHashes = new Set();
    this.simhashes = [];
    this.simhashThreshold = config.simhashThreshold ?? 4;
    this.stop = false;

    // ── Enhancements ──────────────────────────────────────────────────
    this.adaptivePoliteness = new AdaptivePoliteness({ minDelay: config.minDelay ?? 0.5 });
    this.semanticDedup = new SemanticDedup({
      similarityThreshold: config.semanticSimilarityThreshold ?? 0.85,
    });
    this.extractionHealth = new ExtractionHealthTracker();
    this.decisionLog = new DecisionLog();
    this.hostBudget = new HostBudgetTracker({ lowYieldThreshold: config.lowYieldThreshold ?? 0.7 });
    // Quality filtering is opt-in — a threshold of 0 (default) never filters.
    this.qualityThreshold = config.qualityThreshold ?? 0;
    this.rawHtmlStorage = config.saveRawHtml
      ? new RawHtmlStorage(config.rawHtmlDir || 'raw-html')
      : null;
  }

  _isExactDuplicate(text) {
    const digest = crypto.createHash('sha256').update(text).digest('hex');
    if (this.contentHashes.has(digest)) return true;
    this.contentHashes.add(digest);
    return false;
  }

  _isNearDuplicate(text) {
    const fingerprint = computeSimhash(text);
    for (const existing of this.simhashes) {
      if (isNearDuplicate(fingerprint, existing, this.simhashThreshold)) return true;
    }
    this.simhashes.push(fingerprint);
    return false;
  }

  async _worker(frontier, fetcher, robots) {
    while (!this.stop) {
      if (this.pagesDone >= this.maxPages) {
        this.stop = true;
        break;
      }

      const item = await frontier.getNext();
      if (!item) break;

      try {
        const parsedUrl = new URL(item.url);
        const scheme = parsedUrl.protocol.replace(':', '');

        const allowed = await robots.isAllowed(item.url, scheme, item.host);
        if (!allowed) {
          this.stats.robotsBlocked++;
          this.decisionLog.record(item.url, 'skip', 'robots_disallowed');
          continue;
        }

        const result = await fetcher.fetch(item.url);

        // ── Enhancement #1: adaptive politeness ────────────────────────
        // Learn this host's tolerance from how it just responded, rather
        // than relying solely on a static configured delay. robots.txt's
        // Crawl-delay (if declared) is still respected as a hard floor.
        const robotsDelay = await robots.crawlDelay(item.host, scheme);
        this.adaptivePoliteness.recordOutcome(item.host, {
          status: result.status,
          timedOut: Boolean(result.error) && result.status === 0,
        });
        const adaptiveDelay = this.adaptivePoliteness.getDelay(item.host);
        frontier.setHostDelay(
          item.host,
          Math.max(robotsDelay || 0, adaptiveDelay, this.config.minDelay ?? 0.5)
        );

        if (result.error === 'skipped_non_html') {
          this.stats.pagesSkipped++;
          await this.state.markVisited(item.url, result.status);
          continue;
        }
        if (result.error || result.status >= 400 || !result.content) {
          this.stats.pagesFailed++;
          await this.state.markVisited(item.url, result.status);
          this.decisionLog.record(item.url, 'fail', 'fetch_error', { status: result.status, error: result.error });
          continue;
        }

        this.stats.pagesFetched++;
        this.stats.bytesDownloaded += Buffer.byteLength(result.content, 'utf-8');
        await this.state.markVisited(item.url, result.status);
        this.pagesDone++;

        // ── Enhancement #7: optional raw HTML preservation for replay ──
        if (this.rawHtmlStorage) {
          await this.rawHtmlStorage.save(item.url, result.content, { status: result.status });
        }

        const page = parseHtml(result.content, result.finalUrl);

        if (this._isExactDuplicate(page.cleanText)) {
          this.stats.duplicatesSkipped++;
          this.decisionLog.record(item.url, 'skip', 'exact_duplicate');
          this.hostBudget.record(item.host, true);
          continue;
        }
        if ((this.config.nearDupCheck ?? true) && this._isNearDuplicate(page.cleanText)) {
          this.stats.duplicatesSkipped++;
          this.decisionLog.record(item.url, 'skip', 'near_duplicate');
          this.hostBudget.record(item.host, true);
          continue;
        }

        // ── Enhancement #2: semantic (not just syntactic) dedup ────────
        const semanticResult = this.semanticDedup.check(item.url, page.cleanText);
        if (semanticResult.isDuplicate) {
          this.stats.semanticDuplicatesSkipped++;
          this.decisionLog.record(item.url, 'skip', 'semantic_duplicate', semanticResult);
          this.hostBudget.record(item.host, true);
          continue;
        }

        // ── Enhancement #3: content quality scoring ────────────────────
        const quality = scoreContentQuality(page.cleanText, page.rawText);

        // ── Enhancement #5: schema-drift / self-healing extractor check ─
        const drift = this.extractionHealth.check(item.host, quality.signals.boilerplateRatio);
        if (drift.driftSuspected) {
          this.stats.schemaDriftFlags++;
          this.decisionLog.record(item.url, 'flag', 'schema_drift_suspected', drift);
        }

        if (quality.score < this.qualityThreshold) {
          this.stats.lowQualitySkipped++;
          this.decisionLog.record(item.url, 'skip', 'low_quality', quality);
          this.hostBudget.record(item.host, true);
          continue;
        }

        // ── Enhancement #4: license/copyright signal detection ─────────
        const license = detectLicenseSignal({
          links: page.links,
          metaTags: page.metaTags,
          rawText: page.rawText,
        });

        this.hostBudget.record(item.host, false);

        for (const extractor of this.extractors) {
          const data = extractor.extract(page, item.url);
          data.qualityScore = quality.score;
          data.licenseSignal = license.signal;
          // eslint-disable-next-line no-await-in-loop
          await this.storage.save(extractor.name, item.url, data);
        }

        if (item.depth < this.maxDepth) {
          // ── Enhancement #8: cost-aware crawl budget ───────────────────
          // A host whose recent pages were mostly duplicates/low-quality
          // gets its newly-discovered links demoted rather than crawled
          // at the same priority as a host that's still yielding fresh,
          // useful content.
          const hostIsLowYield = this.hostBudget.isLowYield(item.host);
          if (hostIsLowYield) {
            this.stats.hostsDeprioritized++;
            this.decisionLog.record(item.url, 'deprioritize_links', 'host_low_yield', {
              yieldRate: this.hostBudget.yieldRate(item.host),
            });
          }

          for (const link of page.links) {
            const added = frontier.add(link, {
              priority: hostIsLowYield ? Priority.LOW : Priority.MEDIUM,
              depth: item.depth + 1,
              discoveredFrom: item.url,
            });
            if (added) this.stats.urlsDiscovered++;
          }
        }
      } finally {
        frontier.taskDone();
      }
    }
  }

  async run(seedUrls) {
    const userAgent = this.config.userAgent || 'MyCrawler/1.0 (+https://example.com/bot-info)';
    const seenUrls = await this.state.loadVisitedUrls();

    const frontier = new Frontier({ defaultDelay: this.config.minDelay ?? 1, seenUrls });
    const fetcher = new Fetcher(userAgent, {
      maxRetries: this.config.maxRetries ?? 3,
      timeoutMs: (this.config.timeout ?? 15) * 1000,
    });
    const robots = new RobotsCache(userAgent);

    for (const url of seedUrls) {
      frontier.add(url, { priority: Priority.HIGH, depth: 0 });
    }

    const concurrency = this.config.concurrency ?? 10;
    const workers = Array.from({ length: concurrency }, () => this._worker(frontier, fetcher, robots));
    await Promise.all(workers);

    return {
      ...this.stats,
      adaptiveDelays: this.adaptivePoliteness.snapshot(),
      decisionSummary: this.decisionLog.summary(),
    };
  }
}

module.exports = { Crawler };
