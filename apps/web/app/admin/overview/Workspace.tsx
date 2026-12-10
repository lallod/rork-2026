"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Bell, ChevronDown, ChevronsLeft, ChevronsRight, LogOut, Menu, Moon, RefreshCw, Search, Sun, X } from "lucide-react";
import styles from "./Workspace.module.css";

type NavGroup = { title: string; items: { key: string; label: string; icon: ReactNode; badge: string | null }[] };
type Props = {
  children: ReactNode;
  groups: NavGroup[];
  activeSection: string;
  title: string;
  adminName: string;
  role: string;
  search: string;
  searchEnabled: boolean;
  onSearch: (value: string) => void;
  onNavigate: (key: string) => void;
  onRefresh: () => void;
  onSignOut: () => void;
  loading: boolean;
  caseCount: number;
  updatedAt: string | null;
};

export default function Workspace(props: Props) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [closedGroups, setClosedGroups] = useState<Record<string, boolean>>({});
  const [dark, setDark] = useState(false);
  const [now, setNow] = useState<Date | null>(null);
  const navRef = useRef<HTMLElement>(null);
  const menuRef = useRef<HTMLButtonElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try { setDark(localStorage.getItem("kurdlove-overview-appearance") === "dark"); } catch { /* Storage is optional. */ }
    setNow(new Date());
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.adminAppearance = dark ? "dark" : "light";
    return () => { delete document.documentElement.dataset.adminAppearance; };
  }, [dark]);

  useEffect(() => {
    if (!mobileOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    if (contentRef.current) contentRef.current.inert = true;
    const nav = navRef.current;
    nav?.querySelector<HTMLButtonElement>("button")?.focus();
    function handleKey(event: KeyboardEvent) {
      if (event.key === "Escape") setMobileOpen(false);
      if (event.key !== "Tab" || !nav) return;
      const focusable = Array.from(nav.querySelectorAll<HTMLElement>("button:not([disabled]), a[href]"))
        .filter(node => node.getClientRects().length > 0);
      const first = focusable[0];
      const last = focusable.at(-1);
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    }
    const media = window.matchMedia("(min-width: 1100px)");
    const closeOnDesktop = () => { if (media.matches) setMobileOpen(false); };
    media.addEventListener("change", closeOnDesktop);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      if (contentRef.current) contentRef.current.inert = false;
      document.removeEventListener("keydown", handleKey);
      media.removeEventListener("change", closeOnDesktop);
      menuRef.current?.focus();
    };
  }, [mobileOpen]);

  function navigate(key: string) { props.onNavigate(key); setMobileOpen(false); }
  const greeting = !now ? "Welcome back" : now.getHours() < 12 ? "Good morning" : now.getHours() < 18 ? "Good afternoon" : "Good evening";
  const name = props.adminName === "KurdLove Admin" ? "Admin" : props.adminName.split(" ")[0];

  return (
    <main className={styles.shell} data-collapsed={collapsed} data-nav-open={mobileOpen} data-appearance={dark ? "dark" : "light"}>
      <a className={styles.skip} href="#admin-workspace-content">Skip to workspace</a>
      <aside ref={navRef} className={styles.sidebar} aria-label="KurdLove admin navigation" role={mobileOpen ? "dialog" : undefined} aria-modal={mobileOpen || undefined}>
        <div className={styles.brand}>
          <span className={styles.brandMark} aria-hidden="true"><Sun size={19} strokeWidth={2.4} /></span>
          <div className={styles.brandText}><strong>KurdLove</strong><small>Admin command center</small></div>
          <button className={`${styles.iconButton} ${styles.mobileClose}`} onClick={() => setMobileOpen(false)} aria-label="Close admin navigation" title="Close navigation"><X size={20} /></button>
        </div>
        <nav className={styles.navigation} aria-label="Admin sections">
          {props.groups.map(group => (
            <section key={group.title} className={styles.navGroup}>
              <button className={styles.groupLabel} onClick={() => setClosedGroups(current => ({ ...current, [group.title]: !current[group.title] }))} aria-expanded={!closedGroups[group.title]} title={group.title}>
                <span>{group.title}</span><ChevronDown size={13} style={{ transform: closedGroups[group.title] ? "rotate(-90deg)" : undefined }} />
              </button>
              {((collapsed && !mobileOpen) || !closedGroups[group.title]) && group.items.map(item => {
                const displayLabel = item.key === "dashboard" ? "Dashboard" : item.label;
                return (
                  <button key={item.key} className={styles.navItem} onClick={() => navigate(item.key)} aria-current={props.activeSection === item.key ? "page" : undefined} aria-label={displayLabel} title={displayLabel}>
                    <span className={styles.navIcon} aria-hidden="true">{item.icon}</span>
                    <span className={styles.navText}>{displayLabel}</span>
                    {!!item.badge && <span className={styles.badge}>{item.badge}</span>}
                  </button>
                );
              })}
            </section>
          ))}
        </nav>
        <button className={styles.collapse} onClick={() => setCollapsed(value => !value)} aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} title={collapsed ? "Expand sidebar" : "Collapse sidebar"}>
          {collapsed ? <ChevronsRight size={18} /> : <><ChevronsLeft size={18} /><span>Collapse navigation</span></>}
        </button>
      </aside>
      {mobileOpen && <button className={styles.scrim} onClick={() => setMobileOpen(false)} aria-label="Close navigation" tabIndex={-1} />}
      <div className={styles.main} ref={contentRef}>
        <header className={styles.topbar}>
          <div className={styles.heading}>
            <button ref={menuRef} className={`${styles.iconButton} ${styles.mobileMenu}`} onClick={() => setMobileOpen(true)} aria-label="Open admin navigation" title="Open navigation"><Menu size={21} /></button>
            <div><h1>{props.activeSection === "dashboard" ? `${greeting}, ${name}` : props.title}</h1><p>{props.activeSection === "dashboard" ? "Your community, at a glance." : "KurdLove admin workspace"}</p></div>
          </div>
          {props.searchEnabled && <label className={styles.search}><Search size={17} /><span className={styles.srOnly}>Search current admin data</span><input value={props.search} onChange={event => props.onSearch(event.target.value)} placeholder="Search admin data..." /></label>}
          <div className={styles.tools}>
            <button className={styles.iconButton} onClick={props.onRefresh} disabled={props.loading} aria-label="Refresh admin data" title="Refresh data"><RefreshCw size={18} className={props.loading ? styles.refreshing : undefined} /></button>
            <button className={styles.iconButton} onClick={() => navigate("case-center")} aria-label={`${props.caseCount} visible cases. Open Case Center`} title="Open Case Center"><Bell size={18} />{!!props.caseCount && <span className={styles.alertDot}>{Math.min(props.caseCount, 99)}</span>}</button>
            <button className={styles.iconButton} onClick={() => { setDark(!dark); try { localStorage.setItem("kurdlove-overview-appearance", !dark ? "dark" : "light"); } catch { /* Storage is optional. */ } }} aria-label={dark ? "Use light appearance" : "Use dark appearance"} title={dark ? "Use light appearance" : "Use dark appearance"}>{dark ? <Sun size={18} /> : <Moon size={18} />}</button>
            <div className={styles.adminIdentity}><span className={styles.avatar}>{props.adminName.slice(0, 1).toUpperCase()}</span><div><strong>{props.adminName}</strong><small>{props.role.replaceAll("_", " ")}</small></div></div>
            <button className={styles.iconButton} onClick={props.onSignOut} aria-label="Sign out" title="Sign out"><LogOut size={18} /></button>
          </div>
        </header>
        <div className={styles.contextLine}><span>{now?.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" }) ?? "Admin workspace"}</span><span role="status">{props.loading ? "Refreshing data..." : props.updatedAt ? `Updated ${new Date(props.updatedAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}` : "Data not loaded"}<i aria-hidden="true" />Manual refresh</span></div>
        <div id="admin-workspace-content" className={styles.content} tabIndex={-1}>{props.children}</div>
      </div>
    </main>
  );
}
