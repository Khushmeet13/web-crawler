'use strict';

const VisitedUrl = require('../models/VisitedUrl');

/**
 * Persists which URLs have already been fetched, using MongoDB, so a
 * crawl can be resumed later without re-fetching everything. Requires an
 * active Mongoose connection.
 */
class MongoCrawlState {
  // eslint-disable-next-line class-methods-use-this
  async loadVisitedUrls() {
    const docs = await VisitedUrl.find({}, 'url').lean();
    return docs.map((d) => d.url);
  }

  // eslint-disable-next-line class-methods-use-this
  async markVisited(url, status) {
    await VisitedUrl.findOneAndUpdate({ url }, { url, status }, { upsert: true });
  }
}

/**
 * In-memory crawl state — no persistence across restarts, but requires no
 * database at all. Useful for local testing/dev and for the smoke tests
 * in this repo, mirroring the same interface as MongoCrawlState.
 */
class InMemoryCrawlState {
  constructor() {
    this.visited = new Map();
  }

  // eslint-disable-next-line class-methods-use-this, require-await
  async loadVisitedUrls() {
    return Array.from(this.visited.keys());
  }

  // eslint-disable-next-line require-await
  async markVisited(url, status) {
    this.visited.set(url, status);
  }
}

module.exports = { MongoCrawlState, InMemoryCrawlState };
