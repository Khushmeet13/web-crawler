'use strict';

const crypto = require('crypto');

/**
 * A dependency-free Bloom filter for fast, memory-efficient URL
 * de-duplication. False positives are possible (an occasional new URL
 * gets skipped); false negatives are impossible by construction.
 *
 * Uses two independent SHA-256 digests (Kirsch-Mitzenmacher technique) to
 * simulate `numHashes` hash functions without needing `numHashes` separate
 * digest computations per item.
 */
class BloomFilter {
  constructor(expectedItems = 1_000_000, falsePositiveRate = 0.001) {
    this.size = BloomFilter._optimalSize(expectedItems, falsePositiveRate);
    this.numHashes = BloomFilter._optimalHashCount(this.size, expectedItems);
    this.bitArray = new Uint8Array(Math.ceil(this.size / 8));
    this.count = 0;
  }

  static _optimalSize(n, p) {
    return Math.max(8, Math.floor(-(n * Math.log(p)) / Math.log(2) ** 2));
  }

  static _optimalHashCount(m, n) {
    return Math.max(1, Math.floor((m / Math.max(n, 1)) * Math.log(2)));
  }

  _hashPair(item) {
    const data = Buffer.from(item, 'utf-8');
    const h1 = crypto.createHash('sha256').update(data).digest();
    const h2 = crypto
      .createHash('sha256')
      .update(Buffer.concat([Buffer.from('bloom-salt'), data]))
      .digest();
    return [BigInt('0x' + h1.subarray(0, 8).toString('hex')), BigInt('0x' + h2.subarray(0, 8).toString('hex'))];
  }

  *_indices(item) {
    const [h1, h2] = this._hashPair(item);
    const size = BigInt(this.size);
    for (let i = 0; i < this.numHashes; i++) {
      yield Number((h1 + BigInt(i) * h2) % size);
    }
  }

  add(item) {
    for (const bitIndex of this._indices(item)) {
      this.bitArray[bitIndex >> 3] |= 1 << (bitIndex % 8);
    }
    this.count += 1;
  }

  has(item) {
    for (const bitIndex of this._indices(item)) {
      if (!(this.bitArray[bitIndex >> 3] & (1 << (bitIndex % 8)))) return false;
    }
    return true;
  }
}

module.exports = { BloomFilter };
