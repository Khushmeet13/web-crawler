'use strict';

const { AdaptivePoliteness } = require('../crawler/adaptivePoliteness');

test('starts new hosts at minDelay', () => {
  const ap = new AdaptivePoliteness({ minDelay: 1 });
  expect(ap.getDelay('new-host.com')).toBe(1);
});

test('backs off aggressively on 429', () => {
  const ap = new AdaptivePoliteness({ minDelay: 1, increaseMultiplier: 2 });
  const next = ap.recordOutcome('slow.com', { status: 429 });
  expect(next).toBe(2);
});

test('backs off on 503 the same as 429', () => {
  const ap = new AdaptivePoliteness({ minDelay: 1, increaseMultiplier: 2 });
  const next = ap.recordOutcome('overloaded.com', { status: 503 });
  expect(next).toBe(2);
});

test('eases up gradually after repeated success', () => {
  const ap = new AdaptivePoliteness({ minDelay: 0.1, decreaseStep: 0.9 });
  ap.hostDelays.set('fast.com', 1); // simulate a host that had backed off previously
  const next = ap.recordOutcome('fast.com', { status: 200 });
  expect(next).toBeCloseTo(0.9);
  expect(next).toBeLessThan(1);
});

test('never eases below minDelay', () => {
  const ap = new AdaptivePoliteness({ minDelay: 0.5, decreaseStep: 0.5 });
  for (let i = 0; i < 20; i++) ap.recordOutcome('host.com', { status: 200 });
  expect(ap.getDelay('host.com')).toBeGreaterThanOrEqual(0.5);
});

test('never exceeds maxDelay even after repeated 429s', () => {
  const ap = new AdaptivePoliteness({ minDelay: 1, maxDelay: 10, increaseMultiplier: 3 });
  for (let i = 0; i < 10; i++) ap.recordOutcome('angry.com', { status: 429 });
  expect(ap.getDelay('angry.com')).toBeLessThanOrEqual(10);
});

test('ordinary 404s do not change the delay', () => {
  const ap = new AdaptivePoliteness({ minDelay: 1 });
  const next = ap.recordOutcome('host.com', { status: 404 });
  expect(next).toBe(1);
});

test('snapshot returns a plain object of all tracked hosts', () => {
  const ap = new AdaptivePoliteness({ minDelay: 1 });
  ap.recordOutcome('a.com', { status: 200 });
  ap.recordOutcome('b.com', { status: 429 });
  const snap = ap.snapshot();
  expect(Object.keys(snap).sort()).toEqual(['a.com', 'b.com']);
});
