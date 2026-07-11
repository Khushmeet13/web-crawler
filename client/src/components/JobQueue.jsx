import StatusLamp from './StatusLamp.jsx';

export default function JobQueue({ jobs, statuses, selectedJobId, onSelect }) {
  return (
    <div className="panel" style={styles.panel}>
      <div style={styles.header}>
        <span className="eyebrow">Queue</span>
        <span style={styles.count}>{jobs.length}</span>
      </div>

      {jobs.length === 0 ? (
        <p style={styles.empty}>Dispatched crawls will line up here.</p>
      ) : (
        <div style={styles.list}>
          {jobs.map((job) => {
            const status = statuses[job.id]?.status || 'queued';
            const isSelected = job.id === selectedJobId;
            return (
              <button
                key={job.id}
                onClick={() => onSelect(job.id)}
                className="rise-in"
                style={{ ...styles.ticket, ...(isSelected ? styles.ticketSelected : {}) }}
              >
                <StatusLamp status={status} showLabel={false} />
                <div style={styles.ticketBody}>
                  <span className="mono" style={styles.ticketUrl}>
                    {job.seeds[0]}
                    {job.seeds.length > 1 && ` +${job.seeds.length - 1}`}
                  </span>
                  <span style={styles.ticketMeta}>
                    {job.mode} · {job.id.slice(0, 8)}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

const styles = {
  panel: { padding: 16, display: 'flex', flexDirection: 'column', gap: 12, height: 'fit-content' },
  header: { display: 'flex', alignItems: 'center', justifyContent: 'space-between' },
  count: { fontFamily: 'var(--font-mono)', fontSize: 12, color: 'var(--text-faint)' },
  empty: { fontSize: 13, color: 'var(--text-faint)', margin: 0, lineHeight: 1.5 },
  list: { display: 'flex', flexDirection: 'column', gap: 6 },
  ticket: {
    display: 'flex',
    alignItems: 'flex-start',
    gap: 10,
    background: 'transparent',
    border: '1px solid transparent',
    borderRadius: 'var(--radius-sm)',
    padding: '9px 10px',
    textAlign: 'left',
    width: '100%',
  },
  ticketSelected: {
    background: 'var(--panel-raised)',
    borderColor: 'var(--border-strong)',
  },
  ticketBody: { display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0, marginTop: 1 },
  ticketUrl: {
    fontSize: 12,
    color: 'var(--text)',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    maxWidth: 220,
  },
  ticketMeta: { fontSize: 11, color: 'var(--text-faint)', fontFamily: 'var(--font-mono)' },
};
