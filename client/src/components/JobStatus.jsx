import StatusLamp from './StatusLamp.jsx';
import ProgressRing from './ProgressRing.jsx';
import ActivityFeed from './ActivityFeed.jsx';

const STAT_FIELDS = [
  { key: 'pagesFetched', label: 'Fetched' },
  { key: 'pagesFailed', label: 'Failed' },
  { key: 'pagesSkipped', label: 'Skipped' },
  { key: 'duplicatesSkipped', label: 'Duplicates' },
  { key: 'semanticDuplicatesSkipped', label: 'Semantic dupes' },
  { key: 'lowQualitySkipped', label: 'Low quality' },
  { key: 'robotsBlocked', label: 'Robots-blocked' },
  { key: 'schemaDriftFlags', label: 'Drift flags' },
  { key: 'hostsDeprioritized', label: 'Hosts deprioritized' },
  { key: 'urlsDiscovered', label: 'Discovered' },
];

function StatNumber({ label, value }) {
  return (
    <div style={styles.stat}>
      <span key={value} className="mono rise-in" style={styles.statValue}>
        {value ?? 0}
      </span>
      <span style={styles.statLabel}>{label}</span>
    </div>
  );
}

export default function JobStatus({ jobId, job, maxPages, activity = [] }) {
  if (!jobId) {
    return (
      <div className="panel" style={styles.panelEmpty}>
        <p style={styles.emptyText}>
          Select a job from the queue, or dispatch a new one, to see live telemetry.
        </p>
      </div>
    );
  }

  const isRunning = job?.status === 'running';
  const hasStats = Boolean(job?.stats);
  const stats = job?.stats || {};
  const isConnecting = isRunning && !hasStats;

  return (
    <div className={`panel rise-in ${isRunning ? 'scan-bar' : ''}`} style={styles.panel}>
      <div style={styles.header}>
        <div>
          <span className="eyebrow">Telemetry</span>
          <h3 style={styles.title} className="mono">
            {jobId.slice(0, 8)}
          </h3>
        </div>
        {job && <StatusLamp status={job.status} />}
      </div>

      {job?.status === 'failed' && job.error && <p style={styles.errorText}>{job.error}</p>}

      {isConnecting ? (
        <div style={styles.connecting}>
          <ProgressRing value={0} max={0} indeterminate active />
          <div style={styles.connectingText}>
            <span className="mono shimmer-text" style={styles.connectingHeadline}>
              starting up…
            </span>
            <span style={styles.connectingSub}>
              spinning up workers, checking robots.txt, warming the frontier
            </span>
          </div>
        </div>
      ) : (
        <>
          <div style={styles.body}>
            <ProgressRing value={stats.pagesFetched || 0} max={maxPages || 0} active={isRunning} />
            <div style={styles.statGrid}>
              {STAT_FIELDS.map((f) => (
                <StatNumber key={f.key} label={f.label} value={stats[f.key]} />
              ))}
            </div>
          </div>

          <ActivityFeed entries={activity} live={isRunning} />

          {typeof stats.bytesDownloaded === 'number' && (
            <p style={styles.footer}>
              <span className="mono">{stats.bytesDownloaded.toLocaleString()}</span> bytes downloaded
            </p>
          )}
        </>
      )}
    </div>
  );
}

const styles = {
  panel: { padding: 24, display: 'flex', flexDirection: 'column', gap: 20 },
  panelEmpty: { padding: 24 },
  header: { display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between' },
  title: { margin: '4px 0 0', fontSize: 16, fontWeight: 500, color: 'var(--text)' },
  emptyText: { fontSize: 13, color: 'var(--text-faint)', margin: 0, lineHeight: 1.5, maxWidth: 380 },
  errorText: {
    color: 'var(--accent-coral)',
    fontSize: 13,
    margin: 0,
    background: 'rgba(239, 122, 104, 0.1)',
    border: '1px solid var(--accent-coral-dim)',
    borderRadius: 'var(--radius-sm)',
    padding: '8px 12px',
  },
  connecting: { display: 'flex', alignItems: 'center', gap: 20, padding: '8px 0' },
  connectingText: { display: 'flex', flexDirection: 'column', gap: 4 },
  connectingHeadline: { fontSize: 14 },
  connectingSub: { fontSize: 12, color: 'var(--text-faint)' },
  body: { display: 'flex', gap: 24, alignItems: 'center', flexWrap: 'wrap' },
  statGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(100px, 1fr))',
    gap: 16,
    flex: 1,
    minWidth: 240,
  },
  stat: { display: 'flex', flexDirection: 'column', gap: 4 },
  statValue: { fontSize: 22, fontWeight: 600, color: 'var(--text)' },
  statLabel: { fontSize: 10.5, color: 'var(--text-faint)', textTransform: 'uppercase', letterSpacing: '0.06em' },
  footer: { fontSize: 12, color: 'var(--text-dim)', margin: 0, borderTop: '1px solid var(--border)', paddingTop: 16 },
};
