'use strict';

const axios = require('axios');

const RETRIABLE_STATUSES = new Set([429, 500, 502, 503, 504]);

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

class Fetcher {
  constructor(userAgent, { maxRetries = 3, timeoutMs = 15000, maxContentBytes = 5 * 1024 * 1024 } = {}) {
    this.userAgent = userAgent;
    this.maxRetries = maxRetries;
    this.timeoutMs = timeoutMs;
    this.maxContentBytes = maxContentBytes;
  }

  async fetch(url) {
    let lastError = null;
    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      try {
        const res = await axios.get(url, {
          headers: { 'User-Agent': this.userAgent },
          timeout: this.timeoutMs,
          responseType: 'text',
          maxContentLength: this.maxContentBytes,
          maxRedirects: 5,
          validateStatus: () => true,
        });

        const contentType = res.headers['content-type'] || '';
        const finalUrl = res.request?.res?.responseUrl || res.request?.responseURL || url;

        if (!contentType.includes('text/html') && !contentType.includes('text/plain')) {
          return { url, finalUrl, status: res.status, content: '', contentType, error: 'skipped_non_html' };
        }

        if (RETRIABLE_STATUSES.has(res.status) && attempt < this.maxRetries) {
          await sleep(2 ** attempt * 1000);
          continue;
        }

        return { url, finalUrl, status: res.status, content: res.data, contentType, error: null };
      } catch (err) {
        lastError = err.message;
        if (attempt < this.maxRetries) {
          await sleep(2 ** attempt * 1000);
          continue;
        }
      }
    }
    return { url, finalUrl: url, status: 0, content: '', contentType: '', error: lastError || 'unknown_error' };
  }
}

module.exports = { Fetcher };
