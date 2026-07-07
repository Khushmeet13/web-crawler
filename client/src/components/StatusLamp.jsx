const LABELS = {
  running: 'Running',
  completed: 'Completed',
  failed: 'Failed',
  queued: 'Queued',
};

export default function StatusLamp({ status, showLabel = true }) {
  return (
    <span style={styles.wrap}>
      <span className={`lamp lamp--${status}`} />
      {showLabel && <span style={styles.label}>{LABELS[status] || status}</span>}
    </span>
  );
}

const styles = {
  wrap: { display: 'inline-flex', alignItems: 'center', gap: 8 },
  label: { fontFamily: 'var(--font-mono)', fontSize: 12, color: 'var(--text-dim)' },
};
