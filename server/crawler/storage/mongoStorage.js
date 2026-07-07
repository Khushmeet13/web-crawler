'use strict';

const CrawledDocument = require('../../models/CrawledDocument');

/**
 * MongoDB storage adapter — implements the same `save(mode, url, data)`
 * interface as LocalFileStorage, so the scheduler doesn't need to know or
 * care which backend it's writing to. Requires an active Mongoose
 * connection (see server.js).
 */
class MongoStorage {
  // eslint-disable-next-line class-methods-use-this
  async save(mode, url, data) {
    await CrawledDocument.findOneAndUpdate(
      { mode, url },
      { mode, url, data },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
  }
}

module.exports = { MongoStorage };
