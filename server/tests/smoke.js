'use strict';

// Standalone smoke test: runs the full crawler engine (frontier, fetcher,
// robots, parser, extractors) against a local HTTP server using
// LocalFileStorage + InMemoryCrawlState — no MongoDB required. This is
// what was actually executed to validate the port; see README.md.

const { Crawler } = require('../crawler/scheduler');
const { LocalFileStorage } = require('../crawler/storage/localFileStorage');
const { InMemoryCrawlState } = require('../crawler/state');

async function main() {
  const seedUrl = process.argv[2] || 'http://127.0.0.1:8941/index.html';
  const outputDir = process.argv[3] || './smoke-output';

  const storage = new LocalFileStorage(outputDir);
  const state = new InMemoryCrawlState();

  const crawler = new Crawler(
    { mode: 'all', maxPages: 10, maxDepth: 3, concurrency: 3, minDelay: 0.1 },
    storage,
    state
  );

  const stats = await crawler.run([seedUrl]);
  console.log(JSON.stringify(stats, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
