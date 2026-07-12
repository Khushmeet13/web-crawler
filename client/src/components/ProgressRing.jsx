const STROKE = 6;

export default function ProgressRing({ value, max, indeterminate, active, size = 88 }) {
  const radius = (size - STROKE) / 2;
  const circumference = 2 * Math.PI * radius;
  const pct = max > 0 ? Math.min(1, value / max) : 0;
  const offset = circumference * (1 - pct);

  return (
    <div style={{ ...styles.wrap, width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className={indeterminate ? 'ring-spin' : undefined}>
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="var(--border)" strokeWidth={STROKE} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={active ? 'var(--accent-green)' : 'var(--text-faint)'}
          strokeWidth={STROKE}
          strokeLinecap="round"
          strokeDasharray={indeterminate ? `${circumference * 0.28} ${circumference}` : circumference}
          strokeDashoffset={indeterminate ? 0 : offset}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
          style={{ transition: indeterminate ? 'none' : 'stroke-dashoffset 0.6s ease' }}
        />
      </svg>
      <div style={styles.center}>
        <span className="mono" style={{ ...styles.value, fontSize: size <= 64 ? 14 : 18 }}>
          {max > 0 ? Math.round(pct * 100) : value}
          <span style={styles.unit}>{max > 0 ? '%' : ''}</span>
        </span>
      </div>
    </div>
  );
}

const styles = {
  wrap: { position: 'relative', flexShrink: 0 },
  center: {
    position: 'absolute',
    inset: 0,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  value: { fontWeight: 600, color: 'var(--text)' },
  unit: { fontSize: 10, color: 'var(--text-faint)', marginLeft: 1 },
};