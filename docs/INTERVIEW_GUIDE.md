# Interview guide: scalable web crawler (MERN)

This document walks through this project the way you'd present it in a
system design interview — problem framing, architecture, the reasoning
behind each decision, and answers to the questions an interviewer is
likely to push on. Every claim here is tied to an actual file in this
repo, not a hypothetical.

---

## 1. Problem statement (how to open the interview)

Before designing anything, state what you're building and why — this
signals you don't jump to a solution without understanding the problem.

> "I'm building a crawler that serves three downstream consumers from one
> crawl: a search index, an LLM text corpus, and structured data mining.
> Rather than three separate crawlers, one fetch + parse pass feeds three
> pluggable extractors. Scale target is small-to-medium — up to ~100K
> pages per job on a single Node process — prioritizing correctness,
> politeness, and pluggability over raw web-scale throughput. I'll cover
> how the design extends to a distributed, billion-page version at the
> end."

Naming the scale target explicitly matters — an interviewer will ask
"does this work at Google scale?" and the honest answer is "not as
written, and here's exactly what changes if it needs to" (see §10).

### Requirements this implementation satisfies

| Requirement | Where it's handled |
|---|---|
| Respect `robots.txt` and `Crawl-delay` | `server/crawler/robots.js` |
| Never hammer one host | `server/crawler/frontier.js` (politeness) |
| Prioritize important URLs first | `server/crawler/frontier.js` (priority) |
| Don't re-crawl the same URL twice | `server/crawler/bloom.js` + `VisitedUrl` collection |
| Don't store duplicate/near-duplicate content | SHA-256 + `server/crawler/simhash.js` |
| Serve 3 different consumers from 1 crawl | `server/crawler/extractors.js` (strategy pattern) |
| Resume after a crash without re-fetching everything | `server/crawler/state.js` (`MongoCrawlState`) |
| Observable while running | `POST /api/crawl` → poll `GET /api/crawl/:jobId` |

### Explicit non-goals (say these before an interviewer finds them)

- No JavaScript rendering (SPA content is invisible to this crawler).
- No re-crawl scheduling — each job runs once and stops.
- No sitemap.xml ingestion.
- Single-process — this is the "one machine" version of a design that's
  built to extend to many (§10).

---

## 2. Capacity estimate

Interviewers want to see you reason about scale before writing code, even
roughly:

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

That last caveat is the one experienced interviewers listen for: **worker
count only helps if you have enough distinct hosts in flight.** Ten
workers all crawling `example.com` collapse to the same 1 req/sec ceiling
as one worker, because `frontier.js` enforces a single ready-slot per
host regardless of how many workers are polling it.

---

## 3. High-level architecture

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

Say out loud why this shape matters: **fetch and parse happen exactly
once per URL regardless of how many extractors are enabled**
(`--mode all` costs almost nothing extra over a single mode) — this is a
direct consequence of extractors being pure functions over an
already-parsed page object, not each doing their own fetch.

---

## 4. Deep dive: the Frontier (this is what interviewers probe hardest)

This is a practical single-process implementation of the two-stage
Mercator design — priority ordering and per-host politeness — collapsed
into one structure per host for simplicity. Walk through it like this:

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

### The bug worth telling as a story

Early version: a host's re-entry into `readyHeap` after its queue drained
to empty defaulted to "ready immediately" (`ts: 0`). That's wrong — if
`site-a.com`'s queue drains, and a worker discovers a *new* link to
`site-a.com` half a second later, that URL would be fetched immediately,
ignoring the 1-second politeness delay from the fetch that just happened.

**Fix:** track `hostNextAllowed[host]` independently of whether the
host's queue is currently empty. `add()` consults this map (not a
hardcoded 0) when it has to schedule a host that had gone empty. Covered
by a dedicated test:
`tests/frontier.test.js::"politeness respected even after queue drains and refills"`.

**Why this is good interview material:** it shows you test edge cases
that only show up under timing/interleaving, not just happy-path logic —
and that you write a regression test for the specific bug, not just a
patch.

### Why no lock is needed here (Node-specific — a strong signal if asked)

An interviewer familiar with the Python/asyncio version of this same
design might ask "where's your lock?" The answer:

> Node's event loop runs exactly one piece of JS at a time. `add()` and
> `getNext()`'s state mutations never `await` mid-mutation — `getNext()`
> only awaits at the top of its retry loop, in `_wait()`. So two workers'
> calls can interleave *between* ticks, never *during* one. What replaces
> a condition variable is `_wait`/`_notify`: a plain array of pending
> resolvers that `add()` and `taskDone()` flush whenever state changes
> that might unblock a waiting `getNext()`.

---

## 5. Deep dive: three-layer deduplication

| Layer | Mechanism | Catches |
|---|---|---|
| URL-level | Bloom filter, `bloom.js` | Exact same URL crawled twice |
| Content-level, exact | SHA-256 of boilerplate-stripped text | Same content at different URLs (`?utm=`, `www.` vs bare domain) |
| Content-level, near | SimHash + Hamming distance, `simhash.js` | Templated/syndicated content that's *mostly* the same |

### Why Bloom filter, not a `Set` — with real numbers

At 1,000,000 expected URLs and a 0.1% false-positive rate:

```
Bloom filter:  ~1.71 MB  (14.4 million bits, 9 hash functions)
JS Set<string>: ~57 MB   (avg 60 bytes/URL including string overhead)
                → the Bloom filter uses ~33x less memory
```

The cost: ~0.1% of new URLs get incorrectly treated as "already seen" and
silently skipped. That's an acceptable trade — a missed page is much
cheaper than a memory-bound crawler that falls over at scale. **False
negatives are impossible by construction** — once a URL is added, its
bits are always set, so it will never be "not found" incorrectly.

### Why SimHash on top of exact hashing

Exact SHA-256 hashing only catches byte-identical text. A syndicated news
article republished on five sites with a different byline/date/ad slot
produces five completely different SHA-256 digests — one changed
character flips ~50% of the hash's bits. SimHash instead hashes
overlapping 4-word shingles and combines them into a 64-bit fingerprint
where **similar text produces fingerprints that differ in only a handful
of bits** — Hamming distance becomes a similarity measure. Threshold of 4
bits (out of 64) in this implementation; tunable via `simhashThreshold`.

---

## 6. Deep dive: extraction as a strategy pattern

```js
// server/crawler/extractors.js
class SearchEngineExtractor { extract(page, url) { ... } }
class LLMTextExtractor      { extract(page, url) { ... } }
class DataMiningExtractor   { extract(page, url) { ... } }
```

All three implement the same `extract(page, url) -> data` signature over
the same already-parsed `page` object. `buildExtractors(mode)` returns
either one or all three. This is the textbook Strategy pattern, and it's
worth naming explicitly if asked "what design pattern is this" — it
decouples *how a page is fetched/parsed* from *what's done with it*,
which is exactly the seam you'd cut along if you later wanted to add a
fourth consumer (e.g. a link-graph extractor for PageRank) without
touching the crawl loop at all.

---

## 7. Request lifecycle — sequence of a single crawl job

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

**Point worth making explicitly:** `POST /api/crawl` returns
**immediately** (202 Accepted) — the crawl runs as a detached promise, not
inside the request/response cycle. This is the right call for anything
that can take minutes to hours; blocking an HTTP request on it would tie
up a connection and time out on any reasonable client/proxy. Polling
`GET /api/crawl/:jobId` is the standard pattern for long-running
operations exposed over REST (the alternative is WebSockets/SSE for
push-based updates — worth mentioning as a "if I had more time" upgrade).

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

**Why `Mixed` for `data` instead of three separate schemas?** Because the
extractor that produced it already encodes the shape (`mode` tells you
which), and a polymorphic single collection means one query
(`GET /documents?mode=`) serves all three consumers instead of three
separate endpoints/collections. Trade-off: you lose schema validation on
`data`'s inner shape — acceptable here since `data` is always
machine-generated by a known extractor, never user input.

**Why upsert (`findOneAndUpdate` with `upsert: true`) instead of
`insertOne`?** Idempotency. Re-running the same crawl job (or a page
being discovered twice via different link paths before the Bloom filter
catches it) shouldn't create duplicate documents — it should just refresh
the existing one. This also means a crashed-and-restarted crawl is safe
to simply re-run against the same seeds.

---

## 9. Concurrency model, in interview-answer form

> "Q: How many pages can this crawl per second, and what's the
> bottleneck?"

> A: With default config (10 workers, 1-second per-host politeness
> delay), throughput is bounded by **distinct hosts in flight**, not CPU
> or worker count. Node is single-threaded for JS execution, but I/O
> (the `axios.get` calls) happens off the main thread via libuv — so 10
> workers genuinely have 10 requests in flight concurrently as long as
> they're hitting 10 different hosts. If all 10 workers happen to be
> crawling the same host, they serialize behind the frontier's per-host
> gate and throughput collapses to 1 req/sec regardless of worker count.
> This is intentional — it's what "politeness" means — but it's worth
> naming as the actual bottleneck rather than "network" or "CPU."

---

## 10. Scaling to distributed (full detail in `docs/ARCHITECTURE.md`)

Summarized as an interview answer:

1. **Frontier → Redis sorted sets**, sharded by consistent-hashing on
   host. Same host always routes to the same worker — that's what makes
   politeness enforceable *without* cross-machine locking.
2. **Bloom filter → sharded, not shared.** Since URLs are already
   host-sharded for the frontier, give each worker its own local Bloom
   filter for the hosts it owns. A centralized shared Bloom filter (e.g.
   RedisBloom) becomes a throughput bottleneck at scale; sharding avoids
   it entirely.
3. **Storage stays MongoDB, but adds a raw-HTML tier in S3.** MongoDB
   Atlas Search covers the `search` mode's indexing needs, Atlas Vector
   Search can hold LLM chunk embeddings — the same database serves two of
   three consumers without new infrastructure. Raw HTML never belongs in
   a document DB — S3 makes re-extraction possible later without
   re-crawling.
4. **Job tracking → a `CrawlJob` Mongo collection**, replacing the
   in-memory `Map` in `routes/crawl.js` — required the moment you run more
   than one server instance behind a load balancer, since a status poll
   could otherwise land on an instance that isn't running that job.
5. **Coordination** via etcd or a heartbeat collection, to reassign a
   worker's host-hash range if it dies mid-crawl.

---

## 11. Trade-offs table (have this ready verbatim)

| Decision | Alternative | Why this choice |
|---|---|---|
| Bloom filter for URL dedup | `Set<string>` | 33x less memory at 1M URLs; false positives are an acceptable cost, false negatives are impossible |
| Combined priority+politeness structure per host | Mercator's true two-stage (separate front/back queues) | Simpler for a single process; loses cross-host global priority ordering, which doesn't matter until you're distributed anyway |
| MongoDB for all 3 extraction modes | Elasticsearch + vector DB + warehouse (3 systems) | One system to operate at this scale; Atlas Search/Vector Search close the gap if you outgrow it |
| In-memory job registry | `CrawlJob` Mongo collection | Simpler for a single-instance deployment; explicitly called out as the first thing to change for multi-instance |
| Polling for job status | WebSockets/SSE | Simpler to implement and debug; acceptable latency (2s) for a crawl that takes minutes |
| Cheerio for HTML parsing | jsdom, Playwright | Cheerio doesn't execute JS or build a full DOM — much faster for static HTML, which is the vast majority of crawl targets |
| Longest-prefix-match robots.txt parser | `robots-parser` npm package | No dependency for the common case; documented as a limitation for `*`/`$` wildcard support |

---

## 12. Anticipated questions and model answers

**"Why not just use `setInterval` polling everywhere instead of your
custom `_wait`/`_notify`?"**
Polling on a fixed interval means a worker could sit idle for up to that
interval after work becomes available (a new URL is added, or another
worker's `taskDone()` frees a slot). `_notify()` wakes waiting workers
immediately when state actually changes, with `_wait`'s timeout as a
fallback only for the case where a host's cooldown expires with no new
external event (nothing to "notify" about — time just passes).

**"What happens if two different processes both run this crawler against
the same MongoDB, unaware of each other?"**
With the current design: duplicate work. Both would fetch the same URLs
(no shared frontier), though `findOneAndUpdate` upserts mean you wouldn't
get duplicate documents — just wasted fetches and non-atomic double-counting
in each process's local stats. This is exactly why §10's Redis-sharded
frontier is the first thing that has to change for true multi-process
operation — right now, "the frontier" only exists inside one Node
process's memory.

**"How would you detect a crawler trap (e.g. an infinite calendar widget
generating new URLs forever)?"**
Not implemented in this version — worth naming as a gap. Mitigations:
`maxDepth` already bounds hops from a seed, which limits *most* traps.
For URL-based traps (query-parameter explosions), you'd add a per-host
URL budget in the frontier and/or a maximum-unique-paths-per-host cap
before further discovery from that host is throttled.

**"Your fetcher retries on 429/5xx with exponential backoff — what about
`Retry-After` headers?"**
Not read currently — `fetcher.js` always waits `2^attempt` seconds
regardless of what the server asked for. A real improvement: parse
`Retry-After` when present and use it instead of the fixed backoff,
falling back to exponential only when the header is absent.

**"Why `axios` and not the built-in `fetch` (available since Node 18)?"**
Mostly ecosystem maturity for this use case — axios's
`maxContentLength`/`maxRedirects`/`validateStatus` options map directly
onto crawler-specific needs (cap response size, control redirect
following, treat non-2xx as data rather than throwing) with less
boilerplate than wiring the same behavior around native `fetch`. A fair
counter-argument: one fewer dependency by using native `fetch` — legitimate
alternative, not a correctness issue either way.

**"Walk me through what happens if MongoDB is unreachable mid-crawl."**
`storage.save()` and `state.markVisited()` calls would throw. As written,
those errors propagate up through the worker's `try/finally` — the
`finally` still calls `frontier.taskDone()` (so the frontier doesn't
deadlock waiting for that slot), but the specific page's data is lost and
the error isn't currently caught or retried at that layer. Gap worth
naming: wrap storage/state calls in their own try/catch with a
bounded retry, since a transient Mongo blip shouldn't fail an otherwise
successful fetch+extract.

---

## 13. Testing strategy — the pyramid, as built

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

The smoke test is the one most crawler take-homes skip — it's the
difference between "the pieces individually work" and "the pieces
actually work *together*, against real HTTP responses, real redirects,
real content-type headers." It caught nothing on this port specifically,
but it's what actually proved the Node port behaved identically to the
already-verified Python version (3 pages fetched, 2 links discovered,
correct JSON-LD/table extraction — matched exactly).

---

## 14. One-paragraph summary (use this to open, then let questions drive depth)

> "This is a Mercator-style crawler — priority-ordered, per-host-polite
> URL frontier, feeding three pluggable extraction strategies from a
> single fetch+parse pass. It's built API-first: Express exposes
> fire-and-forget job dispatch with poll-based status, MongoDB serves as
> both the resumable crawl-state store and the extracted-document store,
> and the whole thing is deliberately scoped to one process — with an
> explicit, documented path to a Redis-sharded, multi-process version
> when that's actually needed. I can go deep on the frontier's
> concurrency model, the three-layer dedup, or the distributed scaling
> path — where would you like to start?"
