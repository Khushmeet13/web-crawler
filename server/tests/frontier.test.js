'use strict';

const { Frontier } = require('../crawler/frontier');
const { Priority } = require('../crawler/models');

test('priority ordering within the same host', async () => {
  const frontier = new Frontier({ defaultDelay: 0 });
  frontier.add('https://a.com/low', { priority: Priority.LOW });
  frontier.add('https://a.com/high', { priority: Priority.HIGH });

  const first = await frontier.getNext();
  frontier.taskDone();
  expect(first.url).toBe('https://a.com/high');

  const second = await frontier.getNext();
  frontier.taskDone();
  expect(second.url).toBe('https://a.com/low');
});

test('politeness delay enforced per host', async () => {
  const frontier = new Frontier({ defaultDelay: 0.3 });
  frontier.add('https://a.com/1');
  frontier.add('https://a.com/2');

  await frontier.getNext();
  const t0 = Date.now();
  frontier.taskDone();

  await frontier.getNext();
  const elapsed = Date.now() - t0;
  frontier.taskDone();

  expect(elapsed).toBeGreaterThanOrEqual(250); // allow small scheduling jitter
});

test('different hosts do not block each other', async () => {
  const frontier = new Frontier({ defaultDelay: 5 });
  frontier.add('https://a.com/1');
  frontier.add('https://b.com/1');

  const start = Date.now();
  const first = await frontier.getNext();
  frontier.taskDone();
  const second = await frontier.getNext();
  frontier.taskDone();
  const elapsed = Date.now() - start;

  const hosts = new Set([first.host, second.host]);
  expect(hosts).toEqual(new Set(['a.com', 'b.com']));
  expect(elapsed).toBeLessThan(1000); // must not wait for a.com's 5s delay
});

test('duplicate URLs are rejected', async () => {
  const frontier = new Frontier();
  expect(frontier.add('https://a.com/x')).toBe(true);
  expect(frontier.add('https://a.com/x')).toBe(false);
});

test('frontier returns null once drained', async () => {
  const frontier = new Frontier({ defaultDelay: 0 });
  frontier.add('https://a.com/1');

  const item = await frontier.getNext(200);
  expect(item).not.toBeNull();
  frontier.taskDone();

  const done = await frontier.getNext(200);
  expect(done).toBeNull();
});

test('politeness respected even after queue drains and refills', async () => {
  // A host's cooldown must persist even if its queue empties out and a
  // brand-new URL for that host is discovered moments later.
  const frontier = new Frontier({ defaultDelay: 0.3 });
  frontier.add('https://a.com/1');

  await frontier.getNext();
  const fetchTime = Date.now();
  frontier.taskDone(); // host queue is now empty

  frontier.add('https://a.com/2'); // new URL for the same host, right away
  await frontier.getNext();
  const elapsed = Date.now() - fetchTime;
  frontier.taskDone();

  expect(elapsed).toBeGreaterThanOrEqual(250);
});
