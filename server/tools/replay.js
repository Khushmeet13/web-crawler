'use strict';

/**
 * Re-runs extraction against previously-stored raw HTML, without
 * re-fetching anything from the web. Use this after changing
 * extractors.js (a bug fix, a new field, better chunking) to regenerate
 * output from an existing crawl's raw HTML — much faster than
 * re-crawling, doesn't cost target sites any new requests, and can
 * reproduce results from a page exactly as it was when it was crawled
 * (a live re-crawl might get a since-edited version of the page, or a
 * 404 if it's gone).
 *
 * Usage:
 *   node tools/replay.js <rawHtmlDir> <outputDir> [mode]
 *
 * Example:
 *   node tools/replay.js ./raw-html ./output-v2 llm
 */
const { RawHtmlStorage } = require('../crawler/storage/rawHtmlStorage');
const { LocalFileStorage } = require('../crawler/storage/localFileStorage');
const { parseHtml } = require('../crawler/parser');
const { buildExtractors } = require('../crawler/extractors');

async function replay(rawHtmlDir, outputDir, mode = 'all') {
  const rawStorage = new RawHtmlStorage(rawHtmlDir);
  const outputStorage = new LocalFileStorage(outputDir);
  const extractors = buildExtractors(mode);

  let processed = 0;
  let failed = 0;

  for (const record of rawStorage.listAll()) {
    try {
      const page = parseHtml(record.html, record.url);
      for (const extractor of extractors) {
        const data = extractor.extract(page, record.url);
        // eslint-disable-next-line no-await-in-loop
        await outputStorage.save(extractor.name, record.url, data);
      }
      processed += 1;
    } catch (err) {
      console.error(`Failed to replay ${record.url}:`, err.message);
      failed += 1;
    }
  }

  return { processed, failed };
}

if (require.main === module) {
  const [, , rawHtmlDir, outputDir, mode] = process.argv;
  if (!rawHtmlDir || !outputDir) {
    console.error('Usage: node tools/replay.js <rawHtmlDir> <outputDir> [mode]');
    process.exit(1);
  }
  replay(rawHtmlDir, outputDir, mode || 'all').then((result) => {
    console.log(JSON.stringify(result, null, 2));
  });
}

module.exports = { replay };
