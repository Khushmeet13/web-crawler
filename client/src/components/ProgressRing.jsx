const SIZE = 88;
const STROKE = 6;
const RADIUS = (SIZE - STROKE) / 2;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

export default function ProgressRing({ value, max, indeterminate, active }) {
  const pct = max > 0 ? Math.min(1, value / max) : 0;
  const offset = CIRCUMFERENCE * (1 - pct);

  return (
    <div style={styles.wrap}>
      <svg
        width={SIZE}
        height={SIZE}
        viewBox={`0 0 ${SIZE} ${SIZE}`}
        className={indeterminate ? 'ring-spin' : undefined}
      >
        <circle
          cx={SIZE / 2}
          cy={SIZE / 2}
          r={RADIUS}
          fill="none"
          stroke="var(--border)"
          strokeWidth={STROKE}
        />
        <circle
          cx={SIZE / 2}
          cy={SIZE / 2}
          r={RADIUS}
          fill="none"
          stroke={active ? 'var(--accent-green)' : 'var(--text-faint)'}
          strokeWidth={STROKE}
          strokeLinecap="round"
          strokeDasharray={indeterminate ? `${CIRCUMFERENCE * 0.28} ${CIRCUMFERENCE}` : CIRCUMFERENCE}
          strokeDashoffset={indeterminate ? 0 : offset}
          transform={`rotate(-90 ${SIZE / 2} ${SIZE / 2})`}
          style={{ transition: indeterminate ? 'none' : 'stroke-dashoffset 0.6s ease' }}
        />
      </svg>
      <div style={styles.center}>
        <span className="mono" style={styles.value}>
          {max > 0 ? Math.round(pct * 100) : value}
          <span style={styles.unit}>{max > 0 ? '%' : ''}</span>
        </span>
      </div>
    </div>
  );
}

const styles = {
  wrap: { position: 'relative', width: SIZE, height: SIZE, flexShrink: 0 },
  center: {
    position: 'absolute',
    inset: 0,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  value: { fontSize: 18, fontWeight: 600, color: 'var(--text)' },
  unit: { fontSize: 11, color: 'var(--text-faint)', marginLeft: 1 },
};
