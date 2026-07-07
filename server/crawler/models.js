'use strict';

const Priority = Object.freeze({ HIGH: 0, MEDIUM: 1, LOW: 2 });

class UrlItem {
  constructor({ url, host, priority = Priority.MEDIUM, depth = 0, discoveredFrom = '', seq }) {
    this.url = url;
    this.host = host;
    this.priority = priority;
    this.depth = depth;
    this.discoveredFrom = discoveredFrom;
    this.seq = seq;
    this.addedAt = Date.now();
  }

  static hostOf(url) {
    try {
      return new URL(url).host.toLowerCase();
    } catch {
      return '';
    }
  }
}

/**
 * A minimal generic binary min-heap. Node has no builtin priority queue,
 * so this backs both the frontier's per-host queues (ordered by priority)
 * and its politeness "ready" schedule (ordered by next-allowed timestamp).
 */
class MinHeap {
  constructor(compareFn) {
    this.compare = compareFn;
    this.data = [];
  }

  isEmpty() {
    return this.data.length === 0;
  }

  peek() {
    return this.data[0];
  }

  push(item) {
    this.data.push(item);
    this._bubbleUp(this.data.length - 1);
  }

  pop() {
    const top = this.data[0];
    const last = this.data.pop();
    if (this.data.length) {
      this.data[0] = last;
      this._bubbleDown(0);
    }
    return top;
  }

  _bubbleUp(idx) {
    while (idx > 0) {
      const parent = (idx - 1) >> 1;
      if (this.compare(this.data[idx], this.data[parent]) < 0) {
        [this.data[idx], this.data[parent]] = [this.data[parent], this.data[idx]];
        idx = parent;
      } else {
        break;
      }
    }
  }

  _bubbleDown(idx) {
    const n = this.data.length;
    for (;;) {
      let smallest = idx;
      const left = 2 * idx + 1;
      const right = 2 * idx + 2;
      if (left < n && this.compare(this.data[left], this.data[smallest]) < 0) smallest = left;
      if (right < n && this.compare(this.data[right], this.data[smallest]) < 0) smallest = right;
      if (smallest === idx) break;
      [this.data[idx], this.data[smallest]] = [this.data[smallest], this.data[idx]];
      idx = smallest;
    }
  }
}

module.exports = { Priority, UrlItem, MinHeap };
