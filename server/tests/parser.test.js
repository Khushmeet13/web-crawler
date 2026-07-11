'use strict';

const { parseHtml } = require('../crawler/parser');

const SAMPLE_HTML = `
<html lang="en">
<head>
  <title>Test Page</title>
  <meta name="description" content="A page for testing.">
</head>
<body>
  <nav>Home | About</nav>
  <h1>Main heading</h1>
  <p>This is the real content that matters for extraction.</p>
  <a href="/about">About</a>
  <a href="https://external.com/page">External</a>
  <footer>Copyright 2024</footer>
</body>
</html>
`;

test('extracts title and description', () => {
  const page = parseHtml(SAMPLE_HTML, 'https://example.com/');
  expect(page.title).toBe('Test Page');
  expect(page.metaDescription).toContain('testing');
});

test('extracts absolute links', () => {
  const page = parseHtml(SAMPLE_HTML, 'https://example.com/');
  expect(page.links).toContain('https://example.com/about');
  expect(page.links).toContain('https://external.com/page');
});

test('clean text excludes boilerplate', () => {
  const page = parseHtml(SAMPLE_HTML, 'https://example.com/');
  expect(page.cleanText).toContain('real content');
  expect(page.cleanText).not.toContain('Copyright');
  expect(page.cleanText).not.toContain('Home');
});

test('extracts language from html tag', () => {
  const page = parseHtml(SAMPLE_HTML, 'https://example.com/');
  expect(page.language).toBe('en');
});
