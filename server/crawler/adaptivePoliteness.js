'use strict';

/**
 * Adaptive politeness — instead of a fixed per-host crawl-delay, learn
 * each host's tolerance the way TCP congestion control learns available
 * bandwidth: back off hard on signs of trouble (429/503), and ease up
 * slowly when things are going well. This means the crawler doesn't need
 * a hand-tuned `minDelay` per site — it converges toward each host's
 * actual comfort zone on its own.
 *
 * Additive increase: delay *= INCREASE_FACTOR after every successful
 * fetch (slow, gradual speed-up).
 * Multiplicative decrease: delay *= DECREASE_FACTOR (i.e. much larger)
 * immediately after a 429/503 (fast, aggressive back-off) — the same
 * asymmetry TCP uses, because backing off slowly after congestion keeps
 * hurting the remote server, while speeding up slowly after recovery
 * costs us almost nothing.
 */
class AdaptivePoliteness {
  constructor({
    minDelay = 0.5,
    maxDelay = 30,
    decreaseStep = 0.95, // multiply delay by this after a good fetch (ease up)
    increaseMultiplier = 2.0, // multiply delay by this after 429/503 (back off)
  } = {}) {
    this.minDelay = minDelay;
    this.maxDelay = maxDelay;
    this.decreaseStep = decreaseStep;
    this.increaseMultiplier = increaseMultiplier;
    this.hostDelays = new Map(); // host -> current learned delay (seconds)
  }

  getDelay(host) {
    return this.hostDelays.get(host) ?? this.minDelay;
  }

  /** Call after every fetch to a host, regardless of outcome. */
  recordOutcome(host, { status, timedOut = false } = {}) {
    const current = this.getDelay(host);
    let next = current;

    if (timedOut || status === 429 || status === 503) {
      next = Math.min(this.maxDelay, current * this.increaseMultiplier);
    } else if (status >= 200 && status < 400) {
      next = Math.max(this.minDelay, current * this.decreaseStep);
    }
    // 4xx other than 429, or 5xx other than 503, leave delay unchanged —
    // those are usually page-specific errors, not a signal the host is
    // struggling under load.

    this.hostDelays.set(host, next);
    return next;
  }

  snapshot() {
    return Object.fromEntries(this.hostDelays);
  }
}

module.exports = { AdaptivePoliteness };
