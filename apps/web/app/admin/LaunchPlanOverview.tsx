"use client";

import { useMemo, useState } from "react";
import { ChevronDown, Download, History, Search } from "lucide-react";
import snapshot from "./launch-status.generated.json";
import { legacyPlanIds } from "./launchHistory";
import styles from "./LaunchPlanOverview.module.css";

const labels: Record<string, string> = {
  PLANLAGT: "Planned", PAAGAR: "In progress", BLOKKERT: "Blocked",
  DELLEVERT: "Part delivered", VERIFISERT: "Verified", SENERE: "Later",
};

function downloadSnapshot() {
  const url = URL.createObjectURL(new Blob([JSON.stringify(snapshot, null, 2)], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `kurdlove-status-${snapshot.asOf}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function LaunchPlanOverview({ onOpenHistory }: { onOpenHistory: (planId: string) => void }) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const tasks = useMemo(() => snapshot.tasks.filter(task =>
    (filter === "all" || (filter === "open" ? task.status !== "VERIFISERT" : task.status === filter))
    && `${task.id} ${task.title} ${task.remainder} ${task.owner}`.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())
  ), [filter, search]);

  return <section className={styles.root} aria-label="Canonical plan status">
    <header className={styles.header}>
      <div><small>PLAN.md / v{snapshot.version}</small><h2>Plan status</h2></div>
      <button type="button" onClick={downloadSnapshot} title="Download the recorded plan status"><Download size={17} aria-hidden="true" />Export status</button>
    </header>
    <dl className={styles.metadata}>
      <div><dt>Recorded</dt><dd><time dateTime={snapshot.asOf}>{snapshot.asOf}</time></dd></div>
      <div><dt>Environment</dt><dd>{snapshot.environment}</dd></div>
      <div><dt>Candidate</dt><dd>{snapshot.candidate}</dd></div>
      <div><dt>Next task</dt><dd>{snapshot.nextTask}</dd></div>
    </dl>
    <div className={styles.milestones}>
      {snapshot.milestones.map(milestone => <div key={milestone.id} data-current={snapshot.milestone === milestone.id}>
        <span>{milestone.id}</span><strong>{milestone.title}</strong>
        <small>{snapshot.milestone === milestone.id ? (snapshot.milestoneAchieved ? "Recorded as achieved" : "Current milestone · Not achieved") : "Separate acceptance required"}</small>
        <details><summary>Acceptance criteria</summary><p>{milestone.criteria}</p></details>
      </div>)}
    </div>
    <p className={styles.notice}>Recorded plan evidence, not a live system check. Partial delivery is not approval for mobile testing or publication.</p>
    <div className={styles.toolbar}>
      <label className={styles.search}><Search size={17} aria-hidden="true" /><input type="search" value={search} onChange={event => setSearch(event.target.value)} aria-label="Search plan tasks" placeholder="Search ID, task or remaining work" /></label>
      <label>Status<select aria-label="Plan status filter" value={filter} onChange={event => setFilter(event.target.value)}>
        <option value="all">All statuses</option><option value="open">Not verified</option>
        {Object.entries(labels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></label>
      <span role="status">{tasks.length} / {snapshot.tasks.length} tasks</span>
    </div>
    <div className={styles.list}>
      {tasks.map(task => <details className={styles.task} key={task.id} data-plan-id={task.id}>
        <summary><span className={styles.id}>{task.id}</span><strong>{task.title}</strong><span className={styles.badge} data-status={task.status}>{labels[task.status]}</span><ChevronDown size={16} aria-hidden="true" /></summary>
        <div className={styles.body}>
          <div><h3>Remaining work</h3><p>{task.remainder}</p><dl><div><dt>Owner</dt><dd>{task.owner}</dd></div><div><dt>Dependency</dt><dd>{task.dependency}</dd></div></dl><h3>Acceptance criteria</h3><p>{task.criteria}</p></div>
          <div><h3>Recorded evidence</h3>{task.evidence.length ? <ul>{task.evidence.map((item, index) => <li key={`${item.path}-${index}`}><span>{item.label}</span><code>{item.path}</code></li>)}</ul> : <p>{task.evidenceSummary}</p>}
            {Object.values(legacyPlanIds).some(ids => ids.includes(task.id)) ? <button type="button" onClick={() => onOpenHistory(task.id)}><History size={16} aria-hidden="true" />Related saved notes</button> : null}
          </div>
        </div>
      </details>)}
      {!tasks.length ? <p className={styles.notice}>No tasks match these filters.</p> : null}
    </div>
    <footer className={styles.footer}>Source fingerprint: <code>{snapshot.sourceSha256.slice(0, 16)}</code> · Snapshot included in this admin build</footer>
  </section>;
}
