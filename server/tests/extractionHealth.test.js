'use strict';

const { ExtractionHealthTracker } = require('../crawler/extractionHealth');

test('does not flag drift before minimum sample count is reached', () => {
  const tracker = new ExtractionHealthTracker({ minSamplesBeforeChecking: 5 });
  for (let i = 0; i < 4; i++) {
    const result = tracker.check('example.com', 0.5);
    expect(result.driftSuspected).toBe(false);
  }
});

test('flags a sudden change after establishing a stable baseline', () => {
  const tracker = new ExtractionHealthTracker({ minSamplesBeforeChecking: 5, deviationThreshold: 3 });
  // Establish a stable baseline around 0.5 with tiny natural variation
  for (let i = 0; i < 10; i++) {
    tracker.check('example.com', 0.5 + (i % 2 === 0 ? 0.01 : -0.01));
  }
  // A page that extracts almost nothing (site redesign broke the extractor)
  const result = tracker.check('example.com', 0.02);
  expect(result.driftSuspected).toBe(true);
});

test('does not flag normal variation within the domain\'s usual range', () => {
  const tracker = new ExtractionHealthTracker({ minSamplesBeforeChecking: 5, deviationThreshold: 3 });
  const values = [0.4, 0.45, 0.5, 0.55, 0.6, 0.48, 0.52, 0.5];
  let lastResult;
  for (const v of values) {
    lastResult = tracker.check('example.com', v);
  }
  expect(lastResult.driftSuspected).toBe(false);
});

test('tracks each domain independently', () => {
  const tracker = new ExtractionHealthTracker({ minSamplesBeforeChecking: 3 });
  for (let i = 0; i < 5; i++) tracker.check('stable-site.com', 0.5);
  for (let i = 0; i < 5; i++) tracker.check('different-site.com', 0.1);

  const stableResult = tracker.check('stable-site.com', 0.5);
  const differentResult = tracker.check('different-site.com', 0.1);
  expect(stableResult.driftSuspected).toBe(false);
  expect(differentResult.driftSuspected).toBe(false);
  expect(stableResult.domainMean).not.toBe(differentResult.domainMean);
});
