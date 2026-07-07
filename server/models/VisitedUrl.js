'use strict';

const mongoose = require('mongoose');

const visitedUrlSchema = new mongoose.Schema(
  {
    url: { type: String, required: true, unique: true },
    status: { type: Number },
  },
  { timestamps: { createdAt: 'visitedAt', updatedAt: false } }
);

module.exports = mongoose.model('VisitedUrl', visitedUrlSchema);
