'use strict';

const crypto = require('crypto');
const { Fetcher } = require('./fetcher');
const { Frontier } = require('./frontier');
const { RobotsCache } = require('./robots');
const { parseHtml } = require('./parser');
const { buildExtractors } = require('./extractors');
const { Priority } = require('./models');
const { computeSimhash, isNearDuplicate } = require('./simhash');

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
      robotsBlocked: 0,
      bytesDownloaded: 0,
      urlsDiscovered: 0,
    };

    this.pagesDone = 0;
    this.contentHashes = new Set();
    this.simhashes = [];
    this.simhashThreshold = config.simhashThreshold ?? 4;
    this.stop = false;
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
          continue;
        }

        const delay = await robots.crawlDelay(item.host, scheme);
        if (delay) {
          frontier.setHostDelay(item.host, Math.max(delay, this.config.minDelay ?? 1));
        }

        const result = await fetcher.fetch(item.url);

        if (result.error === 'skipped_non_html') {
          this.stats.pagesSkipped++;
          await this.state.markVisited(item.url, result.status);
          continue;
        }
        if (result.error || result.status >= 400 || !result.content) {
          this.stats.pagesFailed++;
          await this.state.markVisited(item.url, result.status);
          continue;
        }

        this.stats.pagesFetched++;
        this.stats.bytesDownloaded += Buffer.byteLength(result.content, 'utf-8');
        await this.state.markVisited(item.url, result.status);
        this.pagesDone++;

        const page = parseHtml(result.content, result.finalUrl);

        if (this._isExactDuplicate(page.cleanText)) {
          this.stats.duplicatesSkipped++;
          continue;
        }
        if ((this.config.nearDupCheck ?? true) && this._isNearDuplicate(page.cleanText)) {
          this.stats.duplicatesSkipped++;
          continue;
        }

        for (const extractor of this.extractors) {
          const data = extractor.extract(page, item.url);
          // eslint-disable-next-line no-await-in-loop
          await this.storage.save(extractor.name, item.url, data);
        }

        if (item.depth < this.maxDepth) {
          for (const link of page.links) {
            const added = frontier.add(link, {
              priority: Priority.MEDIUM,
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

    return this.stats;
  }
}

module.exports = { Crawler };
