'use strict';

const { HostBudgetTracker } = require('../crawler/hostBudget');

test('a host with no history is not considered low-yield', () => {
  const tracker = new HostBudgetTracker();
  expect(tracker.isLowYield('new.com')).toBe(false);
});

test('a host that mostly produces duplicates is flagged low-yield', () => {
  const tracker = new HostBudgetTracker({ windowSize: 10, lowYieldThreshold: 0.7 });
  for (let i = 0; i < 8; i++) tracker.record('spammy.com', true);
  for (let i = 0; i < 2; i++) tracker.record('spammy.com', false);
  expect(tracker.isLowYield('spammy.com')).toBe(true);
});

test('a host that mostly produces fresh content is not flagged', () => {
  const tracker = new HostBudgetTracker({ windowSize: 10, lowYieldThreshold: 0.7 });
  for (let i = 0; i < 8; i++) tracker.record('good.com', false);
  for (let i = 0; i < 2; i++) tracker.record('good.com', true);
  expect(tracker.isLowYield('good.com')).toBe(false);
});

test('yieldRate reflects the fraction of low-value pages', () => {
  const tracker = new HostBudgetTracker({ windowSize: 10 });
  tracker.record('host.com', true);
  tracker.record('host.com', true);
  tracker.record('host.com', false);
  tracker.record('host.com', false);
  expect(tracker.yieldRate('host.com')).toBe(0.5);
});

test('a host can recover from low-yield once it starts producing fresh content', () => {
  const tracker = new HostBudgetTracker({ windowSize: 5, lowYieldThreshold: 0.6 });
  // Fill the window with duplicates first
  for (let i = 0; i < 5; i++) tracker.record('recovering.com', true);
  expect(tracker.isLowYield('recovering.com')).toBe(true);

  // Now it starts producing fresh content — old duplicates should age out
  // of the rolling window as new outcomes push in.
  for (let i = 0; i < 5; i++) tracker.record('recovering.com', false);
  expect(tracker.isLowYield('recovering.com')).toBe(false);
});

test('rolling window does not grow unbounded', () => {
  const tracker = new HostBudgetTracker({ windowSize: 20 });
  for (let i = 0; i < 100; i++) tracker.record('busy.com', i % 2 === 0);
  expect(tracker.hostOutcomes.get('busy.com').length).toBe(20);
});
