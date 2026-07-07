import { useCallback, useEffect, useRef, useState } from 'react';
import CrawlForm from './components/CrawlForm.jsx';
import JobQueue from './components/JobQueue.jsx';
import JobStatus from './components/JobStatus.jsx';
import DocumentList from './components/DocumentList.jsx';
import { getCrawlStatus } from './api.js';

const POLL_INTERVAL_MS = 2000;

export default function App() {
  const [jobs, setJobs] = useState([]); // [{ id, seeds, mode, dispatchedAt }]
  const [statuses, setStatuses] = useState({}); // id -> { status, stats, error }
  const [selectedJobId, setSelectedJobId] = useState(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const statusesRef = useRef(statuses);
  statusesRef.current = statuses;

  const handleJobStarted = useCallback((jobId, seeds, mode) => {
    setJobs((prev) => [{ id: jobId, seeds, mode, dispatchedAt: new Date() }, ...prev]);
    setStatuses((prev) => ({ ...prev, [jobId]: { status: 'running' } }));
    setSelectedJobId(jobId);
  }, []);

  // Centralized polling: every tick, refresh the status of any job that
  // isn't in a terminal state yet. A single interval covers every ticket
  // in the queue, so the sidebar and the telemetry panel always agree.
  useEffect(() => {
    const timer = setInterval(async () => {
      const pending = jobs.filter((j) => {
        const s = statusesRef.current[j.id]?.status;
        return s === 'running' || !s;
      });
      if (pending.length === 0) return;

      const results = await Promise.all(
        pending.map((j) => getCrawlStatus(j.id).catch((err) => ({ status: 'failed', error: err.message })))
      );

      setStatuses((prev) => {
        const next = { ...prev };
        let anyFinished = false;
        pending.forEach((job, i) => {
          next[job.id] = results[i];
          if (results[i].status !== 'running') anyFinished = true;
        });
        if (anyFinished) setRefreshKey((k) => k + 1);
        return next;
      });
    }, POLL_INTERVAL_MS);

    return () => clearInterval(timer);
  }, [jobs]);

  return (
    <div style={styles.page}>
      <header style={styles.header}>
        <div style={styles.brand}>
          <span className="mono" style={styles.brandMark}>
            ▲FRONTIER
          </span>
          <span style={styles.brandTagline}>Crawl dispatch &amp; extraction console</span>
        </div>
      </header>

      <div className="app-layout">
        <aside style={styles.sidebar}>
          <JobQueue jobs={jobs} statuses={statuses} selectedJobId={selectedJobId} onSelect={setSelectedJobId} />
        </aside>

        <main style={styles.main}>
          <CrawlForm onJobStarted={handleJobStarted} />
          <JobStatus jobId={selectedJobId} job={selectedJobId ? statuses[selectedJobId] : null} />
          <DocumentList refreshKey={refreshKey} />
        </main>
      </div>
    </div>
  );
}

const styles = {
  page: { minHeight: '100%', display: 'flex', flexDirection: 'column' },
  header: { padding: '20px 32px', borderBottom: '1px solid var(--border)' },
  brand: { display: 'flex', alignItems: 'baseline', gap: 12, maxWidth: 1180, margin: '0 auto', width: '100%' },
  brandMark: { fontSize: 16, fontWeight: 600, letterSpacing: '0.02em', color: 'var(--accent-green)' },
  brandTagline: { fontSize: 13, color: 'var(--text-faint)' },
  sidebar: { minWidth: 0 },
  main: { display: 'flex', flexDirection: 'column', gap: 20, minWidth: 0 },
};
