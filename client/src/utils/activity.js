/**
 * Turns the difference between two poll snapshots into readable log
 * lines — "3 pages fetched", "1 duplicate skipped" — so the running
 * state feels alive even though we're only polling a snapshot every
 * couple of seconds, not streaming individual events.
 */
const FIELD_ORDER = [
  'pagesFetched',
  'urlsDiscovered',
  'duplicatesSkipped',
  'semanticDuplicatesSkipped',
  'lowQualitySkipped',
  'schemaDriftFlags',
  'hostsDeprioritized',
  'robotsBlocked',
  'pagesSkipped',
  'pagesFailed',
];

const FIELD_MESSAGE = {
  pagesFetched: (n) => `${n} page${n === 1 ? '' : 's'} fetched`,
  urlsDiscovered: (n) => `${n} new URL${n === 1 ? '' : 's'} discovered`,
  duplicatesSkipped: (n) => `${n} duplicate${n === 1 ? '' : 's'} skipped`,
  semanticDuplicatesSkipped: (n) => `${n} semantic duplicate${n === 1 ? '' : 's'} caught`,
  lowQualitySkipped: (n) => `${n} low-quality page${n === 1 ? '' : 's'} filtered`,
  schemaDriftFlags: (n) => `${n} schema drift flag${n === 1 ? '' : 's'} raised`,
  hostsDeprioritized: (n) => `${n} host${n === 1 ? '' : 's'} deprioritized`,
  robotsBlocked: (n) => `${n} page${n === 1 ? '' : 's'} blocked by robots.txt`,
  pagesSkipped: (n) => `${n} non-HTML page${n === 1 ? '' : 's'} skipped`,
  pagesFailed: (n) => `${n} fetch${n === 1 ? '' : 'es'} failed`,
};

const FIELD_TONE = {
  pagesFetched: 'ok',
  urlsDiscovered: 'info',
  duplicatesSkipped: 'warn',
  semanticDuplicatesSkipped: 'warn',
  lowQualitySkipped: 'warn',
  schemaDriftFlags: 'warn',
  hostsDeprioritized: 'warn',
  robotsBlocked: 'err',
  pagesSkipped: 'muted',
  pagesFailed: 'err',
};

let seq = 0;

export function computeActivityEntries(prevStats, nextStats) {
  const entries = [];
  for (const key of FIELD_ORDER) {
    const prev = prevStats?.[key] ?? 0;
    const next = nextStats?.[key] ?? 0;
    const delta = next - prev;
    if (delta > 0) {
      seq += 1;
      entries.push({
        id: `${key}-${Date.now()}-${seq}`,
        message: FIELD_MESSAGE[key](delta),
        tone: FIELD_TONE[key],
        at: Date.now(),
      });
    }
  }
  return entries;
}
