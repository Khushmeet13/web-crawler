import { useCallback, useEffect, useRef, useState } from "react";
import CrawlForm from "./components/CrawlForm.jsx";
import JobQueue from "./components/JobQueue.jsx";
import JobStatus from "./components/JobStatus.jsx";
import DocumentList from "./components/DocumentList.jsx";
import ActivityFeed from "./components/ActivityFeed.jsx";
import HostRadar from "./components/HostRadar.jsx";
import { getCrawlStatus } from "./api.js";
import { computeActivityEntries } from "./utils/activity.js";

const POLL_INTERVAL_MS = 2000;
const MAX_LOG_ENTRIES = 40;

export default function App() {
  const [jobs, setJobs] = useState([]); // [{ id, seeds, mode, maxPages, dispatchedAt }]
  const [statuses, setStatuses] = useState({}); // id -> { status, stats, error }
  const [activityLogs, setActivityLogs] = useState({}); // id -> [{ id, message, tone, at }]
  const [selectedJobId, setSelectedJobId] = useState(null);
  const [selectedHost, setSelectedHost] = useState(null);
  const [loadedDocuments, setLoadedDocuments] = useState([]);
  const [refreshKey, setRefreshKey] = useState(0);
  const statusesRef = useRef(statuses);
  statusesRef.current = statuses;

  const handleJobStarted = useCallback((jobId, seeds, mode, maxPages) => {
    setJobs((prev) => [
      { id: jobId, seeds, mode, maxPages, dispatchedAt: new Date() },
      ...prev,
    ]);
    setStatuses((prev) => ({ ...prev, [jobId]: { status: "running" } }));
    setActivityLogs((prev) => ({ ...prev, [jobId]: [] }));
    setSelectedJobId(jobId);
    setSelectedHost(null);
  }, []);

  useEffect(() => {
    const timer = setInterval(async () => {
      const pending = jobs.filter((j) => {
        const s = statusesRef.current[j.id]?.status;
        return s === "running" || !s;
      });
      if (pending.length === 0) return;

      const results = await Promise.all(
        pending.map((j) =>
          getCrawlStatus(j.id).catch((err) => ({
            status: "failed",
            error: err.message,
          })),
        ),
      );

      setStatuses((prev) => {
        const next = { ...prev };
        let anyFinished = false;
        pending.forEach((job, i) => {
          next[job.id] = results[i];
          if (results[i].status !== "running") anyFinished = true;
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

  const selectedJob = selectedJobId
    ? jobs.find((j) => j.id === selectedJobId)
    : null;
  const selectedStatus = selectedJobId ? statuses[selectedJobId] : null;
  const anyJobRunning = Object.values(statuses).some(
    (s) => s.status === "running",
  );

  return (
    <div style={styles.page}>
      <header style={styles.header}>
        <div style={styles.brand}>
          <span className="mono" style={styles.brandMark}>
            ▲FRONTIER
          </span>
          <span style={styles.brandTagline}>
            Crawl dispatch &amp; extraction console
          </span>
        </div>
      </header>

      <div className="bento-layout">
        <div className="area-left">
          <CrawlForm onJobStarted={handleJobStarted} />
          <JobQueue
            jobs={jobs}
            statuses={statuses}
            selectedJobId={selectedJobId}
            onSelect={setSelectedJobId}
          />
        </div>

        <div className="area-radar panel" style={styles.radarPanel}>
          <HostRadar
            adaptiveDelays={selectedStatus?.stats?.adaptiveDelays}
            documents={loadedDocuments}
            active={anyJobRunning}
            selectedHost={selectedHost}
            onSelectHost={setSelectedHost}
          />
        </div>

        <div className="area-telemetry">
          <JobStatus
            jobId={selectedJobId}
            job={selectedStatus}
            maxPages={selectedJob?.maxPages}
          />
        </div>

        <div className="area-right panel" style={styles.activityPanel}>
          <ActivityFeed
            entries={selectedJobId ? activityLogs[selectedJobId] || [] : []}
            live={selectedStatus?.status === "running"}
            jobError={
              selectedStatus?.status === "failed" ? selectedStatus.error : null
            }
          />
        </div>

        <div className="area-feed">
          <DocumentList
            refreshKey={refreshKey}
            hostFilter={selectedHost}
            onDocumentsLoaded={setLoadedDocuments}
          />
        </div>
      </div>
    </div>
  );
}

const styles = {
  page: { minHeight: "100%", display: "flex", flexDirection: "column" },
  header: { padding: "20px 32px", borderBottom: "1px solid var(--border)" },
  brand: {
    display: "flex",
    alignItems: "baseline",
    gap: 12,
    maxWidth: 1400,
    margin: "0 auto",
    width: "100%",
  },
  brandMark: {
    fontSize: 16,
    fontWeight: 600,
    letterSpacing: "0.02em",
    color: "var(--accent-green)",
  },
  brandTagline: { fontSize: 13, color: "var(--text-faint)" },
  radarPanel: { padding: 20, display: "flex", justifyContent: "center" },
  activityPanel: { padding: 20 },
};
