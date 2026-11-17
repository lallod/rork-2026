// Isolated UI-test entry only. Never imported by the application or a public route.
import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import { Activity, Flag, Store, Users } from "lucide-react";
import Workspace from "../apps/web/app/admin/overview/Workspace";
import Overview from "../apps/web/app/admin/overview/Overview";
import type { AdminData } from "../apps/web/app/admin/page";

const now = "2026-08-30T18:00:00.000Z";
const locations = [
  ["Oslo", "Norway"], ["Bergen", "Norway"], ["", "Norway"],
  ["Stockholm", "Sweden"], ["Berlin", "Germany"], ["Erbil", "Iraq"],
  ["London", "United Kingdom"], ["New York City", "United States of America"],
  ["Sulaymaniyah", "Iraq"], ["Duhok", "Iraq"], ["Unknown city", "Germany"], ["", "Unknown country"],
];
const fixture = {
  counts: [{ label: "Pending reports", value: 0 }, { label: "Selfie reviews", value: 0 }, { label: "Service review", value: 0 }, { label: "Pending payments", value: 0 }],
  cases: [], users: locations.map((_, index) => ({ user_id: `ui-fixture-${index}`, display_name: index === 0 ? "UI test with an exceptionally long profile display name" : `UI fixture ${index}`, created_at: now, status: index % 2 ? "active" : "incomplete" })),
  sectionTotals: { users: { total: locations.length } },
  dashboardStats: {
    geography: { rows: locations.map(([city, country]) => ({ city, country, createdAt: now })), sampledProfiles: locations.length, totalProfiles: locations.length, limit: 500 },
    userGrowth: Array.from({ length: 8 }, (_, index) => ({ label: `${index + 23} Aug`, value: index % 3 })),
    profileStatus: [{ label: "active", value: 6 }, { label: "incomplete", value: 6 }], errors: [],
  },
  serviceProviders: [], payments: [], paymentHealth: [], actions: [],
  opsChecks: [{ title: "Admin Supabase session", status: "Available", detail: "UI fixture, no real connection." }, { title: "Storage buckets", status: "Verify", detail: "UI fixture." }],
} as unknown as AdminData;

function Fixture() {
  const [data, setData] = useState(fixture);
  const [search, setSearch] = useState("");
  const [section, setSection] = useState("dashboard");
  const [loading, setLoading] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<string | null>(now);
  (window as any).__updateFixture = () => setData(current => ({ ...current, dashboardStats: { ...current.dashboardStats, geography: { ...current.dashboardStats.geography, rows: [...current.dashboardStats.geography.rows, { city: "Oslo", country: "Norway", createdAt: now }], sampledProfiles: current.dashboardStats.geography.sampledProfiles + 1, totalProfiles: (current.dashboardStats.geography.totalProfiles ?? current.dashboardStats.geography.sampledProfiles) + 1 } } }));
  (window as any).__emptyFixture = () => setData(current => ({ ...current, users: [], dashboardStats: { ...current.dashboardStats, geography: { rows: [], sampledProfiles: 0, totalProfiles: 0, limit: 500 }, profileStatus: [], userGrowth: [] } }));
  (window as any).__errorFixture = () => setData(current => ({ ...current, dashboardStats: { ...current.dashboardStats, errors: ["user_locations: Network unavailable"] } }));
  (window as any).__scenarioFixture = (scenario: string) => {
    setLoading(scenario === "loading");
    setUpdatedAt(scenario === "loading" ? null : now);
    setSection("dashboard");
    if (scenario === "stress") {
      setData({ ...fixture,
        counts: fixture.counts.map(item => ({ ...item, value: 1234567 })),
        sectionTotals: { users: { total: 1234567 } },
        users: fixture.users.map(user => ({ ...user, display_name: "VeryLongProfileNameWithoutSpaces".repeat(4) })),
        payments: [{ id: "ui-payment", amount_cents: 12500, currency: "nok", purpose: "A long payment purpose for responsive rendering", status: "pending", created_at: now }],
        serviceProviders: [{ category: "A very long service category with many words for layout testing" }],
        actions: [{ id: "ui-action", action: "a_very_long_administrator_activity_description", target_type: "profile", created_at: now }],
        dashboardStats: { ...fixture.dashboardStats, geography: { rows: Array.from({ length: 500 }, (_, index) => ({ city: locations[index % locations.length][0], country: locations[index % locations.length][1], createdAt: now })), sampledProfiles: 500, totalProfiles: 1234567, limit: 500 } },
      } as unknown as AdminData);
    } else if (scenario === "loading") {
      setData({ ...fixture, counts: [], users: [], sectionTotals: {}, dashboardStats: { ...fixture.dashboardStats, geography: { rows: [], sampledProfiles: 0, totalProfiles: null, limit: 500 }, userGrowth: [], profileStatus: [] } });
    } else setData(fixture);
  };
  const groups = [
    { title: "Operations", items: [{ key: "dashboard", label: "Dashboard", icon: <Activity />, badge: null }, { key: "case-center", label: "Case Center", icon: <Flag />, badge: "7" }, { key: "release-settings", label: "Release Settings", icon: <Activity />, badge: null }] },
    { title: "People & access", items: [{ key: "users", label: "Users", icon: <Users />, badge: "12" }, { key: "photo-verification", label: "Photo Verification", icon: <Users />, badge: null }] },
    { title: "Content moderation", items: ["reports", "posts", "stories", "events", "questions"].map(key => ({ key, label: key, icon: <Flag />, badge: null })) },
    { title: "Economy & services", items: ["services", "payments", "paid-users", "membership-plans"].map(key => ({ key, label: key, icon: <Store />, badge: null })) },
    { title: "System", items: ["ops-status", "master-data", "push-health", "audit"].map(key => ({ key, label: key, icon: <Activity />, badge: null })) },
  ];
  return <Workspace groups={groups} activeSection={section} title={section} adminName="KurdLove Admin" role="super_admin" search={search} onSearch={setSearch} searchEnabled loading={loading} caseCount={0} updatedAt={updatedAt} onNavigate={setSection} onRefresh={() => (window as any).__updateFixture()} onSignOut={() => { document.body.dataset.signoutTest = "called"; }}><Overview data={data} actionItems={[]} isLoading={loading} lastRefreshedAt={updatedAt} onSelectSection={setSection} openUserDetail={id => { document.body.dataset.openedUser = id; }} openPaymentDetail={id => { document.body.dataset.openedPayment = id; }} /></Workspace>;
}
createRoot(document.getElementById("root")!).render(<Fixture />);
