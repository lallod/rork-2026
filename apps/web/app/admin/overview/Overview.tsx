"use client";

import dynamic from "next/dynamic";
import { useMemo, type ReactNode } from "react";
import { Activity, ArrowRight, ArrowUpRight, BadgeCheck, CheckCircle2, ChevronDown, ChevronRight, CircleAlert, ClipboardList, CreditCard, Flag, Globe2, ScanFace, ShieldAlert, Store, Users, Wallet, Zap } from "lucide-react";
import type { AdminData, AdminSectionKey } from "../page";
import styles from "./Overview.module.css";

const UserWorldMap = dynamic(() => import("./UserWorldMap"), { ssr: false, loading: () => <div className={styles.mapSkeleton} role="status"><Globe2 size={28} /><span>Loading world map...</span></div> });
type Props = {
  data: AdminData; isLoading: boolean; lastRefreshedAt: string | null;
  actionItems: { key: string; title: string; detail: string; meta: string; section: AdminSectionKey }[];
  onSelectSection: (section: AdminSectionKey) => void;
  openUserDetail: (id: string) => void; openPaymentDetail: (id: string) => void;
  children?: ReactNode;
};
const shortDate = (value: string | null) => value && Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : "Date unavailable";
const compact = (value: number) => new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(value);

export default function Overview({ data, isLoading, lastRefreshedAt, actionItems, onSelectSection, openUserDetail, openPaymentDetail, children }: Props) {
  const stats = data.dashboardStats;
  const ready = !!lastRefreshedAt;
  const pending = (label: string) => data.counts.find(item => item.label === label)?.value ?? null;
  const kpis = [
    { label: "Reports", value: pending("Pending reports"), detail: "Pending review", icon: ClipboardList, tone: "purple", section: "reports" as const },
    { label: "Verifications", value: pending("Selfie reviews"), detail: "Awaiting verification", icon: ScanFace, tone: "green", section: "photo-verification" as const },
    { label: "Services", value: ready ? data.serviceProviders.length : null, detail: "Loaded providers", icon: Store, tone: "blue", section: "services" as const },
    { label: "Payments", value: pending("Pending payments"), detail: "Pending transactions", icon: Wallet, tone: "amber", section: "payments" as const },
    { label: "Users", value: data.sectionTotals.users?.total ?? null, detail: "Total profiles", icon: Users, tone: "red", section: "users" as const },
  ];
  const profileTotal = stats.profileStatus.reduce((sum, row) => sum + row.value, 0);
  const colors = ["var(--success)", "var(--info)", "var(--warning)", "var(--danger)", "var(--text-muted)"];
  const growthTotal = stats.userGrowth.reduce((sum, row) => sum + row.value, 0);
  const growthMax = Math.max(1, ...stats.userGrowth.map(row => row.value));
  const growthPoints = stats.userGrowth.map((row, index) => `${12 + index * 296 / Math.max(1, stats.userGrowth.length - 1)},${92 - row.value / growthMax * 70}`).join(" ");
  const serviceCounts = useMemo(() => {
    const counts = new Map<string, number>();
    data.serviceProviders.forEach(item => counts.set(item.category || "Uncategorized", (counts.get(item.category || "Uncategorized") ?? 0) + 1));
    return [...counts].sort((a, b) => b[1] - a[1]).slice(0, 4);
  }, [data.serviceProviders]);
  const attention = [
    { label: "Open reports", value: pending("Pending reports"), section: "reports" as const, icon: Flag, tone: "red" },
    { label: "Photo verification", value: pending("Selfie reviews"), section: "photo-verification" as const, icon: ScanFace, tone: "green" },
    { label: "Service review", value: pending("Service review"), section: "services" as const, icon: Store, tone: "blue" },
    { label: "Payment issues", value: ready ? data.paymentHealth.filter(row => row.severity === "critical" || row.severity === "warning").length : null, section: "payment-health" as const, icon: CircleAlert, tone: "amber" },
  ];

  return <div className={styles.overview} aria-busy={isLoading}>
    {stats.errors.length > 0 && <details className={styles.warning}><summary><CircleAlert size={16} /> {stats.errors.length} data source warning{stats.errors.length > 1 ? "s" : ""}<ChevronDown size={15} /></summary><ul>{stats.errors.map(error => <li key={error}>{error}</li>)}</ul></details>}
    <div className={styles.composition}>
      <div className={styles.primary}>
        <section className={styles.kpis} aria-label="Admin overview metrics">
          {kpis.map(({ icon: Icon, ...item }) => <button key={item.label} className={styles.kpi} data-tone={item.tone} onClick={() => onSelectSection(item.section)}><span className={styles.kpiIcon}><Icon size={22} strokeWidth={1.7} /></span><div><h2>{item.label}</h2><strong>{item.value === null ? "—" : compact(item.value)}</strong><p>{item.value === null && ready ? "Unavailable" : item.detail}</p></div><ArrowUpRight className={styles.kpiArrow} size={15} /></button>)}
        </section>
        <UserWorldMap geography={stats.geography} loading={isLoading} updatedAt={lastRefreshedAt} unavailable={stats.errors.some(error => error.startsWith("user_locations:") || error.startsWith("profiles:"))} />
        <div className={styles.insights}>
          <section className={styles.growth} aria-label="User growth">
            <div className={styles.sectionHead}><div><h2>User growth</h2><p>New profiles / last 8 days</p></div><strong className={styles.insightValue}>{ready ? growthTotal : "—"}</strong></div>
            <svg className={styles.growthChart} viewBox="0 0 320 115" role="img" aria-label={`${growthTotal} profiles created across the loaded eight-day period`}><path d="M12 22H308 M12 57H308 M12 92H308" className={styles.chartGrid} /><polyline points={growthPoints} fill="none" stroke="var(--success)" strokeWidth="2.5" strokeLinejoin="round" />{stats.userGrowth.map((row, index) => <g key={row.label}><circle cx={12 + index * 296 / Math.max(1, stats.userGrowth.length - 1)} cy={92 - row.value / growthMax * 70} r="3" fill="var(--success)"><title>{row.label}: {row.value} users</title></circle></g>)}<text x="12" y="112">{stats.userGrowth[0]?.label}</text><text x="308" y="112" textAnchor="end">{stats.userGrowth.at(-1)?.label}</text></svg>
            <details className={styles.chartData}><summary>Daily counts</summary><div>{stats.userGrowth.map(row => <span key={row.label}>{row.label}<b>{row.value}</b></span>)}</div></details>
          </section>
          <section className={styles.profileStatus}><div className={styles.sectionHead}><div><h2>Profile status</h2><p>Loaded profile distribution</p></div><button className={styles.iconButton} onClick={() => onSelectSection("users")} aria-label="Open users" title="Open users"><ArrowUpRight size={16} /></button></div><div className={styles.statusChart}><svg viewBox="0 0 112 112" role="img" aria-label={`${profileTotal} loaded profiles by status`}><circle cx="56" cy="56" r="44" fill="none" stroke="var(--border)" strokeWidth="12" />{stats.profileStatus.map((row, index) => <circle key={row.label} cx="56" cy="56" r="44" pathLength="100" fill="none" stroke={colors[index % colors.length]} strokeWidth="12" strokeDasharray={`${profileTotal ? row.value / profileTotal * 100 : 0} 100`} strokeDashoffset={-stats.profileStatus.slice(0, index).reduce((sum, item) => sum + item.value, 0) / Math.max(1, profileTotal) * 100} transform="rotate(-90 56 56)" />)}<text x="56" y="55" textAnchor="middle" className={styles.donutNumber}>{ready ? profileTotal : "—"}</text><text x="56" y="71" textAnchor="middle">profiles</text></svg><ul>{stats.profileStatus.length ? stats.profileStatus.map((row, index) => <li key={row.label}><i style={{ background: colors[index % colors.length] }} /><span>{row.label}</span><strong>{row.value}</strong></li>) : <li>No status data</li>}</ul></div></section>
        </div>
        <div className={styles.records}>
          <section><SectionHead title="Latest users" subtitle="Recently registered" onOpen={() => onSelectSection("users")} /><div className={styles.recordList}>{data.users.slice(0, 4).map((user, index) => <button key={user.user_id} onClick={() => openUserDetail(user.user_id)} className={styles.recordRow}><span className={styles.person} data-tone={["purple", "blue", "green", "red"][index]}><Users size={17} /></span><span><strong>{user.display_name || "Unnamed profile"}</strong><small>{shortDate(user.created_at)}{user.is_synthetic_user ? " / AI test" : ""}</small></span><Status value={user.status} /></button>)}{!data.users.length && <Empty icon={<Users size={26} />} title={ready ? "No users in this view" : "Users not loaded"} />}</div></section>
          <section><SectionHead title="Latest transactions" subtitle="Recent payment activity" onOpen={() => onSelectSection("payments")} /><div className={styles.recordList}>{data.payments.slice(0, 4).map(payment => <button className={styles.recordRow} key={payment.id} onClick={() => openPaymentDetail(payment.id)}><span className={styles.person}><CreditCard size={17} /></span><span><strong>{payment.amount_cents !== null && payment.currency ? `${(payment.amount_cents / 100).toFixed(2)} ${payment.currency.toUpperCase()}` : "Amount unavailable"}</strong><small>{payment.purpose || "Payment"} / {shortDate(payment.created_at)}</small></span><Status value={payment.status} /></button>)}{!data.payments.length && <Empty icon={<Wallet size={28} />} title={ready ? "No transactions" : "Payments not loaded"} detail="No payment activity in the loaded records." />}</div></section>
          <section><SectionHead title="Service categories" subtitle="Loaded marketplace providers" onOpen={() => onSelectSection("services")} /><div className={styles.recordList}>{serviceCounts.map(([category, count], index) => <button className={styles.recordRow} key={category} onClick={() => onSelectSection("services")}><span className={styles.person} data-tone={["blue", "amber", "red", "green"][index]}><Store size={17} /></span><span><strong>{category.replaceAll("_", " ")}</strong><small>{count} provider{count === 1 ? "" : "s"}</small></span><ChevronRight size={15} /></button>)}{!serviceCounts.length && <Empty icon={<Store size={26} />} title={ready ? "No services in this view" : "Services not loaded"} />}</div></section>
        </div>
      </div>
      <aside className={styles.rail} aria-label="Operational priorities">
        <section className={styles.darkPanel}><div className={styles.railHeading}><h2>Needs your attention</h2><span>{ready ? data.cases.length : "—"}</span></div>{attention.map(({ icon: Icon, ...item }) => <button key={item.label} className={styles.attentionRow} onClick={() => onSelectSection(item.section)} data-tone={item.tone}><i><Icon size={19} /></i><span><strong>{item.label}</strong><small>{item.value === null ? "Data unavailable" : item.value ? "Requires review" : "Nothing pending"}</small></span><b>{item.value ?? "—"}</b><ChevronRight size={14} /></button>)}<button className={styles.railLink} onClick={() => onSelectSection("case-center")}>All visible cases<ArrowRight size={15} /></button></section>
        <section className={styles.darkPanel}><div className={styles.railHeading}><h2>Quick actions</h2><Zap size={16} /></div><div className={styles.quickActions}>{([{ title: "Case Center", key: "case-center", icon: Zap, tone: "green" }, { title: "Report Queue", key: "reports", icon: ShieldAlert, tone: "red" }, { title: "Verification", key: "photo-verification", icon: ScanFace, tone: "blue" }, { title: "Release Settings", key: "release-settings", icon: BadgeCheck, tone: "amber" }] as const).map(({ icon: Icon, ...action }) => <button key={action.key} onClick={() => onSelectSection(action.key)} data-tone={action.tone}><Icon size={23} strokeWidth={1.6} /><span>{action.title}</span></button>)}</div></section>
        <section className={styles.darkPanel}><div className={styles.railHeading}><h2>System status</h2><Activity size={17} /></div><p className={styles.railCaption}>{data.opsChecks.length ? `${data.opsChecks.filter(check => check.status === "Available").length} of ${data.opsChecks.length} checks available` : "Checks not loaded"}</p><div className={styles.systemChecks}>{data.opsChecks.slice(0, 5).map(check => <button key={check.title} onClick={() => onSelectSection("ops-status")} title={check.detail}>{check.status === "Available" ? <CheckCircle2 size={14} /> : <CircleAlert size={14} />}<span>{check.title}</span><strong data-status={check.status}>{check.status}</strong></button>)}</div><button className={styles.railLink} onClick={() => onSelectSection("ops-status")}>Full system status<ArrowRight size={15} /></button></section>
      </aside>
    </div>
    <section className={styles.activityBand}><div className={styles.railHeading}><h2>Activity timeline</h2><button onClick={() => onSelectSection("audit")}>Audit log<ArrowRight size={14} /></button></div><div className={styles.timeline}>{data.actions.slice(0, 5).map((action, index) => <button key={action.id} onClick={() => onSelectSection("audit")} data-tone={["green", "red", "blue", "amber", "purple"][index]}><span className={styles.timelineIcon}><Activity size={20} /></span><span><strong>{action.action?.replaceAll("_", " ") || "Admin action"}</strong><small>{action.target_type?.replaceAll("_", " ") || "Admin activity"}</small><time>{shortDate(action.created_at)}</time></span></button>)}{!data.actions.length && <p>{ready ? "No audited activity in the loaded records." : "Activity not loaded."}</p>}</div></section>
    <details className={styles.additional}><summary><ClipboardList size={17} /><span>Priority queue</span><b>{actionItems.length}</b><ChevronDown size={17} /></summary><div className={styles.priorityList}>{actionItems.length ? actionItems.map(item => <button key={item.key} onClick={() => onSelectSection(item.section)}><span><strong>{item.title}</strong><small>{item.detail}</small></span><time>{item.meta}</time><ChevronRight size={15} /></button>) : <p>No visible urgent admin work.</p>}</div></details>
    {children && <details className={styles.additional}><summary><Activity size={17} /><span>Readiness & detailed insights</span><ChevronDown size={17} /></summary><div className="admin-theme-clean-light">{children}</div></details>}
  </div>;
}

function SectionHead({ title, subtitle, onOpen }: { title: string; subtitle: string; onOpen: () => void }) {
  return <div className={styles.sectionHead}><div><h2>{title}</h2><p>{subtitle}</p></div><button className={styles.iconButton} onClick={onOpen} aria-label={`View all ${title.toLowerCase()}`} title="View all"><ArrowUpRight size={16} /></button></div>;
}
function Status({ value }: { value: string | null }) { return <span className={styles.status} data-status={value ?? "unknown"}>{value?.replaceAll("_", " ") || "Unknown"}</span>; }
function Empty({ icon, title, detail }: { icon: ReactNode; title: string; detail?: string }) { return <div className={styles.empty}><span>{icon}</span><strong>{title}</strong>{detail && <p>{detail}</p>}</div>; }
