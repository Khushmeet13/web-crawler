'use strict';

const { BloomFilter } = require('../crawler/bloom');

test('basic membership check works', () => {
  const bf = new BloomFilter(1000);
  bf.add('https://example.com/a');
  expect(bf.has('https://example.com/a')).toBe(true);
  expect(bf.has('https://example.com/never-added')).toBe(false);
});

test('no false negatives across many items', () => {
  const bf = new BloomFilter(1000);
  const urls = Array.from({ length: 500 }, (_, i) => `https://example.com/page-${i}`);
  urls.forEach((u) => bf.add(u));
  urls.forEach((u) => expect(bf.has(u)).toBe(true));
});
