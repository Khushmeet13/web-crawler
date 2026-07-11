'use strict';

const { SemanticDedup } = require('../crawler/semanticDedup');

const ARTICLE_ORIGINAL = `The city council voted yesterday to approve a new
budget for road maintenance across the downtown area. Officials say
construction will begin within the next few months and should improve
traffic flow significantly once completed.`;

const ARTICLE_PARAPHRASED = `Downtown road maintenance will get a funding
boost after the city council approved a new budget yesterday. City
officials expect construction to start in the coming months, which should
help ease traffic congestion once finished.`;

const ARTICLE_UNRELATED = `A local bakery has introduced a new line of
sourdough bread made with an old family recipe passed down for three
generations. Customers have been lining up since the announcement.`;

test('flags near-identical text as a duplicate', () => {
  const dedup = new SemanticDedup({ similarityThreshold: 0.6 });
  dedup.check('https://a.com/1', ARTICLE_ORIGINAL);
  const result = dedup.check('https://a.com/1-copy', ARTICLE_ORIGINAL);
  expect(result.isDuplicate).toBe(true);
  expect(result.similarTo).toBe('https://a.com/1');
});

test('does not flag completely unrelated articles', () => {
  const dedup = new SemanticDedup({ similarityThreshold: 0.6 });
  dedup.check('https://a.com/1', ARTICLE_ORIGINAL);
  const result = dedup.check('https://a.com/2', ARTICLE_UNRELATED);
  expect(result.isDuplicate).toBe(false);
});

test('similarity score for a paraphrase is higher than for unrelated text', () => {
  const dedup = new SemanticDedup({ similarityThreshold: 0.99 }); // effectively disable flagging, just compare scores
  dedup.check('https://a.com/1', ARTICLE_ORIGINAL);
  const paraphraseResult = dedup.check('https://a.com/2', ARTICLE_PARAPHRASED);
  const unrelatedResult = dedup.check('https://a.com/3', ARTICLE_UNRELATED);
  expect(paraphraseResult.similarity).toBeGreaterThan(unrelatedResult.similarity);
});

test('rolling window evicts old documents beyond windowSize', () => {
  const dedup = new SemanticDedup({ windowSize: 2, similarityThreshold: 0.6 });
  dedup.check('https://a.com/1', ARTICLE_ORIGINAL);
  dedup.check('https://a.com/2', ARTICLE_UNRELATED);
  dedup.check('https://a.com/3', 'Something completely different about space travel.');
  // article 1 should have been evicted from the window by now
  expect(dedup.recentVectors.find((d) => d.url === 'https://a.com/1')).toBeUndefined();
});

test('first document is never flagged as a duplicate (nothing to compare against)', () => {
  const dedup = new SemanticDedup();
  const result = dedup.check('https://a.com/1', ARTICLE_ORIGINAL);
  expect(result.isDuplicate).toBe(false);
  expect(result.similarTo).toBeNull();
});
