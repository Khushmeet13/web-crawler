# Architecture

## Single-process design

```
Seed URLs → Frontier → Fetcher → Duplicate check → Parser → Extractor(s) → Storage
                ↑                                              |
                └──────────────── new links ──────────────────┘
```

A configurable number of `_worker` coroutines (JS async functions run
concurrently via `Promise.all`, default 10) share one `Frontier`, one
`RobotsCache`, and one `Fetcher` instance.

### Why the frontier doesn't need a lock in Node

The Python version used `asyncio.Lock` around the frontier's critical
sections because multiple coroutines could otherwise interleave
mid-mutation across an `await` point. Node's event loop runs exactly one
piece of JS at a time — two `_worker` calls never execute simultaneously,
only *concurrently* (interleaved at `await` boundaries). As long as
`add()` and the synchronous portion of `getNext()` never `await` in the
middle of mutating shared state, no other coroutine can observe a
half-updated frontier. Both methods here are written that way
deliberately: `add()` is fully synchronous, and `getNext()` only awaits
at the top of its loop (`_wait`), never between reading and mutating
`hostQueues`/`readyHeap`.

What replaces `asyncio.Condition` is `_wait`/`_notify`: a plain array of
pending resolver callbacks. `getNext()` calls `_wait(timeout)` when
nothing is ready, which returns a promise that resolves either when
`_notify()` is called (a new URL was added, or a slot freed up via
`taskDone()`) or when the timeout elapses (so a host's cooldown expiring
is still noticed even with no new `add()` calls). This is a deliberately
minimal substitute for a proper condition variable — good enough for one
process, and replaced entirely by Redis pub/sub or blocking pops in the
distributed design below.

### Same politeness edge case, same fix

`hostNextAllowed` tracks each host's cooldown independently of whether its
queue currently has anything queued. Without it: a host's queue drains to
empty, its cooldown entry is removed from the ready-heap, and if a *new*
URL for that same host is discovered a moment later, `add()` would
schedule it as immediately ready — bypassing the politeness delay from
the host's last fetch just because the queue happened to be empty at the
wrong instant. `hostNextAllowed` is updated on every fetch regardless of
whether the queue empties afterward, and `add()` consults it (rather than
defaulting to "ready now") whenever it has to reschedule a host that had
gone empty. Covered by
`tests/frontier.test.js::"politeness respected even after queue drains and refills"`.

### Deduplication — three layers, same as the Python version

- **URL-level**: Bloom filter (`crawler/bloom.js`), using two independent
  SHA-256 digests combined via the Kirsch-Mitzenmacher technique to
  simulate `numHashes` hash functions cheaply.
- **Content-level, exact**: SHA-256 of the boilerplate-stripped text.
- **Content-level, near**: SimHash (`crawler/simhash.js`) with Hamming
  distance thresholding — implemented with `BigInt` throughout, since a
  64-bit fingerprint exceeds `Number.MAX_SAFE_INTEGER` (2^53 − 1) and
  would silently lose precision as a regular JS number.

## Scaling to a distributed crawl

The same scaling story as the Python version, mapped onto MERN-specific
tools:

### 1. Frontier → Redis, sharded by host

Replace `hostQueues`/`readyHeap` with Redis sorted sets — one per
host-hash-bucket, scored by `(priority, timestamp)`. Consistent hashing
on `host` assigns each host to a fixed worker permanently, which is what
makes per-host politeness enforceable without cross-machine coordination.
`ioredis` or `node-redis` both support the `ZADD`/`ZRANGEBYSCORE`
primitives needed; `getNext()`'s polling loop becomes a
`ZRANGEBYSCORE key 0 <now> LIMIT 0 1` against the local shard.

### 2. Bloom filter → sharded, not centralized

Same conclusion as the Python version: since URLs are already sharded by
host for the frontier, give each worker its own local Bloom filter seeded
only with URLs for the hosts it owns. No cross-machine coordination
needed, and it avoids a shared Bloom filter (e.g. the RedisBloom module)
becoming a throughput bottleneck.

### 3. Storage — MongoDB already does double duty here

Unlike the Python version (which needed a fan-out to
Elasticsearch/Kafka/a warehouse designed from scratch), a MongoDB
collection can directly serve two of the three downstream needs without
extra infrastructure:
- **`search` mode** → MongoDB Atlas Search (Lucene-based full-text search
  built directly on your existing collection) or a `$text` index on
  `data.snippet`/`data.title` for smaller deployments — no separate
  Elasticsearch cluster needed unless you outgrow it.
- **`data_mining` mode** → query directly with the aggregation framework,
  or use MongoDB's Kafka connector to stream into a warehouse once volume
  justifies it.
- **`llm` mode** → still needs a vector store — MongoDB Atlas Vector
  Search is a legitimate option here too, keeping everything in one
  system — chunk further, embed, and store vectors alongside the document
  or in a dedicated vector store.
- Raw HTML, regardless of mode, should still go to S3/GCS rather than
  MongoDB — large binary blobs don't belong in a document database, and
  keeping raw HTML separately lets you re-run extraction later without
  re-crawling if `extractors.js` changes.

### 4. Coordination

A lightweight coordinator (etcd, or a `Workers` Mongo collection with a
TTL-based heartbeat) tracks which worker owns which host-hash range and
reassigns it when a worker's heartbeat lapses.

### 5. Fetching at scale

- Node's default HTTP agent already pools connections and caches DNS
  lookups reasonably well via the OS resolver; for very high throughput,
  pin a longer-TTL local resolver cache per worker process.
- Rate-limit at the IP level in addition to the host level for the same
  reason as the Python version — shared CDN IP ranges can trigger abuse
  detection even while correctly respecting per-host politeness.
- Keep a separate Playwright-based fetch tier for JS-rendered pages,
  pooled independently from the lightweight axios-based fetch tier — it's
  10-100x more expensive per page and shouldn't compete for the same
  worker pool's capacity.

## Job tracking at scale

The in-memory `Map` in `routes/crawl.js` (see README's "Job persistence"
section) is the first thing to change for a multi-instance deployment —
move it to a `CrawlJob` collection so any server instance behind a load
balancer can answer a status poll for a job that a *different* instance
is actually running.

## Data flow by use case (distributed end-state)

```
Crawl workers → raw HTML → S3
                    ↓
              Parser + Extractors
                    ↓
       ┌────────────┼────────────┐
       ↓            ↓            ↓
  search mode    llm mode    data_mining mode
       ↓            ↓            ↓
 MongoDB Atlas   Chunk + embed   MongoDB
   Search       → Atlas Vector   aggregation /
                   Search         warehouse
```

The extractor classes in `crawler/extractors.js` are exactly the unit of
work that would run on whichever worker consumes each mode in this
end-state design — moving from single-process to distributed changes
where extraction is invoked from, not the extraction logic itself.
