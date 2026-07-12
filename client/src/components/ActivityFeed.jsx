import { useEffect, useRef } from 'react';

const TONE_COLOR = {
  ok: 'var(--accent-green)',
  info: 'var(--accent-blue)',
  warn: 'var(--accent-amber)',
  err: 'var(--accent-coral)',
  muted: 'var(--text-faint)',
};

function timeAgo(ts) {
  const seconds = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (seconds < 5) return 'now';
  if (seconds < 60) return `${seconds}s ago`;
  return `${Math.round(seconds / 60)}m ago`;
}

export default function ActivityFeed({ entries, live, jobError }) {
  const scrollRef = useRef(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [entries.length, jobError]);

  // If the job failed before producing any stat deltas, there's nothing
  // to diff — but the user still needs to know *something* happened.
  const displayEntries = jobError
    ? [...entries, { id: 'job-error', message: `job failed: ${jobError}`, tone: 'err', at: Date.now() }]
    : entries;

  return (
    <div style={styles.wrap}>
      <div style={styles.header}>
        <span style={styles.headerLabel}>Activity</span>
        {live && (
          <span style={styles.liveBadge}>
            <span className="lamp lamp--running" />
            live
          </span>
        )}
      </div>
      <div ref={scrollRef} className="mono" style={styles.feed}>
        {displayEntries.length === 0 ? (
          <div style={styles.empty}>
            {live ? <span className="shimmer-text">waiting for the first page…</span> : 'no activity yet'}
          </div>
        ) : (
          displayEntries.map((entry) => (
            <div key={entry.id} className="rise-in" style={styles.line}>
              <span style={{ ...styles.dot, background: TONE_COLOR[entry.tone] }} />
              <span style={styles.message}>{entry.message}</span>
              <span style={styles.time}>{timeAgo(entry.at)}</span>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

const styles = {
  wrap: { display: 'flex', flexDirection: 'column', gap: 8 },
  header: { display: 'flex', alignItems: 'center', justifyContent: 'space-between' },
  headerLabel: {
    fontSize: 11,
    letterSpacing: '0.08em',
    textTransform: 'uppercase',
    color: 'var(--text-faint)',
  },
  liveBadge: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 6,
    fontSize: 11,
    color: 'var(--accent-green)',
    fontFamily: 'var(--font-mono)',
  },
  feed: {
    height: 160,
    overflowY: 'auto',
    background: 'var(--panel-raised)',
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius-sm)',
    padding: '10px 12px',
    display: 'flex',
    flexDirection: 'column',
    gap: 6,
  },
  empty: { fontSize: 12, color: 'var(--text-faint)', padding: '4px 2px' },
  line: { display: 'flex', alignItems: 'center', gap: 8, fontSize: 12 },
  dot: { width: 6, height: 6, borderRadius: '50%', flexShrink: 0 },
  message: { color: 'var(--text-dim)', flex: 1, minWidth: 0 },
  time: { color: 'var(--text-faint)', fontSize: 11, flexShrink: 0 },
};