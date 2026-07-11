'use strict';

const { detectLicenseSignal } = require('../crawler/licenseDetector');

test('detects a Creative Commons link', () => {
  const result = detectLicenseSignal({
    links: ['https://example.com/about', 'https://creativecommons.org/licenses/by/4.0/'],
    metaTags: {},
    rawText: '',
  });
  expect(result.signal).toBe('cc-licensed');
  expect(result.detail).toBe('licenses/by');
});

test('detects a Creative Commons declaration via meta tag', () => {
  const result = detectLicenseSignal({
    links: [],
    metaTags: { license: 'https://creativecommons.org/licenses/by-sa/4.0/' },
    rawText: '',
  });
  expect(result.signal).toBe('cc-licensed');
  expect(result.source).toBe('meta');
});

test('detects "all rights reserved" text', () => {
  const result = detectLicenseSignal({
    links: [],
    metaTags: {},
    rawText: 'Copyright 2024 Example Corp. All rights reserved.',
  });
  expect(result.signal).toBe('all-rights-reserved');
});

test('detects a terms-of-service link when no explicit license exists', () => {
  const result = detectLicenseSignal({
    links: ['https://example.com/terms-of-service'],
    metaTags: {},
    rawText: 'Welcome to our site.',
  });
  expect(result.signal).toBe('has-terms-unclear');
});

test('returns unknown when no signal is present at all', () => {
  const result = detectLicenseSignal({
    links: ['https://example.com/about'],
    metaTags: {},
    rawText: 'Just a plain page with no legal text.',
  });
  expect(result.signal).toBe('unknown');
});

test('CC license takes priority over an all-rights-reserved footer if both are present', () => {
  const result = detectLicenseSignal({
    links: ['https://creativecommons.org/licenses/by/4.0/'],
    metaTags: {},
    rawText: 'All rights reserved.',
  });
  expect(result.signal).toBe('cc-licensed');
});
