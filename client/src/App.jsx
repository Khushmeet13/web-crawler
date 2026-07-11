import { useCallback, useEffect, useRef, useState } from 'react';
import CrawlForm from './components/CrawlForm.jsx';
import JobQueue from './components/JobQueue.jsx';
import JobStatus from './components/JobStatus.jsx';
import DocumentList from './components/DocumentList.jsx';
import { getCrawlStatus } from './api.js';
import { computeActivityEntries } from './utils/activity.js';

const POLL_INTERVAL_MS = 2000;
const MAX_LOG_ENTRIES = 40;

export default function App() {
  const [jobs, setJobs] = useState([]); // [{ id, seeds, mode, maxPages, dispatchedAt }]
  const [statuses, setStatuses] = useState({}); // id -> { status, stats, error }
  const [activityLogs, setActivityLogs] = useState({}); // id -> [{ id, message, tone, at }]
  const [selectedJobId, setSelectedJobId] = useState(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const statusesRef = useRef(statuses);
  statusesRef.current = statuses;

  const handleJobStarted = useCallback((jobId, seeds, mode, maxPages) => {
    setJobs((prev) => [{ id: jobId, seeds, mode, maxPages, dispatchedAt: new Date() }, ...prev]);
    setStatuses((prev) => ({ ...prev, [jobId]: { status: 'running' } }));
    setActivityLogs((prev) => ({ ...prev, [jobId]: [] }));
    setSelectedJobId(jobId);
  }, []);

  // Centralized polling: every tick, refresh the status of any job that
  // isn't in a terminal state yet, and derive readable activity-log lines
  // from the delta between the previous and new stats snapshot — this is
  // what makes a 2-second poll interval feel like a live feed instead of
  // a slideshow of static numbers.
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

      setActivityLogs((prev) => {
        const next = { ...prev };
        pending.forEach((job, i) => {
          const prevStats = statusesRef.current[job.id]?.stats;
          const nextStats = results[i].stats;
          if (!nextStats) return;
          const newEntries = computeActivityEntries(prevStats, nextStats);
          if (newEntries.length === 0) return;
          const merged = [...(next[job.id] || []), ...newEntries];
          next[job.id] = merged.slice(-MAX_LOG_ENTRIES);
        });
        return next;
      });
    }, POLL_INTERVAL_MS);

    return () => clearInterval(timer);
  }, [jobs]);

  const selectedJob = selectedJobId ? jobs.find((j) => j.id === selectedJobId) : null;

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
          <JobStatus
            jobId={selectedJobId}
            job={selectedJobId ? statuses[selectedJobId] : null}
            maxPages={selectedJob?.maxPages}
            activity={selectedJobId ? activityLogs[selectedJobId] || [] : []}
          />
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
