'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

/**
 * Stores raw fetched HTML separately from extracted data. This is what
 * makes replay.js possible: if `extractors.js` changes (a bug fix, a new
 * field, a better chunking strategy), you can re-run extraction against
 * already-fetched pages without re-crawling the web — which is slower,
 * costs the target sites more requests, and can never reproduce a page
 * exactly as it was at crawl time if it's changed since.
 *
 * Same `save`/`load` shape regardless of backend so this can move to S3
 * later (see docs/ARCHITECTURE.md) without touching call sites.
 */
class RawHtmlStorage {
  constructor(outputDir) {
    this.outputDir = outputDir;
    fs.mkdirSync(outputDir, { recursive: true });
  }

  _pathFor(url) {
    const domain = new URL(url).host || 'unknown';
    const hash = crypto.createHash('sha1').update(url).digest('hex').slice(0, 16);
    return { dir: path.join(this.outputDir, domain), file: `${hash}.json` };
  }

  async save(url, html, meta = {}) {
    const { dir, file } = this._pathFor(url);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, file), JSON.stringify({ url, html, meta, savedAt: Date.now() }));
  }

  async load(url) {
    const { dir, file } = this._pathFor(url);
    const fullPath = path.join(dir, file);
    if (!fs.existsSync(fullPath)) return null;
    return JSON.parse(fs.readFileSync(fullPath, 'utf-8'));
  }

  /** Iterate every stored raw page — used by replay.js to re-process
   * an entire prior crawl's raw HTML in one pass. */
  * listAll() {
    if (!fs.existsSync(this.outputDir)) return;
    for (const domain of fs.readdirSync(this.outputDir)) {
      const domainDir = path.join(this.outputDir, domain);
      if (!fs.statSync(domainDir).isDirectory()) continue;
      for (const file of fs.readdirSync(domainDir)) {
        const fullPath = path.join(domainDir, file);
        yield JSON.parse(fs.readFileSync(fullPath, 'utf-8'));
      }
    }
  }
}

module.exports = { RawHtmlStorage };
