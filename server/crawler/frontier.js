'use strict';

const { BloomFilter } = require('./bloom');
const { Priority, UrlItem, MinHeap } = require('./models');

/**
 * URL frontier — a practical single-process implementation of the
 * Mercator-style two-stage design: priority ordering within a host, and
 * politeness (per-host rate limiting) across hosts.
 *
 * Node is single-threaded, so unlike the Python/asyncio version this
 * needs no explicit lock — synchronous state mutations between `await`
 * points can't be interleaved. What it does need is a way for `getNext()`
 * to asynchronously wait when nothing is ready yet, and to wake up when
 * `add()`/`taskDone()` changes that. `_wait`/`_notify` implement exactly
 * that with a plain array of pending resolvers — the same role
 * `asyncio.Condition` played in the Python version.
 */
class Frontier {
  constructor({ defaultDelay = 1.0, expectedUrls = 1_000_000, seenUrls = [] } = {}) {
    this.defaultDelay = defaultDelay;
    this.seen = new BloomFilter(expectedUrls);
    seenUrls.forEach((u) => this.seen.add(u));

    this.hostQueues = new Map(); // host -> MinHeap<UrlItem> ordered by priority
    this.readyHeap = new MinHeap((a, b) => a.ts - b.ts); // {ts, host}
    this.hostDelay = new Map(); // host -> override delay (seconds)
    this.hostNextAllowed = new Map(); // host -> next-allowed timestamp (ms)

    this.seq = 0;
    this.pendingCount = 0;
    this.inflight = 0;
    this.waiters = [];
  }

  _notify() {
    const waiters = this.waiters;
    this.waiters = [];
    waiters.forEach((resolve) => resolve());
  }

  _wait(timeoutMs) {
    return new Promise((resolve) => {
      const timer = setTimeout(resolve, timeoutMs);
      this.waiters.push(() => {
        clearTimeout(timer);
        resolve();
      });
    });
  }

  setHostDelay(host, delaySeconds) {
    this.hostDelay.set(host, delaySeconds);
  }

  /** Add a URL if it hasn't been seen before. Returns true if added. */
  add(url, { priority = Priority.MEDIUM, depth = 0, discoveredFrom = '' } = {}) {
    if (this.seen.has(url)) return false;
    this.seen.add(url);

    const host = UrlItem.hostOf(url);
    const item = new UrlItem({ url, host, priority, depth, discoveredFrom, seq: this.seq++ });

    if (!this.hostQueues.has(host)) {
      this.hostQueues.set(host, new MinHeap((a, b) => a.priority - b.priority || a.seq - b.seq));
    }
    const queue = this.hostQueues.get(host);
    const wasEmpty = queue.isEmpty();
    queue.push(item);
    this.pendingCount++;

    if (wasEmpty) {
      // Respect any cooldown left over from this host's last fetch, even
      // though its queue had drained to empty in the meantime.
      const readyTs = this.hostNextAllowed.get(host) || 0;
      this.readyHeap.push({ ts: readyTs, host });
    }
    this._notify();
    return true;
  }

  /**
   * Return the next URL to fetch, waiting (politely) until one is ready,
   * or null once the frontier is empty and nothing is in flight.
   */
  async getNext(pollTimeoutMs = 5000) {
    for (;;) {
      if (this.readyHeap.isEmpty()) {
        if (this.pendingCount === 0 && this.inflight === 0) return null;
        await this._wait(pollTimeoutMs);
        continue;
      }

      const { ts, host } = this.readyHeap.peek();
      const now = Date.now();
      if (ts > now) {
        await this._wait(Math.min(ts - now, pollTimeoutMs));
        continue;
      }

      this.readyHeap.pop();
      const queue = this.hostQueues.get(host);
      if (!queue || queue.isEmpty()) continue; // already drained via another path

      const item = queue.pop();
      this.pendingCount--;
      this.inflight++;

      const delaySeconds = this.hostDelay.get(host) ?? this.defaultDelay;
      const nextAllowed = Date.now() + delaySeconds * 1000;
      this.hostNextAllowed.set(host, nextAllowed);

      if (!queue.isEmpty()) {
        this.readyHeap.push({ ts: nextAllowed, host });
      } else {
        this.hostQueues.delete(host);
      }

      return item;
    }
  }

  taskDone() {
    this.inflight--;
    this._notify();
  }
}

module.exports = { Frontier };
