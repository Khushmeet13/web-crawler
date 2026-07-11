'use strict';

const { tokenize } = require('./qualityScore');

/**
 * SimHash (in simhash.js) catches SYNTACTIC near-duplicates — same words,
 * lightly edited. It misses SEMANTIC duplicates: the same information
 * said in different words (paraphrases, translations, a press release
 * vs. a news write-up of it). For an LLM training corpus, semantic
 * redundancy matters just as much as syntactic redundancy.
 *
 * This uses TF-IDF + cosine similarity against a rolling window of
 * recent documents — no pretrained embedding model required, which
 * matters for offline/sandboxed environments with no model download
 * access. It's a coarser signal than a real sentence-embedding model,
 * but genuinely catches same-topic/same-claims documents that SimHash
 * lets straight through.
 *
 * Deliberately windowed (not compared against the entire corpus) —
 * O(window size) per document keeps this cheap even on a long crawl;
 * see docs/ARCHITECTURE.md for how this would move to an approximate
 * nearest-neighbor index (e.g. an HNSW-backed vector store) at scale.
 */
class SemanticDedup {
  constructor({ windowSize = 200, similarityThreshold = 0.85 } = {}) {
    this.windowSize = windowSize;
    this.similarityThreshold = similarityThreshold;
    this.documentFrequency = new Map(); // term -> number of docs containing it
    this.totalDocs = 0;
    this.recentVectors = []; // [{ url, vector: Map<term, tfidf> }]
  }

  _termFrequency(tokens) {
    const tf = new Map();
    for (const token of tokens) {
      tf.set(token, (tf.get(token) || 0) + 1);
    }
    return tf;
  }

  _updateDocumentFrequency(uniqueTerms) {
    for (const term of uniqueTerms) {
      this.documentFrequency.set(term, (this.documentFrequency.get(term) || 0) + 1);
    }
    this.totalDocs += 1;
  }

  _tfidfVector(tf) {
    const vector = new Map();
    for (const [term, count] of tf.entries()) {
      const df = this.documentFrequency.get(term) || 1;
      const idf = Math.log((this.totalDocs + 1) / df);
      vector.set(term, count * idf);
    }
    return vector;
  }

  static _cosineSimilarity(vecA, vecB) {
    let dot = 0;
    let normA = 0;
    let normB = 0;
    for (const value of vecA.values()) normA += value * value;
    for (const value of vecB.values()) normB += value * value;
    const [smaller, larger] = vecA.size <= vecB.size ? [vecA, vecB] : [vecB, vecA];
    for (const [term, value] of smaller.entries()) {
      if (larger.has(term)) dot += value * larger.get(term);
    }
    if (normA === 0 || normB === 0) return 0;
    return dot / (Math.sqrt(normA) * Math.sqrt(normB));
  }

  /**
   * Checks a new document against the recent window. Returns
   * `{ isDuplicate, similarTo, similarity }`. Always records the
   * document afterward (whether flagged or not) so future checks have
   * it available for comparison.
   */
  check(url, text) {
    const tokens = tokenize(text);
    const tf = this._termFrequency(tokens);
    this._updateDocumentFrequency(new Set(tf.keys()));
    const vector = this._tfidfVector(tf);

    let best = { similarity: 0, url: null };
    for (const doc of this.recentVectors) {
      const similarity = SemanticDedup._cosineSimilarity(vector, doc.vector);
      if (similarity > best.similarity) best = { similarity, url: doc.url };
    }

    this.recentVectors.push({ url, vector });
    if (this.recentVectors.length > this.windowSize) {
      this.recentVectors.shift();
    }

    return {
      isDuplicate: best.similarity >= this.similarityThreshold,
      similarTo: best.url,
      similarity: Math.round(best.similarity * 1000) / 1000,
    };
  }
}

module.exports = { SemanticDedup };
