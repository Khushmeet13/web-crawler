'use strict';

const { scoreContentQuality } = require('../crawler/qualityScore');

const NATURAL_ENGLISH = `The quick brown fox jumps over the lazy dog every
morning before the sun rises fully above the hills. It has become a habit
that the local farmers have come to expect, and they often pause their
work to watch it run through the tall grass near the old wooden fence
that marks the edge of the property. Over time, this small ritual has
become something of a local legend, retold at gatherings and remembered
fondly by those who have lived here the longest.`;

const KEYWORD_STUFFED = new Array(100)
  .fill('buy cheap shoes online best price shoes')
  .join(' ');

const RANDOM_TOKENS = 'xk9 zq3 vw7 mn2 pl5 rt8 bc1 dh4 fg6 jk0'.repeat(20);

test('natural English prose scores reasonably high', () => {
  const result = scoreContentQuality(NATURAL_ENGLISH, NATURAL_ENGLISH);
  expect(result.score).toBeGreaterThan(0.5);
  expect(result.reason).toBeNull();
});

test('keyword-stuffed repetitive text scores low on repetition', () => {
  const result = scoreContentQuality(KEYWORD_STUFFED, KEYWORD_STUFFED);
  expect(result.signals.repetitionScore).toBeLessThan(0.3);
});

test('very short text is flagged as too_short rather than scored normally', () => {
  const result = scoreContentQuality('Hello world.', 'Hello world.');
  expect(result.reason).toBe('too_short');
  expect(result.score).toBeLessThan(0.5);
});

test('non-English-like token soup scores low on language confidence', () => {
  const result = scoreContentQuality(RANDOM_TOKENS, RANDOM_TOKENS);
  expect(result.signals.languageConfidence).toBeLessThan(0.3);
});

test('boilerplate ratio reflects clean vs raw text length', () => {
  const raw = `${NATURAL_ENGLISH} NAV HOME ABOUT CONTACT FOOTER COPYRIGHT`;
  const result = scoreContentQuality(NATURAL_ENGLISH, raw);
  expect(result.signals.boilerplateRatio).toBeLessThan(1);
  expect(result.signals.boilerplateRatio).toBeGreaterThan(0);
});

test('returns all expected signal fields', () => {
  const result = scoreContentQuality(NATURAL_ENGLISH, NATURAL_ENGLISH);
  expect(result.signals).toHaveProperty('boilerplateRatio');
  expect(result.signals).toHaveProperty('repetitionScore');
  expect(result.signals).toHaveProperty('languageConfidence');
  expect(result.signals).toHaveProperty('wordLengthScore');
  expect(result.signals).toHaveProperty('wordCount');
});
