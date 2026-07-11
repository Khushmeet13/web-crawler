'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

/**
 * Writes one JSON file per (mode, url) under outputDir/mode/domain/hash.json.
 * Zero external dependencies — useful for local testing/dev without a
 * MongoDB instance running, and as a reference for the storage interface
 * that MongoStorage also implements: `async save(mode, url, data)`.
 */
class LocalFileStorage {
  constructor(outputDir) {
    this.outputDir = outputDir;
    fs.mkdirSync(outputDir, { recursive: true });
  }

  async save(mode, url, data) {
    const domain = new URL(url).host || 'unknown';
    const hash = crypto.createHash('sha1').update(url).digest('hex').slice(0, 16);
    const dir = path.join(this.outputDir, mode, domain);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${hash}.json`), JSON.stringify(data, null, 2));
  }
}

module.exports = { LocalFileStorage };
