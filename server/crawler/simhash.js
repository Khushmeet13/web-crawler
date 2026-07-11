'use strict';

const crypto = require('crypto');

/**
 * Lightweight SimHash for near-duplicate content detection. Exact-hash
 * dedup (SHA-256) only catches byte-identical content. SimHash catches
 * pages that are *mostly* the same — templated pages, syndicated articles
 * republished with a different byline/date — by hashing overlapping
 * word-shingles into a single 64-bit fingerprint where similar text
 * produces fingerprints that differ in only a handful of bits.
 *
 * Uses BigInt throughout since a 64-bit fingerprint exceeds
 * Number.MAX_SAFE_INTEGER precision.
 */

function tokenize(text) {
  return text.toLowerCase().match(/[a-z0-9]+/g) || [];
}

function shingles(tokens, size = 4) {
  if (tokens.length < size) {
    return tokens.length ? [tokens.join(' ')] : [];
  }
  const result = [];
  for (let i = 0; i <= tokens.length - size; i++) {
    result.push(tokens.slice(i, i + size).join(' '));
  }
  return result;
}

function computeSimhash(text, bits = 64) {
  const tokens = tokenize(text);
  const shingleList = shingles(tokens);
  if (!shingleList.length) return 0n;

  const vector = new Array(bits).fill(0);
  for (const shingle of shingleList) {
    const digest = crypto.createHash('sha1').update(shingle).digest();
    const h = BigInt('0x' + digest.subarray(0, 8).toString('hex'));
    for (let bit = 0; bit < bits; bit++) {
      vector[bit] += (h >> BigInt(bit)) & 1n ? 1 : -1;
    }
  }

  let fingerprint = 0n;
  for (let bit = 0; bit < bits; bit++) {
    if (vector[bit] > 0) fingerprint |= 1n << BigInt(bit);
  }
  return fingerprint;
}

function hammingDistance(a, b) {
  let x = a ^ b;
  let count = 0;
  while (x > 0n) {
    count += Number(x & 1n);
    x >>= 1n;
  }
  return count;
}

function isNearDuplicate(hashA, hashB, threshold = 4) {
  return hammingDistance(hashA, hashB) <= threshold;
}

module.exports = { computeSimhash, hammingDistance, isNearDuplicate };
