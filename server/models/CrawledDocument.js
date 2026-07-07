'use strict';

const mongoose = require('mongoose');

const crawledDocumentSchema = new mongoose.Schema(
  {
    mode: { type: String, required: true, index: true },
    url: { type: String, required: true },
    data: { type: mongoose.Schema.Types.Mixed, required: true },
  },
  { timestamps: true }
);

// One document per (mode, url) — re-crawling the same URL updates it
// in place rather than creating duplicates.
crawledDocumentSchema.index({ mode: 1, url: 1 }, { unique: true });

module.exports = mongoose.model('CrawledDocument', crawledDocumentSchema);
