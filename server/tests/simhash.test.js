'use strict';

const { computeSimhash, hammingDistance, isNearDuplicate } = require('../crawler/simhash');

const ARTICLE_A = `Scientists have discovered a new method for detecting
exoplanets using gravitational lensing. The technique could reveal
thousands of new worlds in the coming decade.`;

const ARTICLE_A_REPUBLISHED = `Scientists have discovered a new method for
detecting exoplanets using gravitational lensing. The technique could
reveal thousands of new worlds in the coming decade. Published Monday.`;

const ARTICLE_B = `The city council approved a new budget for road
maintenance this year. Residents can expect construction to begin in
several neighborhoods starting next month.`;

test('identical text has zero hamming distance', () => {
  const h1 = computeSimhash(ARTICLE_A);
  const h2 = computeSimhash(ARTICLE_A);
  expect(hammingDistance(h1, h2)).toBe(0);
});

test('near-duplicate text is detected', () => {
  const h1 = computeSimhash(ARTICLE_A);
  const h2 = computeSimhash(ARTICLE_A_REPUBLISHED);
  expect(isNearDuplicate(h1, h2, 8)).toBe(true);
});

test('unrelated text is not flagged as duplicate', () => {
  const h1 = computeSimhash(ARTICLE_A);
  const h2 = computeSimhash(ARTICLE_B);
  expect(isNearDuplicate(h1, h2, 4)).toBe(false);
});

test('empty text returns zero hash', () => {
  expect(computeSimhash('')).toBe(0n);
});
