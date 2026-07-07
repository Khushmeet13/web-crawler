'use strict';

const express = require('express');
const { Crawler } = require('../crawler/scheduler');
const { MongoStorage } = require('../crawler/storage/mongoStorage');
const { MongoCrawlState } = require('../crawler/state');
const CrawledDocument = require('../models/CrawledDocument');

const router = express.Router();

// In-memory job registry. For multi-instance deployments, move this to a
// `CrawlJob` Mongo collection instead — the shape is deliberately simple
// so that swap is mechanical.
const jobs = new Map();

router.post('/crawl', (req, res) => {
  const { seeds, mode = 'all', maxPages = 100, maxDepth = 3, concurrency = 10, minDelay = 1 } = req.body;

  if (!Array.isArray(seeds) || seeds.length === 0) {
    return res.status(400).json({ error: 'seeds (non-empty array of URLs) is required' });
  }

  const jobId = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  jobs.set(jobId, { status: 'running', stats: null, startedAt: new Date() });

  const storage = new MongoStorage();
  const state = new MongoCrawlState();
  const crawler = new Crawler({ mode, maxPages, maxDepth, concurrency, minDelay }, storage, state);

  // Runs in the background — the HTTP response doesn't wait for the crawl
  // to finish. Poll GET /api/crawl/:jobId for status.
  crawler
    .run(seeds)
    .then((stats) => jobs.set(jobId, { status: 'completed', stats, finishedAt: new Date() }))
    .catch((err) => jobs.set(jobId, { status: 'failed', error: err.message, finishedAt: new Date() }));

  return res.status(202).json({ jobId, status: 'running' });
});

router.get('/crawl/:jobId', (req, res) => {
  const job = jobs.get(req.params.jobId);
  if (!job) return res.status(404).json({ error: 'job not found' });
  return res.json(job);
});

router.get('/documents', async (req, res) => {
  const { mode, limit = 20, skip = 0 } = req.query;
  const filter = mode ? { mode } : {};

  const [documents, total] = await Promise.all([
    CrawledDocument.find(filter).sort({ createdAt: -1 }).skip(Number(skip)).limit(Number(limit)).lean(),
    CrawledDocument.countDocuments(filter),
  ]);

  res.json({ total, documents });
});

module.exports = router;
