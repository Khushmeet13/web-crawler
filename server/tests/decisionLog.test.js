'use strict';

const { DecisionLog } = require('../crawler/decisionLog');

test('records a decision and retrieves it by URL', () => {
  const log = new DecisionLog();
  log.record('https://a.com/1', 'skip', 'robots_disallowed');
  const entries = log.forUrl('https://a.com/1');
  expect(entries).toHaveLength(1);
  expect(entries[0].decision).toBe('skip');
  expect(entries[0].reason).toBe('robots_disallowed');
});

test('forUrl returns entries most-recent-first', () => {
  const log = new DecisionLog();
  log.record('https://a.com/1', 'skip', 'exact_duplicate');
  log.record('https://a.com/1', 'flag', 'schema_drift_suspected');
  const entries = log.forUrl('https://a.com/1');
  expect(entries[0].reason).toBe('schema_drift_suspected');
  expect(entries[1].reason).toBe('exact_duplicate');
});

test('summary groups counts by decision:reason', () => {
  const log = new DecisionLog();
  log.record('https://a.com/1', 'skip', 'robots_disallowed');
  log.record('https://a.com/2', 'skip', 'robots_disallowed');
  log.record('https://a.com/3', 'skip', 'exact_duplicate');
  const summary = log.summary();
  expect(summary['skip:robots_disallowed']).toBe(2);
  expect(summary['skip:exact_duplicate']).toBe(1);
});

test('respects maxEntries as a bounded ring buffer', () => {
  const log = new DecisionLog({ maxEntries: 5 });
  for (let i = 0; i < 10; i++) {
    log.record(`https://a.com/${i}`, 'skip', 'exact_duplicate');
  }
  expect(log.entries).toHaveLength(5);
  // the oldest entries should have been evicted
  expect(log.entries[0].url).toBe('https://a.com/5');
});

test('recent returns the most recently recorded entries, newest first', () => {
  const log = new DecisionLog();
  log.record('https://a.com/1', 'skip', 'exact_duplicate');
  log.record('https://a.com/2', 'skip', 'near_duplicate');
  const recent = log.recent(1);
  expect(recent).toHaveLength(1);
  expect(recent[0].url).toBe('https://a.com/2');
});
