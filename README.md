# Scalable web crawler — MERN stack

Same architecture as the Python version this was ported from — a
Mercator-style priority + politeness frontier, Bloom filter URL dedup,
SimHash near-duplicate content detection, and three pluggable extraction
modes (`search`, `llm`, `data_mining`) — rebuilt on **M**ongoDB,
**E**xpress, **R**eact, **N**ode.

## Enhancements beyond the baseline design

Eight additional features layered on top of the core crawler — adaptive
per-host politeness (TCP-style AIMD), semantic near-duplicate detection,
LLM-training content quality scoring, license/copyright signal
detection, self-healing schema-drift detection, an explainable decision
log, extraction replay without re-crawling, and cost-aware crawl
budgeting. All implemented, unit-tested (40 new tests), and verified
end-to-end against a real local crawl. See `docs/ENHANCEMENTS.md` for
the full write-up of each.

## Project layout

```
mern-crawler/
├── server/
│   ├── server.js               Express app + MongoDB connection
│   ├── routes/crawl.js         POST /api/crawl, GET /api/crawl/:id, GET /api/documents
│   ├── models/
│   │   ├── CrawledDocument.js  Mongoose schema for extracted documents
│   │   └── VisitedUrl.js       Mongoose schema for resumability
│   ├── crawler/
│   │   ├── models.js            Priority, UrlItem, MinHeap
│   │   ├── bloom.js             dependency-free Bloom filter
│   │   ├── simhash.js           near-duplicate content detection (syntactic)
│   │   ├── robots.js            robots.txt fetch/cache/check
│   │   ├── fetcher.js           HTTP fetch with retries
│   │   ├── frontier.js          priority + politeness URL queue (the core)
│   │   ├── parser.js            HTML → links, text, metadata, tables, JSON-LD
│   │   ├── extractors.js        per-use-case extraction strategies
│   │   ├── state.js             Mongo-backed AND in-memory resumability
│   │   ├── adaptivePoliteness.js   TCP-style AIMD per-host delay learning
│   │   ├── semanticDedup.js        TF-IDF near-duplicate detection (semantic)
│   │   ├── qualityScore.js         LLM-training content quality scoring
│   │   ├── licenseDetector.js      license/copyright signal detection
│   │   ├── extractionHealth.js     schema-drift / self-healing detection
│   │   ├── decisionLog.js          explainable per-URL decision log
│   │   ├── hostBudget.js           cost-aware per-host crawl budget
│   │   └── storage/
│   │       ├── mongoStorage.js       production backend (MongoDB)
│   │       ├── localFileStorage.js   zero-dependency backend (local JSON files)
│   │       └── rawHtmlStorage.js     raw HTML preservation for replay
│   ├── tools/replay.js         re-run extraction on stored HTML without re-crawling
│   └── tests/                  Jest suite (60 tests) + tests/smoke.js
├── client/                     React (Vite) dashboard
│   └── src/
│       ├── App.jsx
│       ├── api.js
│       └── components/
│           ├── CrawlForm.jsx
│           ├── JobStatus.jsx
│           └── DocumentList.jsx
└── docs/ARCHITECTURE.md
```

## What's been tested, and how

This environment had no access to a MongoDB instance, so testing was split
deliberately:

**Fully tested, including a real end-to-end crawl:**
- The entire crawler engine — `bloom.js`, `simhash.js`, `frontier.js`,
  `parser.js`, `fetcher.js`, `extractors.js`, `scheduler.js` — has 20
  passing Jest tests (`npm test` inside `server/`), covering the same
  cases as the Python version: priority ordering, per-host politeness
  (including the queue-drains-then-refills edge case), cross-host
  concurrency, HTML parsing/boilerplate removal, and SimHash detection.
- On top of the unit tests, `server/tests/smoke.js` was run against a real
  local HTTP server serving linked pages with a table and JSON-LD, using
  `LocalFileStorage` + `InMemoryCrawlState` (no MongoDB needed for this
  path). It correctly fetched 3 pages, discovered 2 new links, and wrote
  correctly-structured JSON for all three extraction modes — verified by
  inspecting the output files directly.
- Express route **validation logic** (`POST /api/crawl` rejecting missing
  seeds, `GET /api/crawl/:jobId` 404 handling, `/api/health`) is tested
  with Supertest and doesn't require a live database, since validation
  runs before any Mongoose query.

**Written to standard patterns, but not live-tested against real MongoDB
in this environment** (no network access to install/run MongoDB here):
- `models/CrawledDocument.js`, `models/VisitedUrl.js` — standard Mongoose
  schemas, nothing exotic.
- `crawler/storage/mongoStorage.js`, `crawler/state.js`'s
  `MongoCrawlState` — thin wrappers around `findOneAndUpdate` with
  `upsert: true`, the same pattern used everywhere in this codebase.

**Before relying on this in production, run the full integration path
yourself** with a real MongoDB (see Quick start below) and confirm
`POST /api/crawl` → documents actually land in your `crawleddocuments`
collection. This is a five-minute check, not a rewrite — the pieces are
already wired together, just not exercised against a live database in
this sandboxed build environment.

## Quick start

You'll need a MongoDB instance reachable from wherever you run the
server — either local (`docker run -d -p 27017:27017 mongo`) or a free
MongoDB Atlas cluster.

```bash
# 1. Backend
cd server
npm install
cp .env.example .env        # edit MONGO_URI if not using the default
npm start                   # http://localhost:5000

# 2. Frontend (separate terminal)
cd client
npm install
npm run dev                 # http://localhost:5173
```

Open `http://localhost:5173`, enter one or more seed URLs, pick a mode,
and start a crawl. The dashboard polls job status and lists extracted
documents once the crawl finishes.

### Or drive it without the UI

```bash
curl -X POST http://localhost:5000/api/crawl \
  -H "Content-Type: application/json" \
  -d '{"seeds": ["https://example.com"], "mode": "llm", "maxPages": 50}'
# => { "jobId": "...", "status": "running" }

curl http://localhost:5000/api/crawl/<jobId>
curl http://localhost:5000/api/documents?mode=llm_text
```

## Running the tests

```bash
cd server
npm test          # 20 Jest tests — no MongoDB required
node tests/smoke.js [seedUrl] [outputDir]   # full engine smoke test against a real URL
```

```bash
cd client
npm run build      # verifies the React app compiles cleanly
```

## What each mode extracts

- `search` → `{ title, description, headings, snippet, language, linkCount }`
- `llm` → `{ title, chunks[], chunkCount, estimatedTokens, language }` —
  chunks default to 400 words with 40-word overlap so no sentence is cut
  in half across a boundary; tune both in `crawler/extractors.js`
- `data_mining` → `{ metaTags, structuredData (JSON-LD), tables, headings }`

## API reference

| Method | Path | Description |
|---|---|---|
| `POST` | `/api/crawl` | Start a crawl. Body: `{ seeds[], mode, maxPages, maxDepth, concurrency, minDelay }`. Returns `{ jobId, status }` immediately — the crawl runs in the background. |
| `GET` | `/api/crawl/:jobId` | Poll job status: `running` \| `completed` \| `failed`, plus `stats` once finished. |
| `GET` | `/api/documents?mode=&limit=&skip=` | Paginated list of extracted documents, optionally filtered by mode. |
| `GET` | `/api/health` | Liveness + MongoDB connection check. |

## Node vs Python — what changed in the port

| Concern | Python (asyncio) | Node (this version) |
|---|---|---|
| Concurrency primitive | `asyncio.Lock` / `asyncio.Condition` | None needed — Node is single-threaded, so synchronous state mutations between `await` points can't interleave. A plain array of pending resolvers (`_wait`/`_notify` in `frontier.js`) replaces `Condition.wait()`/`notify_all()`. |
| HTML parsing | BeautifulSoup | Cheerio (jQuery-like API) |
| HTTP client | aiohttp | axios |
| Persistent state | SQLite | MongoDB (`VisitedUrl` collection) — plus an in-memory fallback for dependency-free local testing |
| 64-bit fingerprints | native Python ints | `BigInt` — a plain JS `Number` loses precision above 2^53, which a 64-bit SimHash regularly exceeds |
| Priority queue | `heapq` (stdlib) | Hand-rolled `MinHeap` — Node has no builtin equivalent |

## Job persistence — a known simplification

`routes/crawl.js` keeps job status in an in-memory `Map`, which means job
history is lost on server restart and won't work correctly behind a
load balancer with multiple server instances (a status poll could hit a
different instance than the one running the job). For production, move
this to a `CrawlJob` Mongo collection — the shape (`{status, stats,
startedAt, finishedAt}`) is already what you'd store there; only the
read/write calls need to change from `Map.get/set` to
`CrawlJob.findById`/`findByIdAndUpdate`.

## Legal & ethical notes

This crawler respects `robots.txt` and its declared `Crawl-delay` by
default — don't disable that in production. Before crawling any site at
scale, check its Terms of Service. If you're extracting text to train or
fine-tune an LLM, check the content's license/copyright status separately
from whether robots.txt permits crawling — the two are not the same thing.

## Known limitations

- `robots.js` implements longest-prefix-match Allow/Disallow only —
  wildcard (`*`) and end-anchor (`$`) patterns from the extended
  robots.txt spec aren't handled. Covers the common case; swap in the
  `robots-parser` npm package if you need full spec compliance.
- No JavaScript rendering for SPA content — see `docs/ARCHITECTURE.md`
  for how to add a Playwright-based fetch tier behind the same interface.
- No sitemap.xml ingestion, and re-crawl scheduling isn't implemented
  (this is a one-shot crawl per job).
- Single-process Bloom filter/SimHash list don't scale past one machine's
  memory — see `docs/ARCHITECTURE.md` for the distributed/sharded design.
