import StatusLamp from './StatusLamp.jsx';
import ProgressRing from './ProgressRing.jsx';

const STAT_FIELDS = [
  { key: 'pagesFetched', label: 'Fetched' },
  { key: 'pagesFailed', label: 'Failed' },
  { key: 'pagesSkipped', label: 'Skipped' },
  { key: 'duplicatesSkipped', label: 'Duplicates' },
  { key: 'semanticDuplicatesSkipped', label: 'Semantic dupes' },
  { key: 'lowQualitySkipped', label: 'Low quality' },
  { key: 'robotsBlocked', label: 'Robots-blocked' },
  { key: 'schemaDriftFlags', label: 'Drift flags' },
  { key: 'hostsDeprioritized', label: 'Hosts down-weighted' },
  { key: 'urlsDiscovered', label: 'Discovered' },
];

function Stat({ label, value }) {
  return (
    <div style={styles.stat}>
      <span key={value} className="mono rise-in" style={styles.statValue}>
        {value ?? 0}
      </span>
      <span style={styles.statLabel}>{label}</span>
    </div>
  );
}

export default function JobStatus({ jobId, job, maxPages }) {
  if (!jobId) {
    return (
      <div className="panel" style={styles.panelEmpty}>
        <p style={styles.emptyText}>Select a job, or dispatch a new one, to see live telemetry.</p>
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
        <span className="mono" style={styles.jobId}>
          {jobId.slice(0, 8)}
        </span>
        {job && <StatusLamp status={job.status} />}
      </div>

      {job?.status === 'failed' && job.error && <p style={styles.errorText}>{job.error}</p>}

      {isConnecting ? (
        <div style={styles.connecting}>
          <ProgressRing value={0} max={0} indeterminate active size={56} />
          <span className="mono shimmer-text" style={styles.connectingText}>
            starting up…
          </span>
        </div>
      ) : (
        <div style={styles.strip}>
          <ProgressRing value={stats.pagesFetched || 0} max={maxPages || 0} active={isRunning} size={56} />
          <div style={styles.statRow}>
            {STAT_FIELDS.map((f) => (
              <Stat key={f.key} label={f.label} value={stats[f.key]} />
            ))}
            {typeof stats.bytesDownloaded === 'number' && (
              <Stat label="KB downloaded" value={Math.round(stats.bytesDownloaded / 1024)} />
            )}
          </div>
        </div>
      )}
    </div>
  );
}

const styles = {
  panel: { padding: '18px 22px', display: 'flex', flexDirection: 'column', gap: 14 },
  panelEmpty: { padding: '18px 22px' },
  header: { display: 'flex', alignItems: 'center', justifyContent: 'space-between' },
  jobId: { fontSize: 13, color: 'var(--text-dim)' },
  emptyText: { fontSize: 13, color: 'var(--text-faint)', margin: 0, lineHeight: 1.5 },
  errorText: {
    color: 'var(--accent-coral)',
    fontSize: 13,
    margin: 0,
    background: 'rgba(239, 122, 104, 0.1)',
    border: '1px solid var(--accent-coral-dim)',
    borderRadius: 'var(--radius-sm)',
    padding: '8px 12px',
  },
  connecting: { display: 'flex', alignItems: 'center', gap: 14 },
  connectingText: { fontSize: 13 },
  strip: { display: 'flex', alignItems: 'center', gap: 20, flexWrap: 'wrap' },
  statRow: { display: 'flex', gap: 22, flexWrap: 'wrap', flex: 1 },
  stat: { display: 'flex', flexDirection: 'column', gap: 2, minWidth: 64 },
  statValue: { fontSize: 18, fontWeight: 600, color: 'var(--text)' },
  statLabel: { fontSize: 10, color: 'var(--text-faint)', textTransform: 'uppercase', letterSpacing: '0.05em' },
};