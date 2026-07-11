# Enhancements

Eight additions beyond the baseline crawler, each targeting a real gap
that shows up once a crawler runs for more than a few pages — most of
these are the kind of thing you only discover by actually operating a
crawler, not by reading a crawler tutorial. Every one is implemented,
unit-tested, and verified against a real local crawl (see "How each was
verified" at the end of each section).

---

## 1. Adaptive politeness (`crawler/adaptivePoliteness.js`)

Fixed `minDelay` config means either being too slow on hosts that could
handle more load, or too aggressive on hosts that can't — and there's no
way to know which without manually tuning per site. This learns each
host's tolerance automatically using the same asymmetric strategy TCP
congestion control uses:

- **Additive increase:** after a successful fetch, ease the delay down
  slightly (`delay *= 0.95`) — cautious, gradual speed-up.
- **Multiplicative decrease:** after a `429` or `503`, cut speed hard
  (`delay *= 2.0`) — fast, aggressive back-off, because a struggling
  server needs immediate relief, not a slow ramp-down.

Wired into `scheduler.js`: after every fetch, `recordOutcome()` updates
the host's learned delay, and the frontier's per-host delay is set to
`max(robots.txt Crawl-delay, learned delay, config.minDelay)` — the
learned delay can make the crawler more polite than configured, never
less than what robots.txt explicitly demands.

**Verified:** 8 Jest tests (`tests/adaptivePoliteness.test.js`) covering
back-off on 429/503, gradual easing on success, the min/max delay
bounds, and that ordinary 404s don't perturb the delay.

---

## 2. Semantic near-duplicate detection (`crawler/semanticDedup.js`)

SimHash (already in the baseline) catches *syntactic* near-duplicates —
the same words, lightly edited. It completely misses *semantic*
duplicates: the same information said in different words. A press
release and three news outlets' write-ups of it are semantically
redundant but syntactically distinct enough that SimHash lets all four
through.

This adds TF-IDF vectorization + cosine similarity against a rolling
window of recent documents (default 200) — deliberately **not** a
pretrained embedding model, so it works fully offline with zero model
download. Coarser than a real sentence-embedding model, but genuinely
catches same-topic/same-claims documents that pure word-overlap misses.

**Verified:** 5 Jest tests confirming a paraphrased article is flagged
as a near-duplicate of the original, an unrelated article isn't, and
the rolling window correctly evicts old documents. Also confirmed
end-to-end against a real local crawl.

---

## 3. Content quality scoring (`crawler/qualityScore.js`)

The kind of signal real LLM data-curation pipelines (FineWeb,
RefinedWeb-style filtering) compute before a page is allowed into a
training corpus — implemented here with cheap, dependency-free
heuristics instead of a classifier model:

| Signal | What it catches |
|---|---|
| Boilerplate ratio | Pages that are mostly nav/ads/footer with little substance |
| Repetition score | Keyword-stuffed SEO spam and auto-generated pages |
| Language confidence | Non-prose content (keyword lists, code dumps) mistaken for article text |
| Word-length score | Minified code, hash strings, or other non-natural-language content |

Composite score is attached to every extracted document as
`data.qualityScore` (0–1). Filtering is opt-in via
`config.qualityThreshold` — set to 0 (default), nothing is filtered;
set to e.g. `0.4` and low-scoring pages are skipped before storage.

**Verified end-to-end:** ran a real crawl against a 3-page test site —
natural prose scored 0.85–0.96, a keyword-stuffed spam page scored
0.33. At `qualityThreshold: 0.4`, the spam page was correctly excluded
and the decision was recorded in the decision log
(`skip:low_quality`); at a lower threshold it correctly passed through.
Plus 6 Jest tests covering each signal individually.

---

## 4. License/copyright signal detection (`crawler/licenseDetector.js`)

`robots.txt` governs whether a crawler may *fetch* a page — it says
nothing about whether the content may legally be *used* for something
like LLM training. Directly relevant to the current AI-training-data
copyright debate: a page can be fully crawlable per robots.txt while
still being "all rights reserved" content. This detects, per page:

- An explicit Creative Commons license link or meta tag → `cc-licensed`
- An "all rights reserved" text pattern → `all-rights-reserved`
- A Terms-of-Service link with no explicit license → `has-terms-unclear`
- None of the above → `unknown`

Attached to every extracted document as `data.licenseSignal`, so a
downstream training pipeline can filter to license-eligible content
before ingestion. Heuristic, not a legal determination — always have a
human review before training on crawled content at any real scale.

**Verified:** 6 Jest tests, plus confirmed end-to-end that a page with a
`<meta name="license" content="creativecommons.org/...">` tag was
correctly tagged `cc-licensed` in real crawl output.

---

## 5. Self-healing extractor / schema-drift detection (`crawler/extractionHealth.js`)

When a site redesigns its HTML, `cheerio`-based extraction doesn't
crash — it silently starts pulling garbage (empty titles, boilerplate
mistaken for content). Nobody notices until someone happens to inspect
the output. This tracks each domain's typical boilerplate ratio using
Welford's online mean/variance algorithm (O(1) memory per domain,
regardless of crawl length) and flags a page whose extraction shape is
a statistical outlier (default: >3 standard deviations) for that
specific domain.

Turns extraction quality into an observable, alertable metric instead
of a silent black box — `data.schemaDriftFlags` in job stats, plus a
`decisionLog` entry (`flag:schema_drift_suspected`) naming exactly which
page and domain looked wrong.

**Verified:** 4 Jest tests, plus a standalone simulation — 15 pages
establishing a stable ~0.55 baseline, then one page dropping to 0.03
(simulating a broken extractor after a redesign) was correctly flagged
with `zScore: 3.98`.

---

## 6. Explainable frontier decisions (`crawler/decisionLog.js`)

Every skip/flag decision the crawl loop makes (robots-blocked,
exact-duplicate, near-duplicate, semantic-duplicate, low-quality,
schema-drift-suspected, fetch-failed) is recorded with a reason and
detail payload — a bounded ring buffer (default 2000 entries) so "why
didn't page X get crawled" has an actual answer instead of evaporating
the moment the crawl moves on. `job.stats.decisionSummary` (returned
from `Crawler.run()`) gives a grouped count
(`{"skip:low_quality": 1, "fail:fetch_error": 1}`) for a quick health
check without wading through the full log.

**Verified:** 5 Jest tests covering recording, per-URL lookup (newest
first), grouped summaries, and the ring-buffer eviction behavior. Also
visible in every end-to-end smoke test's output.

---

## 7. Extraction replay without re-crawling (`crawler/storage/rawHtmlStorage.js` + `tools/replay.js`)

Changing `extractors.js` (a bug fix, a new field, better chunking)
normally means re-crawling to regenerate output — slower, costs the
target sites new requests, and can never reproduce a page exactly as it
was at original crawl time if it's since changed or gone. Opt-in
(`config.saveRawHtml: true`) raw HTML preservation plus a standalone
replay tool solves this:

```bash
node tools/replay.js <rawHtmlDir> <outputDir> [mode]
```

Reads every stored raw page, re-runs the *current* `extractors.js`
against it, and writes fresh output — zero network requests.

**Verified end-to-end:** ran a real crawl with `saveRawHtml: true`
against a 3-page test site, confirmed 3 raw HTML files were written,
then ran `replay.js` against them with the network server already shut
down — it correctly reprocessed all 3 pages into all 3 extraction
modes using only the stored HTML.

---

## 8. Cost-aware crawl budget (`crawler/hostBudget.js`)

Priority in `frontier.js` is a static number assigned at discovery time.
This makes it dynamic and yield-driven: if a host's last N pages
(rolling window, default 20) were mostly duplicates or low-quality
content, newly discovered links *from that host* are demoted to
`Priority.LOW` instead of the normal `Priority.MEDIUM` — spending less
of the crawl budget on a host that's stopped producing anything new,
without permanently blacklisting it (the rolling window means a host
that recovers and starts publishing fresh content regains normal
priority automatically).

**Verified:** 6 Jest tests covering the low-yield threshold, the
rolling-window recovery behavior, and that the window doesn't grow
unbounded over a long crawl.

---

## How these compose together in `scheduler.js`

Per page, in order: robots check → fetch → **adaptive politeness
update** → exact/near-duplicate check → **semantic duplicate check** →
**quality scoring** → **schema-drift check** → quality-threshold filter
→ **license detection** → save (with `qualityScore`/`licenseSignal`
attached) → **host-budget update** → link discovery (**demoted priority
if the host is low-yield**). Every skip/flag point writes to the
**decision log**. `Crawler.run()`'s return value now includes
`adaptiveDelays` (final learned delay per host) and `decisionSummary`
(grouped counts) alongside the original stats — nothing in the original
`stats` shape was removed, so existing consumers of job status aren't
broken.

## Test coverage added

40 new Jest tests across 7 new test files (bringing the total from 20 to
60), plus three separate end-to-end verifications against a real local
HTTP server: the base crawl (quality/license signals attached
correctly), a quality-threshold run (spam page correctly filtered, low
threshold correctly passes it through), and the raw-HTML-save →
replay.js round trip (network-free re-extraction confirmed working).
