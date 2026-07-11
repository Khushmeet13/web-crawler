'use strict';

const cheerio = require('cheerio');

const BOILERPLATE_SELECTORS = ['script', 'style', 'noscript', 'nav', 'header', 'footer', 'aside', 'form'];

function normalizeLink(baseUrl, href) {
  if (!href || /^(mailto:|javascript:|tel:|#)/i.test(href)) return null;
  try {
    const absolute = new URL(href.split('#')[0], baseUrl).toString();
    const parsed = new URL(absolute);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return absolute;
  } catch {
    return null;
  }
}

function parseHtml(html, baseUrl) {
  const $ = cheerio.load(html);
  const page = {
    title: '',
    metaDescription: '',
    language: '',
    headings: [],
    links: [],
    cleanText: '',
    rawText: '',
    jsonLd: [],
    tables: [],
    metaTags: {},
  };

  page.title = $('title').first().text().trim();
  page.language = $('html').attr('lang') || '';

  $('meta').each((_, el) => {
    const name = $(el).attr('name') || $(el).attr('property');
    const content = $(el).attr('content');
    if (name && content) page.metaTags[name.toLowerCase()] = content;
  });
  page.metaDescription = (page.metaTags.description || '').slice(0, 500);

  $('h1, h2, h3').each((_, el) => {
    const text = $(el).text().trim();
    if (text) page.headings.push(text);
  });

  const seen = new Set();
  $('a[href]').each((_, el) => {
    const link = normalizeLink(baseUrl, $(el).attr('href'));
    if (link && !seen.has(link)) {
      seen.add(link);
      page.links.push(link);
    }
  });

  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      page.jsonLd.push(JSON.parse($(el).contents().text()));
    } catch {
      // malformed JSON-LD — skip it, don't fail the whole page
    }
  });

  $('table').each((_, table) => {
    const rows = [];
    $(table)
      .find('tr')
      .each((_, tr) => {
        const cells = [];
        $(tr)
          .find('td, th')
          .each((_, cell) => cells.push($(cell).text().trim()));
        if (cells.length) rows.push(cells);
      });
    if (rows.length) page.tables.push(rows);
  });

  page.rawText = $.root().text().replace(/\s+/g, ' ').trim();

  BOILERPLATE_SELECTORS.forEach((sel) => $(sel).remove());
  page.cleanText = $.root().text().replace(/\s+/g, ' ').trim();

  return page;
}

module.exports = { parseHtml };
