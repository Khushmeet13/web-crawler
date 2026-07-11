# Scalable web crawler — MERN stack

Same architecture as the Python version this was ported from — a
Mercator-style priority + politeness frontier, Bloom filter URL dedup,
SimHash near-duplicate content detection, and three pluggable extraction
modes (`search`, `llm`, `data_mining`) — rebuilt on MongoDB, Express,
React, Node.

---

## Table of contents

1. Project layout
2. High-level architecture (diagram)
3. Per-URL processing pipeline (diagram)
4. Request lifecycle — sequence of a single crawl job (diagram)
5. The Frontier, in depth — priority + politeness
6. Three-layer deduplication
7. Extraction as a strategy pattern
8. Data model
9. What's been tested, and how
10. Quick start
11. Running the tests
12. What each mode extracts
13. API reference
14. Node vs Python — what changed in the port
15. Concurrency model
16. Trade-offs table
17. Job persistence — a known simplification
18. Legal & ethical notes
19. Known limitations

---

## 1. Project layout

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
│           ├── JobQueue.jsx
│           ├── StatusLamp.jsx
│           ├── JsonPreview.jsx
│           └── DocumentList.jsx
└── docs/
    ├── ARCHITECTURE.md
    └── INTERVIEW_GUIDE.md
```

---

## 2. High-level architecture

```
                    ┌─────────────┐
   React dashboard  │   Client    │
   (client/)        └──────┬──────┘
                            │ HTTP (fetch)
                    ┌───────▼────────┐
                    │  Express API   │   server/routes/crawl.js
                    │  POST /crawl   │
                    │  GET  /crawl/:id│
                    │  GET  /documents│
                    └───────┬────────┘
                            │ constructs, does NOT block on
                    ┌───────▼────────┐
                    │    Crawler     │   server/crawler/scheduler.js
                    │  (orchestrator)│
                    └───────┬────────┘
                            │ spawns N workers sharing:
        ┌───────────────────┼───────────────────┬─────────────────┐
        ▼                   ▼                   ▼                 ▼
  ┌───────────┐     ┌──────────────┐     ┌─────────────┐   ┌────────────┐
  │  Frontier │     │  RobotsCache │     │   Fetcher   │   │  Storage   │
  │ (priority │     │ (robots.txt  │     │  (axios +   │   │ (Mongo or  │
  │+politeness)│    │  cache/check)│     │   retries)  │   │ local JSON)│
  └───────────┘     └──────────────┘     └──────┬──────┘   └──────┬─────┘
                                                  │                 │
                                          ┌───────▼──────┐          │
                                          │    Parser    │          │
                                          │  (cheerio)   │          │
                                          └───────┬──────┘          │
                                                  │                 │
                                    ┌─────────────▼─────────────┐   │
                                    │   3 Extractors run on the  │  │
                                    │   SAME parsed page:        │──┘
                                    │   search / llm / data_mining│
                                    └─────────────────────────────┘
```

Why this shape matters: fetch and parse happen exactly once per URL
regardless of how many extractors are enabled (`--mode all` costs almost
nothing extra over a single mode) — a direct consequence of extractors
being pure functions over an already-parsed page object, not each doing
their own fetch.

---

## 3. Per-URL processing pipeline

This is what happens to a single URL once the frontier hands it to a
worker:

```
┌────────────────────────┐
│      Get next URL       │   Frontier: priority + politeness
└────────────┬─────────────┘
             │
             ▼
┌────────────────────────┐
│ Check robots.txt & fetch │   RobotsCache + Fetcher (axios, retries)
└────────────┬─────────────┘
             │
             ▼
┌────────────────────────┐
│       Parse HTML         │   Cheerio → links, text, metadata, tables, JSON-LD
└────────────┬─────────────┘
             │
      ┌──────┼──────┐
      ▼      ▼      ▼
 ┌────────┐┌────────┐┌────────────────┐
 │ Search  ││  LLM   ││ Data-mining    │   Only the extractor(s) selected
 │extractor││extractor││  extractor    │   by `mode` actually run — but
 │title +  ││chunks + ││tables +        │   all three share the SAME
 │snippet  ││tokens   ││JSON-LD         │   parsed page, so this fan-out
 └────┬────┘└────┬────┘└────────┬───────┘   costs almost nothing extra.
      └──────────┼──────────────┘
                 ▼
      ┌────────────────────────┐
      │    Save to MongoDB      │   upsert by (mode, url) — idempotent
      └────────────────────────┘

  New links discovered during parsing loop back into the Frontier,
  so the crawl keeps expanding outward from the seed URLs until
  max depth or max pages is reached.
```

---

## 4. Request lifecycle — sequence of a single crawl job

```
Client          Express          Scheduler         Frontier/Fetcher      MongoDB
  │  POST /api/crawl │                │                    │                │
  ├──────────────────>                │                    │                │
  │                  │ validate seeds │                    │                │
  │                  │ create jobId   │                    │                │
  │                  │ jobs.set(id, {status:'running'})    │                │
  │  202 {jobId}     │                │                    │                │
  <──────────────────┤                │                    │                │
  │                  │ crawler.run(seeds)  [not awaited]    │                │
  │                  ├───────────────>│                    │                │
  │                  │                │ frontier.add(seed) │                │
  │                  │                ├───────────────────>│                │
  │                  │                │ spawn N workers    │                │
  │                  │                │ (Promise.all)       │                │
  │                  │                │                    │                │
  │                  │                │  loop per worker:  │                │
  │                  │                │  getNext() ────────>│                │
  │                  │                │  <── UrlItem ───────┤                │
  │                  │                │  robots.isAllowed() │                │
  │                  │                │  fetcher.fetch()    │                │
  │                  │                │  parseHtml()        │                │
  │                  │                │  dedup checks       │                │
  │                  │                │  extractor.extract()│                │
  │                  │                │  storage.save() ─────────────────────>│
  │                  │                │                    │  upsert doc    │
  │                  │                │  state.markVisited()─────────────────>│
  │                  │                │  frontier.add(links)│                │
  │                  │                │  (repeat until frontier drained     │
  │                  │                │   or maxPages hit)                  │
  │                  │                │                    │                │
  │                  │  jobs.set(id, {status:'completed', stats}) [in-memory]│
  │  GET /api/crawl/:id (polled every 2s from the dashboard)                 │
  ├──────────────────>                │                    │                │
  │  {status, stats} │                │                    │                │
  <──────────────────┤                │                    │                │
  │  GET /api/documents?mode=llm_text │                    │                │
  ├──────────────────>                │                    │                │
  │                  │  query CrawledDocument ───────────────────────────────>│
  │  {total, docs}   │                │                    │                │
  <──────────────────┤                │                    │                │
```

Key point: `POST /api/crawl` returns immediately (202 Accepted) — the
crawl runs as a detached promise, not inside the request/response cycle.
Blocking an HTTP request on something that can take minutes to hours
would tie up a connection and time out on any reasonable client/proxy.
Polling `GET /api/crawl/:jobId` is the standard pattern for long-running
operations exposed over REST.

---

## 5. The Frontier, in depth — priority + politeness

A practical single-process implementation of the two-stage Mercator
design — priority ordering and per-host politeness — collapsed into one
structure per host for simplicity.

```
add(url) ──────────────────────────────────────────────┐
                                                          │
   Bloom filter check: seen before? ──yes──> discard     │
        │no                                              │
        ▼                                                │
   hostQueues[host]  (a MinHeap, ordered by priority)     │
        │                                                 │
        │ was this host's queue empty before?             │
        ▼ yes                                             │
   readyHeap.push({ ts: hostNextAllowed[host] ?? 0, host })│
                                                            │
                                                            │
getNext() ──────────────────────────────────────────────┘
        │
        ▼
   readyHeap.peek() → earliest-ready host
        │
        │ is its ts in the future?
        ├─yes──> wait until then (or a new add()/taskDone() wakes us early)
        │no
        ▼
   pop highest-priority URL from that host's queue
        │
        ▼
   hostNextAllowed[host] = now + delay
        │
        │ queue still has items?
        ├─yes──> re-schedule host in readyHeap at (now + delay)
        │no ───> drop the host entry — it re-enters readyHeap
        │        next time add() sees its queue go from empty→non-empty
        ▼
   return the URL to the calling worker
```

### The edge case this was built to handle

Early version: a host's re-entry into `readyHeap` after its queue
drained to empty defaulted to "ready immediately" (`ts: 0`). That's
wrong — if `site-a.com`'s queue drains, and a worker discovers a new
link to `site-a.com` half a second later, that URL would be fetched
immediately, ignoring the 1-second politeness delay from the fetch that
just happened.

Fix: track `hostNextAllowed[host]` independently of whether the host's
queue is currently empty. `add()` consults this map (not a hardcoded 0)
when it has to schedule a host that had gone empty. Covered by a
dedicated test:
`tests/frontier.test.js::"politeness respected even after queue drains and refills"`.

### Why no lock is needed (Node-specific)

Node's event loop runs exactly one piece of JS at a time. `add()` and
`getNext()`'s state mutations never `await` mid-mutation — `getNext()`
only awaits at the top of its retry loop, in `_wait()`. So two workers'
calls can interleave *between* ticks, never *during* one. What replaces
a condition variable is `_wait`/`_notify`: a plain array of pending
resolvers that `add()` and `taskDone()` flush whenever state changes
that might unblock a waiting `getNext()`.

---

## 6. Three-layer deduplication

| Layer | Mechanism | Catches |
|---|---|---|
| URL-level | Bloom filter, `bloom.js` | Exact same URL crawled twice |
| Content-level, exact | SHA-256 of boilerplate-stripped text | Same content at different URLs (`?utm=`, `www.` vs bare domain) |
| Content-level, near | SimHash + Hamming distance, `simhash.js` | Templated/syndicated content that's mostly the same |

### Why Bloom filter, not a `Set` — with real numbers

At 1,000,000 expected URLs and a 0.1% false-positive rate:

```
Bloom filter:   ~1.71 MB  (14.4 million bits, 9 hash functions)
JS Set<string>: ~57 MB    (avg 60 bytes/URL including string overhead)
                 → the Bloom filter uses ~33x less memory
```

The cost: ~0.1% of new URLs get incorrectly treated as "already seen"
and silently skipped. That's an acceptable trade — a missed page is much
cheaper than a memory-bound crawler that falls over at scale. False
negatives are impossible by construction — once a URL is added, its
bits are always set, so it will never be "not found" incorrectly.

### Why SimHash on top of exact hashing

Exact SHA-256 hashing only catches byte-identical text. A syndicated
news article republished on five sites with a different byline/date/ad
slot produces five completely different SHA-256 digests — one changed
character flips ~50% of the hash's bits. SimHash instead hashes
overlapping 4-word shingles and combines them into a 64-bit fingerprint
where similar text produces fingerprints that differ in only a handful
of bits — Hamming distance becomes a similarity measure. Threshold of 4
bits (out of 64) in this implementation; tunable via `simhashThreshold`.

---

## 7. Extraction as a strategy pattern

```js
// server/crawler/extractors.js
class SearchEngineExtractor { extract(page, url) { ... } }
class LLMTextExtractor      { extract(page, url) { ... } }
class DataMiningExtractor   { extract(page, url) { ... } }
```

All three implement the same `extract(page, url) -> data` signature over
the same already-parsed `page` object. `buildExtractors(mode)` returns
either one or all three. This decouples how a page is fetched/parsed
from what's done with it — the seam you'd cut along if you later wanted
to add a fourth consumer (e.g. a link-graph extractor for PageRank)
without touching the crawl loop at all.

---

## 8. Data model

```js
// CrawledDocument — one per (mode, url), upserted on re-crawl
{
  mode: "search_engine" | "llm_text" | "data_mining",
  url: String,
  data: Mixed,          // shape depends on mode — see extractors.js
  createdAt, updatedAt  // Mongoose timestamps
}
// unique index on { mode: 1, url: 1 }

// VisitedUrl — resumability / dedup source of truth across restarts
{
  url: String (unique),
  status: Number,       // HTTP status at last fetch
  visitedAt: Date
}
```

Why `Mixed` for `data` instead of three separate schemas: the extractor
that produced it already encodes the shape (`mode` tells you which), and
a polymorphic single collection means one query
(`GET /documents?mode=`) serves all three consumers instead of three
separate endpoints/collections.

Why upsert (`findOneAndUpdate` with `upsert: true`) instead of
`insertOne`: idempotency. Re-running the same crawl job (or a page
being discovered twice via different link paths before the Bloom filter
catches it) shouldn't create duplicate documents — it should just
refresh the existing one. A crashed-and-restarted crawl is safe to
simply re-run against the same seeds.

---

## 9. What's been tested, and how

This environment had no access to a MongoDB instance, so testing was
split deliberately:

**Fully tested, including a real end-to-end crawl:**
- The entire crawler engine — `bloom.js`, `simhash.js`, `frontier.js`,
  `parser.js`, `fetcher.js`, `extractors.js`, `scheduler.js` — has 20
  passing Jest tests (`npm test` inside `server/`), covering priority
  ordering, per-host politeness (including the queue-drains-then-refills
  edge case), cross-host concurrency, HTML parsing/boilerplate removal,
  and SimHash detection.
- `server/tests/smoke.js` was run against a real local HTTP server
  serving linked pages with a table and JSON-LD, using
  `LocalFileStorage` + `InMemoryCrawlState` (no MongoDB needed for this
  path). It correctly fetched 3 pages, discovered 2 new links, and wrote
  correctly-structured JSON for all three extraction modes — verified
  by inspecting the output files directly.
- Express route validation logic (`POST /api/crawl` rejecting missing
  seeds, `GET /api/crawl/:jobId` 404 handling, `/api/health`) is tested
  with Supertest and doesn't require a live database, since validation
  runs before any Mongoose query.

**Written to standard patterns, but not live-tested against real
MongoDB in this environment** (no network access to install/run
MongoDB here):
- `models/CrawledDocument.js`, `models/VisitedUrl.js` — standard
  Mongoose schemas, nothing exotic.
- `crawler/storage/mongoStorage.js`, `crawler/state.js`'s
  `MongoCrawlState` — thin wrappers around `findOneAndUpdate` with
  `upsert: true`, the same pattern used everywhere in this codebase.

Before relying on this in production, run the full integration path
yourself with a real MongoDB (see Quick start below) and confirm
`POST /api/crawl` results in documents landing in your
`crawleddocuments` collection. This is a five-minute check, not a
rewrite — the pieces are already wired together, just not exercised
against a live database in this sandboxed build environment.

### Testing pyramid, as built

```
        ▲
       ╱ ╲        4 tests — Supertest, request validation only
      ╱ API╲      (no live DB needed — validation runs pre-query)
     ╱───────╲
    ╱  Engine  ╲   16 tests — Jest, pure logic:
   ╱  unit tests╲   bloom.test.js, frontier.test.js,
  ╱───────────────╲ parser.test.js, simhash.test.js
 ╱  Smoke test      ╲ 1 script — tests/smoke.js, runs the FULL
╱────────────────────╲ engine against a real local HTTP server
```

---

## 10. Quick start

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

Open http://localhost:5173, enter one or more seed URLs, pick a mode,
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

---

## 11. Running the tests

```bash
cd server
npm test          # 20 Jest tests — no MongoDB required
node tests/smoke.js [seedUrl] [outputDir]   # full engine smoke test against a real URL
```

```bash
cd client
npm run build      # verifies the React app compiles cleanly
```

---

## 12. What each mode extracts

- `search` → `{ title, description, headings, snippet, language, linkCount }`
- `llm` → `{ title, chunks[], chunkCount, estimatedTokens, language }` —
  chunks default to 400 words with 40-word overlap so no sentence is
  cut in half across a boundary; tune both in `crawler/extractors.js`
- `data_mining` → `{ metaTags, structuredData (JSON-LD), tables, headings }`

---

## 13. API reference

| Method | Path | Description |
|---|---|---|
| POST | /api/crawl | Start a crawl. Body: { seeds[], mode, maxPages, maxDepth, concurrency, minDelay }. Returns { jobId, status } immediately — the crawl runs in the background. |
| GET | /api/crawl/:jobId | Poll job status: running / completed / failed, plus stats once finished. |
| GET | /api/documents?mode=&limit=&skip= | Paginated list of extracted documents, optionally filtered by mode. |
| GET | /api/health | Liveness + MongoDB connection check. |

---

## 14. Node vs Python — what changed in the port

| Concern | Python (asyncio) | Node (this version) |
|---|---|---|
| Concurrency primitive | asyncio.Lock / asyncio.Condition | None needed — Node is single-threaded, so synchronous state mutations between await points can't interleave. A plain array of pending resolvers (_wait/_notify in frontier.js) replaces Condition.wait()/notify_all(). |
| HTML parsing | BeautifulSoup | Cheerio (jQuery-like API) |
| HTTP client | aiohttp | axios |
| Persistent state | SQLite | MongoDB (VisitedUrl collection) — plus an in-memory fallback for dependency-free local testing |
| 64-bit fingerprints | native Python ints | BigInt — a plain JS Number loses precision above 2^53, which a 64-bit SimHash regularly exceeds |
| Priority queue | heapq (stdlib) | Hand-rolled MinHeap — Node has no builtin equivalent |

---

## 15. Concurrency model

With default config (10 workers, 1-second per-host politeness delay),
throughput is bounded by distinct hosts in flight, not CPU or worker
count. Node is single-threaded for JS execution, but I/O (the
`axios.get` calls) happens off the main thread via libuv — so 10 workers
genuinely have 10 requests in flight concurrently as long as they're
hitting 10 different hosts. If all 10 workers happen to be crawling the
same host, they serialize behind the frontier's per-host gate and
throughput collapses to 1 req/sec regardless of worker count. This is
intentional — it's what "politeness" means — but it's worth naming as
the actual bottleneck rather than "network" or "CPU."

### Capacity estimate

```
Job size:            up to 100,000 pages
Average page size:   ~80 KB (HTML)
Total bandwidth:      100,000 × 80 KB  ≈ 8 GB per job
Concurrency:          10 workers (config.concurrency)
Politeness delay:     1s default per host
Naive throughput:     10 workers × 1 req/s  = 10 pages/sec ceiling
                       (assuming requests spread across many hosts —
                       a single-host crawl is capped at 1 page/sec
                       regardless of worker count, by design)
Time for 100K pages:  ~2.8 hours at 10 pages/sec, IF spread across
                       enough distinct hosts to keep all workers busy
```

---

## 16. Trade-offs table

| Decision | Alternative | Why this choice |
|---|---|---|
| Bloom filter for URL dedup | Set<string> | 33x less memory at 1M URLs; false positives are an acceptable cost, false negatives are impossible |
| Combined priority+politeness structure per host | Mercator's true two-stage (separate front/back queues) | Simpler for a single process; loses cross-host global priority ordering, which doesn't matter until you're distributed anyway |
| MongoDB for all 3 extraction modes | Elasticsearch + vector DB + warehouse (3 systems) | One system to operate at this scale; Atlas Search/Vector Search close the gap if you outgrow it |
| In-memory job registry | CrawlJob Mongo collection | Simpler for a single-instance deployment; explicitly called out as the first thing to change for multi-instance |
| Polling for job status | WebSockets/SSE | Simpler to implement and debug; acceptable latency (2s) for a crawl that takes minutes |
| Cheerio for HTML parsing | jsdom, Playwright | Cheerio doesn't execute JS or build a full DOM — much faster for static HTML, which is the vast majority of crawl targets |
| Longest-prefix-match robots.txt parser | robots-parser npm package | No dependency for the common case; documented as a limitation for */$ wildcard support |

---

## 17. Job persistence — a known simplification

`routes/crawl.js` keeps job status in an in-memory `Map`, which means
job history is lost on server restart and won't work correctly behind
a load balancer with multiple server instances (a status poll could hit
a different instance than the one running the job). For production,
move this to a `CrawlJob` Mongo collection — the shape
(`{status, stats, startedAt, finishedAt}`) is already what you'd store
there; only the read/write calls need to change from `Map.get/set` to
`CrawlJob.findById`/`findByIdAndUpdate`.

---

## 18. Legal & ethical notes

This crawler respects `robots.txt` and its declared `Crawl-delay` by
default — don't disable that in production. Before crawling any site at
scale, check its Terms of Service. If you're extracting text to train
or fine-tune an LLM, check the content's license/copyright status
separately from whether robots.txt permits crawling — the two are not
the same thing.

---

## 19. Known limitations

- `robots.js` implements longest-prefix-match Allow/Disallow only —
  wildcard (`*`) and end-anchor (`$`) patterns from the extended
  robots.txt spec aren't handled. Covers the common case; swap in the
  `robots-parser` npm package if you need full spec compliance.
- No JavaScript rendering for SPA content — see `docs/ARCHITECTURE.md`
  for how to add a Playwright-based fetch tier behind the same
  interface.
- No sitemap.xml ingestion, and re-crawl scheduling isn't implemented
  (this is a one-shot crawl per job).
- Single-process Bloom filter/SimHash list don't scale past one
  machine's memory — see `docs/ARCHITECTURE.md` for the
  distributed/sharded design.
- Crawler-trap detection (e.g. infinite calendar-widget URL generation)
  is not implemented — `maxDepth` bounds most cases, but a per-host
  URL budget would be needed for query-parameter-based traps.
- `fetcher.js` uses fixed exponential backoff on retries and does not
  read `Retry-After` response headers.
- Storage/state write failures (e.g. a transient MongoDB blip) are not
  currently retried at that layer — see `docs/INTERVIEW_GUIDE.md` §12
  for the fix.

For the full distributed-scaling design (Redis-sharded frontier,
consistent hashing, coordination, S3 + MongoDB Atlas Search/Vector
Search fan-out) see `docs/ARCHITECTURE.md`. For a complete
interview-depth walkthrough of every decision above, with anticipated
questions and model answers, see `docs/INTERVIEW_GUIDE.md`.
