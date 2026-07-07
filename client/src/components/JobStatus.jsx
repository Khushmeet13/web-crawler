import StatusLamp from './StatusLamp.jsx';

const STAT_FIELDS = [
  { key: 'pagesFetched', label: 'Fetched' },
  { key: 'pagesFailed', label: 'Failed' },
  { key: 'pagesSkipped', label: 'Skipped' },
  { key: 'duplicatesSkipped', label: 'Duplicates' },
  { key: 'robotsBlocked', label: 'Robots-blocked' },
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

export default function JobStatus({ jobId, job }) {
  if (!jobId) {
    return (
      <div className="panel" style={styles.panelEmpty}>
        <p style={styles.emptyText}>Select a job from the queue, or dispatch a new one, to see live telemetry.</p>
      </div>
    );
  }

  if (!job) {
    return (
      <div className="panel" style={styles.panel}>
        <p style={styles.emptyText}>Connecting to job {jobId.slice(0, 8)}…</p>
      </div>
    );
  }

  const stats = job.stats || {};

  return (
    <div className="panel rise-in" style={styles.panel}>
      <div style={styles.header}>
        <div>
          <span className="eyebrow">Telemetry</span>
          <h3 style={styles.title} className="mono">
            {jobId.slice(0, 8)}
          </h3>
        </div>
        <StatusLamp status={job.status} />
      </div>

      {job.status === 'failed' && job.error && <p style={styles.errorText}>{job.error}</p>}

      <div style={styles.statGrid}>
        {STAT_FIELDS.map((f) => (
          <StatNumber key={f.key} label={f.label} value={stats[f.key]} />
        ))}
      </div>

      {typeof stats.bytesDownloaded === 'number' && (
        <p style={styles.footer}>
          <span className="mono">{stats.bytesDownloaded.toLocaleString()}</span> bytes downloaded
        </p>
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
  statGrid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))', gap: 16 },
  stat: { display: 'flex', flexDirection: 'column', gap: 4 },
  statValue: { fontSize: 26, fontWeight: 600, color: 'var(--text)' },
  statLabel: { fontSize: 11, color: 'var(--text-faint)', textTransform: 'uppercase', letterSpacing: '0.06em' },
  footer: { fontSize: 12, color: 'var(--text-dim)', margin: 0, borderTop: '1px solid var(--border)', paddingTop: 16 },
};
