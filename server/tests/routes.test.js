'use strict';

const request = require('supertest');
const app = require('../server');

// These tests only exercise request validation, which runs before any
// MongoDB query — they don't require a live database connection. Full
// integration tests (actually starting a crawl and persisting documents)
// need a real MongoDB instance; see README.md for how to run those.

test('POST /api/crawl rejects a request with no seeds', async () => {
  const res = await request(app).post('/api/crawl').send({});
  expect(res.status).toBe(400);
  expect(res.body).toHaveProperty('error');
});

test('POST /api/crawl rejects an empty seeds array', async () => {
  const res = await request(app).post('/api/crawl').send({ seeds: [] });
  expect(res.status).toBe(400);
});

test('GET /api/crawl/:jobId returns 404 for an unknown job', async () => {
  const res = await request(app).get('/api/crawl/does-not-exist');
  expect(res.status).toBe(404);
});

test('GET /api/health responds', async () => {
  const res = await request(app).get('/api/health');
  expect(res.status).toBe(200);
  expect(res.body).toHaveProperty('status', 'ok');
});
