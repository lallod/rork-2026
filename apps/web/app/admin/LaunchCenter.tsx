"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import LaunchPlanOverview from "./LaunchPlanOverview";
import { legacyPlanIds } from "./launchHistory";
import { adminProjectTarget } from "./providerMetadata";
import { Plug } from "lucide-react";
import integrationStyles from "./IntegrationOverview.module.css";

type LaunchOwner = "admin" | "codex" | "shared" | "external";
type LaunchStatus = "todo" | "in_progress" | "blocked" | "done" | "not_applicable";
type LaunchPriority = "critical" | "high" | "medium" | "low";
type LaunchTiming = "now" | "next" | "later";
type AdminControl = "direct" | "guided" | "external";

type LaunchAction = {
  label: string;
  kind: "section" | "route" | "external";
  target: string;
};

type LaunchGuidance = {
  timing: LaunchTiming;
  order: number;
  control: AdminControl;
  why: string;
  doneWhen: string;
  steps: string[];
  actions: LaunchAction[];
};

type LaunchTask = {
  id: string;
  slug: string;
  phase: number;
  title: string;
  description: string;
  next_action: string;
  owner: LaunchOwner;
  priority: LaunchPriority;
  status: LaunchStatus;
  due_date: string | null;
  notes: string;
  evidence: string;
  sort_order: number;
  updated_at: string | null;
};

type LaunchCenterProps = {
  client: SupabaseClient;
  adminUserId: string;
  onNavigate: (section: string) => void;
};

const STORAGE_KEY = "kurdlove-admin-launch-center-v1";

const launchTaskDefinitions: Array<Omit<LaunchTask, "id" | "status" | "due_date" | "notes" | "evidence" | "updated_at">> = [
  { slug: "release-review", phase: 1, sort_order: 10, title: "Review the release workspace", description: "Confirm every pending code, asset, migration, and documentation change belongs in the active KurdLove release.", next_action: "Review the working tree and split the approved work into intentional release commits.", owner: "codex", priority: "critical" },
  { slug: "release-ci", phase: 1, sort_order: 20, title: "Lock the release commit", description: "Run all source, admin, app, browser, and housekeeping gates against one immutable commit.", next_action: "Run the complete release gate after the release commits are ready.", owner: "codex", priority: "critical" },
  { slug: "account-deletion-worker", phase: 2, sort_order: 30, title: "Scheduled account deletion evidence", description: "Worker deployment and negative access checks are recorded. A successful runtime, heartbeat and approved schedule remain separate C05 requirements.", next_action: "Follow C05 and H01/H03 for an explicitly scoped staging run. No automatic schedule is approved by this record.", owner: "shared", priority: "critical" },
  { slug: "account-deletion-proof", phase: 2, sort_order: 40, title: "Verify permanent account deletion", description: "A disposable end-to-end proof confirmed immediate closure, session revocation, queued cleanup, permanent deletion, and operator visibility.", next_action: "Retain the activation evidence and investigate only failed, stale, or legally held requests.", owner: "admin", priority: "critical" },
  { slug: "monitoring-alerts", phase: 2, sort_order: 50, title: "Activate crash monitoring and alerts", description: "Configure managed Sentry values, source maps, privacy-safe events, alert ownership, and escalation rules.", next_action: "Supply the production monitoring project values, then verify one controlled test error.", owner: "shared", priority: "high" },
  { slug: "backup-restore", phase: 2, sort_order: 60, title: "Prove backup and restoration", description: "Document backup ownership and prove that critical database and storage data can be restored.", next_action: "Run a non-production restore drill and record recovery time and evidence.", owner: "codex", priority: "high" },
  { slug: "email-confirmation", phase: 3, sort_order: 70, title: "Verify email confirmation", description: "Confirm a real user receives and opens the registration confirmation link on a physical device.", next_action: "Register a disposable address, open the email on mobile, and record pass or failure.", owner: "admin", priority: "critical" },
  { slug: "password-reset", phase: 3, sort_order: 80, title: "Verify password recovery", description: "Confirm the reset email, deep link, password change, old-password rejection, and new login.", next_action: "Complete the full reset flow on iPhone and Android.", owner: "admin", priority: "critical" },
  { slug: "apple-sign-in", phase: 3, sort_order: 90, title: "Complete Apple sign-in", description: "Configure Apple identity, redirect values, private-email handling, account linking, and physical-device verification.", next_action: "Finish the Apple Developer configuration and test first and returning sign-in.", owner: "external", priority: "critical" },
  { slug: "google-sign-in", phase: 3, sort_order: 100, title: "Complete Google sign-in", description: "Configure the correct iOS, Android, and web clients and verify account linking and returning sign-in.", next_action: "Create the production OAuth clients and run the physical-device sign-in matrix.", owner: "external", priority: "high" },
  { slug: "admin-mfa-matrix", phase: 3, sort_order: 110, title: "Verify admin roles and MFA", description: "Prove ordinary admin, super-admin, inactive admin, deleted account, missing MFA, and expired-session boundaries.", next_action: "Run the automated role matrix and retain audit-log evidence.", owner: "codex", priority: "critical" },
  { slug: "payment-provider", phase: 4, sort_order: 120, title: "Configure store products and RevenueCat", description: "The payment scope remains an owner decision under B01/H07. Provider configuration alone does not prove purchase or entitlement behavior.", next_action: "Resolve H07 before payment implementation or activation; no automatic deferral to a later release.", owner: "external", priority: "medium" },
  { slug: "payment-sandbox", phase: 4, sort_order: 130, title: "Pass the payment sandbox matrix", description: "Verify purchase, restore, renewal, cancellation, refund, receipts, webhook idempotency, and entitlement removal before enabling payment UI.", next_action: "After the H07 decision, prove the selected sandbox lifecycle on both stores without real charges.", owner: "shared", priority: "medium" },
  { slug: "push-credentials", phase: 5, sort_order: 140, title: "Configure APNs and FCM", description: "Configure native push credentials and ensure provider secrets remain server-side after the core release candidate is stable.", next_action: "Keep outbound push disabled until Apple and Google credentials are available.", owner: "external", priority: "medium" },
  { slug: "push-device-matrix", phase: 5, sort_order: 150, title: "Pass native push delivery", description: "Receive, open, and route notifications on iPhone and Android in foreground, background, and closed states.", next_action: "Register real devices and complete all delivery states before enabling outbound push.", owner: "admin", priority: "medium" },
  { slug: "beta-onboarding", phase: 6, sort_order: 160, title: "Complete ten real beta profiles", description: "All ten invited testers must complete onboarding, consent, profile fields, and their own approved photos.", next_action: "Guide the ten testers through onboarding and approve valid photos in admin.", owner: "admin", priority: "critical" },
  { slug: "beta-activity", phase: 6, sort_order: 170, title: "Complete the real beta activity round", description: "Run genuine dating, match, chat, community, Q&A, event, service, notification, safety, and moderation scenarios.", next_action: "Assign each tester a scenario and clear every genuine-data requirement.", owner: "admin", priority: "critical" },
  { slug: "launch-data-report", phase: 6, sort_order: 180, title: "Clear the launch-data gate", description: "The launch report must pass without synthetic public activity or disposable lifecycle rows.", next_action: "Re-run the launch-data report after each beta session until every requirement passes.", owner: "codex", priority: "critical" },
  { slug: "device-regression", phase: 7, sort_order: 190, title: "Complete physical-device regression", description: "Test permissions, deep links, cold start, resume, offline use, poor network, interrupted uploads, and representative screen sizes.", next_action: "Run the signed build matrix on small and large iPhone and Android devices.", owner: "shared", priority: "critical" },
  { slug: "accessibility-localization", phase: 7, sort_order: 200, title: "Verify languages and accessibility", description: "Verify the English and Kurdish Sorani interfaces, including human translation review, screen readers, dynamic text, contrast, focus, keyboards, and responsive text.", next_action: "Test English LTR and Sorani RTL on signed devices, review every user-facing surface, and attach evidence for both languages.", owner: "shared", priority: "critical" },
  { slug: "public-urls-legal", phase: 8, sort_order: 210, title: "Publish legal and support URLs", description: "The five public routes are built and release-checked. Finalize operator identity, country, support email, and the permanent HTTPS origin before store submission.", next_action: "Open /legal, confirm the operator details, set the four public environment values, deploy, and record the five final URLs.", owner: "admin", priority: "critical" },
  { slug: "store-business", phase: 8, sort_order: 220, title: "Complete store business setup", description: "Finish Apple and Google identity, agreements, tax, banking, age rating, privacy declarations, and reviewer access.", next_action: "Complete every outstanding App Store Connect and Play Console agreement.", owner: "admin", priority: "critical" },
  { slug: "store-listing", phase: 8, sort_order: 230, title: "Prepare store listings", description: "Create final screenshots, descriptions, keywords, categories, review notes, contact details, and test credentials.", next_action: "Capture final signed-build screenshots and complete both store listings.", owner: "shared", priority: "high" },
  { slug: "internal-distribution", phase: 9, sort_order: 240, title: "Pass TestFlight and Play Internal Testing", description: "Distribute the immutable candidates, collect tester results, fix blockers, and approve the final release decision.", next_action: "Upload signed candidates and complete both internal testing rounds before public review.", owner: "shared", priority: "critical" },
  { slug: "public-signup-cutover", phase: 6, sort_order: 155, title: "Verify public test registration", description: "Public registration is approved for the final real-user beta. Invitation codes are disabled while age, legal consent, email confirmation and abuse controls remain required.", next_action: "Register real testers through the public link, monitor email delivery and rate limits, and record registration, confirmation, recovery and deletion evidence.", owner: "shared", priority: "critical" },
];

const launchGuidance: Record<string, LaunchGuidance> = {
  "release-review": {
    timing: "now", order: 90, control: "guided",
    why: "A clean release branch prevents unrelated experiments and generated files from entering the store candidate.",
    doneWhen: "The working tree is intentional, generated build folders are excluded, and every release change is committed.",
    steps: ["Review the current Git status.", "Separate or remove unrelated generated output.", "Record the approved commit in Evidence."],
    actions: [{ label: "Open Release Settings", kind: "section", target: "release-settings" }],
  },
  "release-ci": {
    timing: "next", order: 90, control: "guided",
    why: "The final automated gate must run against the same immutable commit that is sent to both stores.",
    doneWhen: "The complete release gate passes and the commit SHA is attached.",
    steps: ["Freeze the candidate commit.", "Run the full release gate.", "Attach the result and commit SHA."],
    actions: [{ label: "Open Release Settings", kind: "section", target: "release-settings" }],
  },
  "account-deletion-worker": {
    timing: "now", order: 50, control: "guided",
    why: "Deployed worker code does not prove successful scheduled execution.",
    doneWhen: "The worker is deployed, scheduled, secret-protected, monitored, and reports a healthy heartbeat.",
    steps: ["Read the current C05 evidence and Ops Status.", "Agree the exact staging runtime and schedule scope under H01/H03.", "Record actual successful execution and heartbeat; do not infer them from deployment."],
    actions: [{ label: "Open Ops Status", kind: "section", target: "ops-status" }, { label: "Open Supabase", kind: "external", target: adminProjectTarget(process.env.NEXT_PUBLIC_SUPABASE_URL).portal }],
  },
  "account-deletion-proof": {
    timing: "now", order: 60, control: "direct",
    why: "A user-facing button is not enough; one real disposable account must prove closure and permanent cleanup.",
    doneWhen: "Immediate hiding, session revocation, queued cleanup and final deletion are recorded for one disposable account.",
    steps: ["Create a disposable adult test account.", "Delete it from the signed app.", "Verify closure and final cleanup in Ops Status, then attach evidence."],
    actions: [{ label: "Open Ops Status", kind: "section", target: "ops-status" }, { label: "Open Audit Log", kind: "section", target: "audit" }],
  },
  "monitoring-alerts": {
    timing: "next", order: 70, control: "guided",
    why: "Public beta needs privacy-safe crash visibility and a named person who receives alerts.",
    doneWhen: "A controlled release error is symbolicated, delivered to the responsible operator, and closed.",
    steps: ["Create the production monitoring project and retention rules.", "Add managed DSN/source-map values without exposing secrets.", "Trigger and close one controlled incident."],
    actions: [{ label: "Open Ops Status", kind: "section", target: "ops-status" }],
  },
  "backup-restore": {
    timing: "next", order: 80, control: "guided",
    why: "A backup is useful only when restoration ownership, timing and data consistency are proven.",
    doneWhen: "A non-production restore drill has an owner, recovery time and consistency result.",
    steps: ["Choose a safe restore target.", "Restore critical database and storage state.", "Record recovery time, checks and cleanup."],
    actions: [{ label: "Open Ops Status", kind: "section", target: "ops-status" }],
  },
  "email-confirmation": {
    timing: "now", order: 20, control: "direct",
    why: "New members cannot launch reliably until real confirmation email and mobile deep links work.",
    doneWhen: "A new address receives confirmation and opens the signed app on both platforms.",
    steps: ["Register a new disposable address on iPhone.", "Open the confirmation email and finish onboarding.", "Repeat on Android and attach both results."],
    actions: [{ label: "Open Users", kind: "section", target: "users" }],
  },
  "password-reset": {
    timing: "now", order: 30, control: "direct",
    why: "Password recovery is a day-one support and account-access requirement.",
    doneWhen: "Reset email, deep link, new password, old-password rejection and new login pass on iPhone and Android.",
    steps: ["Request reset from a real account.", "Open the link on each platform and change the password.", "Verify old-password rejection and attach the result."],
    actions: [{ label: "Open Users", kind: "section", target: "users" }],
  },
  "apple-sign-in": {
    timing: "later", order: 20, control: "external",
    why: "Apple sign-in needs developer credentials and physical-device proof; email-only v1 can proceed if the unfinished option stays hidden.",
    doneWhen: "Either native Apple sign-in passes first/returning/linking tests, or the option is explicitly excluded from v1.",
    steps: ["Decide whether Apple sign-in belongs in v1.", "If included, configure identifiers, keys and private relay email.", "Test first sign-in, return and account linking on iPhone."],
    actions: [{ label: "Open Apple Developer", kind: "external", target: "https://developer.apple.com/account" }],
  },
  "google-sign-in": {
    timing: "later", order: 30, control: "external",
    why: "Google OAuth is valuable after email access is stable, but incomplete clients should not block the first release.",
    doneWhen: "Either all production OAuth clients pass device/linking tests, or Google sign-in is excluded from v1.",
    steps: ["Decide whether Google sign-in belongs in v1.", "Create production clients for each platform.", "Test first sign-in, return and account linking."],
    actions: [{ label: "Open Google Cloud", kind: "external", target: "https://console.cloud.google.com/apis/credentials" }],
  },
  "admin-mfa-matrix": {
    timing: "next", order: 60, control: "guided",
    why: "The production admin contains sensitive member and moderation data and should require a proven second factor.",
    doneWhen: "Role boundaries and MFA enrollment, recovery, expiry and enforcement pass with audit evidence.",
    steps: ["Enroll a real admin factor.", "Run ordinary/super/inactive/expired role scenarios.", "Enable enforcement only after recovery is proven."],
    actions: [{ label: "Open Audit Log", kind: "section", target: "audit" }, { label: "Open Ops Status", kind: "section", target: "ops-status" }],
  },
  "payment-provider": {
    timing: "later", order: 50, control: "external",
    why: "The owner must resolve the B01/H07 payment scope; disabling payments is not a completed purchase flow.",
    doneWhen: "Products, entitlements, keys, webhook security and receipt ownership are configured for a paid release.",
    steps: ["Resolve the H07 scope, provider and entitlement decision.", "Define the approved sandbox products and commercial rules.", "Configure credentials only in the appropriate managed stores."],
    actions: [{ label: "Open Payment Health", kind: "section", target: "payment-health" }],
  },
  "payment-sandbox": {
    timing: "later", order: 60, control: "guided",
    why: "Purchases must never be enabled from configuration alone without full lifecycle proof.",
    doneWhen: "Purchase, restore, renewal, cancellation, refund and entitlement removal pass on both stores.",
    steps: ["Create sandbox products and testers.", "Run every lifecycle on iPhone and Android.", "Reconcile store receipts, webhook events and admin state."],
    actions: [{ label: "Open Payments", kind: "section", target: "payments" }, { label: "Open Payment Health", kind: "section", target: "payment-health" }],
  },
  "push-credentials": {
    timing: "later", order: 70, control: "external",
    why: "The app can beta-test without outbound push; provider credentials should be added only when device testing is ready.",
    doneWhen: "APNs and FCM credentials are managed server-side and accepted by signed builds.",
    steps: ["Keep outbound delivery disabled.", "Create APNs and FCM credentials.", "Add credentials through managed build/provider consoles."],
    actions: [{ label: "Open Push Health", kind: "section", target: "push-health" }],
  },
  "push-device-matrix": {
    timing: "later", order: 80, control: "direct",
    why: "Push is complete only when delivery and routing work in every app state on real devices.",
    doneWhen: "Foreground, background and terminated delivery/open routing pass on iPhone and Android.",
    steps: ["Register one real device per platform.", "Send each supported notification type in all app states.", "Verify receipts, routing and invalid-token cleanup."],
    actions: [{ label: "Open Push Health", kind: "section", target: "push-health" }],
  },
  "beta-onboarding": {
    timing: "next", order: 10, control: "direct",
    why: "Real beta members reveal onboarding, content and device problems that synthetic or disposable accounts cannot prove.",
    doneWhen: "Ten consenting adults have completed onboarding with approved, rights-cleared photos on their own devices.",
    steps: ["Confirm consent and device assignment for each tester.", "Track onboarding and profile completeness.", "Approve valid photos and record failed steps."],
    actions: [{ label: "Open Real Tester Round", kind: "section", target: "beta-invites" }, { label: "Open Photo Review", kind: "section", target: "photo-verification" }],
  },
  "beta-activity": {
    timing: "next", order: 20, control: "direct",
    why: "Dating, messaging and community integrity need genuine multi-user activity before public launch.",
    doneWhen: "Assigned testers complete dating, chat, community, event, service, notification and safety scenarios with recorded outcomes.",
    steps: ["Assign one primary scenario to every tester.", "Run paired match/chat and community interactions.", "Moderate reports/content and attach the completed round."],
    actions: [{ label: "Open Real Tester Round", kind: "section", target: "beta-invites" }, { label: "Open Case Center", kind: "section", target: "case-center" }],
  },
  "launch-data-report": {
    timing: "next", order: 30, control: "guided",
    why: "The launch dataset must prove genuine usable activity without synthetic public content.",
    doneWhen: "Every genuine-data requirement passes and no temporary lifecycle rows are counted.",
    steps: ["Run the launch-data report after each beta round.", "Open the admin section for each missing category.", "Attach the final passing report."],
    actions: [{ label: "Open Action Center", kind: "section", target: "dashboard" }],
  },
  "device-regression": {
    timing: "now", order: 80, control: "guided",
    why: "Browser success cannot prove native permissions, deep links, keyboards, safe areas, resume or weak-network behavior.",
    doneWhen: "The signed build matrix passes on small/large iPhone and Android devices with no release blocker.",
    steps: ["Install immutable signed candidates.", "Test permissions, deep links, cold/resume/offline and interrupted media.", "Record device, OS, build and result for every run."],
    actions: [{ label: "Open Expo Builds", kind: "external", target: "https://expo.dev/accounts/lallo/projects/kurdlove/builds" }],
  },
  "accessibility-localization": {
    timing: "now", order: 10, control: "guided",
    why: "English and Kurdish Sorani are supported by the active interface. Catalog coverage alone cannot establish translation quality or correct RTL behavior on devices.",
    doneWhen: "English LTR and Sorani RTL pass human language review and signed-device accessibility checks, with evidence attached for each language.",
    steps: ["Run the translation catalog checks and review Sorani with a fluent speaker.", "Test guest and member routes, categories, choices, errors, dates and numbers in both languages.", "Verify language switching, RTL layout, mixed-direction text, screen readers, large text, keyboards, focus and overflow on signed devices."],
    actions: [{ label: "Open Release Settings", kind: "section", target: "release-settings" }],
  },
  "public-urls-legal": {
    timing: "now", order: 1, control: "direct",
    why: "Permanent privacy, terms, guidelines, support and deletion URLs are required before either store submission.",
    doneWhen: "Final operator identity, country, support mailbox and HTTPS origin are public and verified while signed out.",
    steps: ["Choose the legal operator name, country and monitored mailbox.", "Configure and deploy the permanent public origin.", "Open all five routes signed out and attach their URLs."],
    actions: [{ label: "Open Release Settings", kind: "section", target: "release-settings" }, { label: "Open public legal hub", kind: "route", target: "/legal" }],
  },
  "store-business": {
    timing: "next", order: 40, control: "direct",
    why: "Store identity, agreements and compliance forms can delay release even when the binary works.",
    doneWhen: "Both consoles show complete identity, agreements, audience, privacy, app access and required business fields.",
    steps: ["Complete Apple developer/business agreements.", "Complete Google developer identity and app-content forms.", "Create permanent main and deletion reviewer accounts."],
    actions: [{ label: "Open App Store Connect", kind: "external", target: "https://appstoreconnect.apple.com" }, { label: "Open Play Console", kind: "external", target: "https://play.google.com/console" }],
  },
  "store-listing": {
    timing: "next", order: 50, control: "direct",
    why: "The prepared store package still needs final URLs, signed-build screenshots and console entry.",
    doneWhen: "Both listings match the submitted binary and contain final screenshots, URLs, privacy answers and reviewer notes.",
    steps: ["Capture eight rights-cleared scenes from signed builds.", "Enter the checked en-US metadata and privacy answers.", "Re-read every claim against the final binary."],
    actions: [{ label: "Open App Store Connect", kind: "external", target: "https://appstoreconnect.apple.com" }, { label: "Open Play Console", kind: "external", target: "https://play.google.com/console" }],
  },
  "internal-distribution": {
    timing: "now", order: 70, control: "guided",
    why: "The next meaningful proof is an installable iPhone/TestFlight build and Play internal candidate, not another browser-only test.",
    doneWhen: "Immutable iOS and Android candidates are installed by testers and both internal rounds have no unresolved blocker.",
    steps: ["Connect Apple signing and produce a real iPhone/TestFlight build.", "Upload the existing/new AAB to Play internal testing.", "Collect install, startup and core-flow results."],
    actions: [{ label: "Open Expo Builds", kind: "external", target: "https://expo.dev/accounts/lallo/projects/kurdlove/builds" }, { label: "Open Play Console", kind: "external", target: "https://play.google.com/console" }],
  },
  "public-signup-cutover": {
    timing: "now", order: 15, control: "guided",
    why: "Public registration is approved for the final real-user test and must stay protected by confirmation, consent and abuse controls.",
    doneWhen: "Public signup is intentionally approved, invite enforcement is removed, both native candidates are rebuilt, and registration, confirmation, recovery, rate-limit, CAPTCHA and consent tests pass again.",
    steps: ["Keep the invite-only Auth hook disabled and the public-signup approval enabled.", "Verify email confirmation, password recovery, rate limits, consent and account deletion.", "Rebuild iOS and Android and repeat the complete authentication and abuse matrix before rollout."],
    actions: [{ label: "Open Release Settings", kind: "section", target: "release-settings" }, { label: "Open Expo Builds", kind: "external", target: "https://expo.dev/accounts/lallo/projects/kurdlove/builds" }],
  },
};

function createDefaultTasks(): LaunchTask[] {
  return launchTaskDefinitions.map((task, index) => ({
    ...task,
    id: `local-${index + 1}`,
    status: "todo",
    due_date: null,
    notes: "",
    evidence: "",
    updated_at: null,
  }));
}

function mergeTaskProgress(savedTasks: unknown[]) {
  const progress = new Map(savedTasks.flatMap((task) => {
    if (!task || typeof task !== "object" || !("slug" in task) || typeof task.slug !== "string") return [];
    return [[task.slug, task as Partial<LaunchTask>] as const];
  }));
  return createDefaultTasks().map((task) => {
    const saved = progress.get(task.slug);
    if (!saved) return task;
    return {
      ...task,
      id: typeof saved.id === "string" && saved.id ? saved.id : task.id,
      status: ["todo", "in_progress", "blocked", "done", "not_applicable"].includes(saved.status ?? "") ? saved.status! : task.status,
      due_date: typeof saved.due_date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(saved.due_date) ? saved.due_date : null,
      notes: typeof saved.notes === "string" ? saved.notes : "",
      evidence: typeof saved.evidence === "string" ? saved.evidence : "",
      updated_at: typeof saved.updated_at === "string" && Number.isFinite(Date.parse(saved.updated_at)) ? saved.updated_at : null,
    };
  });
}

function readLocalTasks() {
  if (typeof window === "undefined") return createDefaultTasks();
  try {
    const stored = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || "[]") as LaunchTask[];
    if (!Array.isArray(stored) || !stored.length) return createDefaultTasks();
    return mergeTaskProgress(stored);
  } catch {
    return createDefaultTasks();
  }
}

function persistLocalTasks(tasks: LaunchTask[]) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks));
}

function formatUpdatedAt(value: string | null) {
  if (!value || !Number.isFinite(Date.parse(value))) return "Not updated yet";
  return new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

const ownerLabels: Record<LaunchOwner, string> = {
  admin: "Admin",
  codex: "Codex",
  shared: "Admin + Codex",
  external: "Apple / Google / provider",
};

const statusLabels: Record<LaunchStatus, string> = {
  todo: "Not started",
  in_progress: "In progress",
  blocked: "Blocked",
  done: "Done",
  not_applicable: "Not applicable",
};

const timingLabels: Record<LaunchTiming, string> = {
  now: "Do now",
  next: "Do next",
  later: "Later",
};

const controlLabels: Record<AdminControl, string> = {
  direct: "Admin can complete",
  guided: "Admin + Codex",
  external: "Provider required",
};

export default function LaunchCenter({ client, adminUserId, onNavigate }: LaunchCenterProps) {
  const [tasks, setTasks] = useState<LaunchTask[]>(createDefaultTasks);
  const tasksRef = useRef(tasks);
  const pendingTaskUpdates = useRef(new Map<string, Promise<void>>());
  const [drafts, setDrafts] = useState<Record<string, Partial<Pick<LaunchTask, "notes" | "evidence">>>>({});
  const commitTasks = useCallback((update: LaunchTask[] | ((current: LaunchTask[]) => LaunchTask[])) => {
    tasksRef.current = typeof update === "function" ? update(tasksRef.current) : update;
    setTasks(tasksRef.current);
  }, []);
  const [ownerFilter, setOwnerFilter] = useState<"all" | LaunchOwner>("all");
  const [statusFilter, setStatusFilter] = useState<"open" | "all" | LaunchStatus>("open");
  const [timingFilter, setTimingFilter] = useState<"all" | LaunchTiming>("now");
  const [syncMode, setSyncMode] = useState<"loading" | "supabase" | "local">("loading");
  const [message, setMessage] = useState<string | null>(null);
  const [busyTaskIds, setBusyTaskIds] = useState<Set<string>>(() => new Set());
  const historyRef = useRef<HTMLDetailsElement>(null);
  const [historyPlanId, setHistoryPlanId] = useState<string | null>(null);

  function openHistory(planId: string) {
    setHistoryPlanId(planId);
    setOwnerFilter("all"); setStatusFilter("all"); setTimingFilter("all");
    if (historyRef.current) {
      historyRef.current.open = true;
      historyRef.current.scrollIntoView({ block: "start" });
      historyRef.current.querySelector("summary")?.focus();
    }
  }

  useEffect(() => {
    let cancelled = false;
    async function load() {
      const { data, error } = await client
        .from("admin_launch_tasks")
        .select("id,slug,phase,title,description,next_action,owner,priority,status,due_date,notes,evidence,sort_order,updated_at")
        .order("phase")
        .order("sort_order");

      if (cancelled) return;
      if (!error && data?.length) {
        commitTasks(mergeTaskProgress(data));
        setSyncMode("supabase");
        return;
      }

      commitTasks(readLocalTasks());
      setSyncMode("local");
      setMessage("Progress is saved on this device until the launch-task migration is available in Supabase.");
    }
    void load().catch(() => {
      if (cancelled) return;
      commitTasks(readLocalTasks());
      setSyncMode("local");
      setMessage("Launch tasks could not be loaded from Supabase. Local progress is available on this device.");
    });
    return () => { cancelled = true; };
  }, [client, commitTasks]);

  const summary = useMemo(() => {
    const relevant = tasks.filter((task) => task.status !== "not_applicable");
    const done = relevant.filter((task) => task.status === "done").length;
    return {
      done,
      total: relevant.length,
      blocked: relevant.filter((task) => task.status === "blocked").length,
      inProgress: relevant.filter((task) => task.status === "in_progress").length,
      adminDriven: relevant.filter((task) => task.status !== "done" && launchGuidance[task.slug]?.control !== "external").length,
      external: relevant.filter((task) => task.status !== "done" && launchGuidance[task.slug]?.control === "external").length,
      percent: relevant.length ? Math.round((done / relevant.length) * 100) : 0,
    };
  }, [tasks]);

  const filteredTasks = useMemo(() => tasks.filter((task) => {
    const ownerMatches = ownerFilter === "all" || task.owner === ownerFilter;
    const timingMatches = timingFilter === "all" || launchGuidance[task.slug]?.timing === timingFilter;
    const statusMatches = statusFilter === "all"
      || (statusFilter === "open" && !["done", "not_applicable"].includes(task.status))
      || task.status === statusFilter;
    return ownerMatches && timingMatches && statusMatches && (!historyPlanId || legacyPlanIds[task.slug]?.includes(historyPlanId));
  }).sort((a, b) => {
    const timing = { now: 0, next: 1, later: 2 };
    const aGuide = launchGuidance[a.slug];
    const bGuide = launchGuidance[b.slug];
    return timing[aGuide.timing] - timing[bGuide.timing] || aGuide.order - bGuide.order;
  }), [ownerFilter, statusFilter, tasks, timingFilter, historyPlanId]);

  async function updateTask(task: LaunchTask, patch: Partial<Pick<LaunchTask, "status" | "due_date" | "notes" | "evidence">>) {
    if (syncMode === "loading") return;
    const submitted = { ...patch };
    setBusyTaskIds((current) => new Set(current).add(task.id));
    const operation = (pendingTaskUpdates.current.get(task.slug) ?? Promise.resolve()).then(async () => {
      const previous = tasksRef.current.find((item) => item.slug === task.slug);
      if (!previous) return;
      const optimistic = { ...previous, ...submitted, updated_at: new Date().toISOString() };
      if (optimistic.status === "done" && !optimistic.evidence.trim()) {
        setMessage("Add a result, screenshot, build, ticket, or URL in Evidence before marking this task done.");
        return;
      }
      if (optimistic.status === "not_applicable" && !optimistic.notes.trim()) {
        setMessage("Add the decision and reason in Admin notes before marking this task not applicable.");
        return;
      }
      commitTasks((current) => current.map((item) => item.slug === task.slug ? optimistic : item));
      setMessage(null);
      try {
        if (syncMode === "local" || previous.id.startsWith("local-")) {
          persistLocalTasks(tasksRef.current);
          setMessage("Saved on this device.");
        } else {
          const { data, error } = await client
            .from("admin_launch_tasks")
            .update({ ...submitted, updated_by: adminUserId })
            .eq("id", previous.id)
            .select("id,slug,phase,title,description,next_action,owner,priority,status,due_date,notes,evidence,sort_order,updated_at")
            .single();
          if (error || !data) throw error ?? new Error("The launch task could not be saved.");
          commitTasks((current) => current.map((item) => item.slug === task.slug
            ? { ...item, ...submitted, updated_at: data.updated_at ?? optimistic.updated_at }
            : item));
          setMessage("Launch progress saved to Supabase.");
        }
        setDrafts((current) => {
          const draft = { ...current[task.slug] };
          for (const field of ["notes", "evidence"] as const) {
            if (submitted[field] !== undefined && draft[field] === submitted[field]) delete draft[field];
          }
          return { ...current, [task.slug]: draft };
        });
      } catch (error) {
        commitTasks((current) => current.map((item) => item.slug === task.slug ? previous : item));
        setMessage(error instanceof Error ? error.message : "The launch task could not be saved.");
      }
    });
    const completion = operation.then(() => {}, () => {});
    pendingTaskUpdates.current.set(task.slug, completion);
    await completion;
    if (pendingTaskUpdates.current.get(task.slug) === completion) {
      pendingTaskUpdates.current.delete(task.slug);
      setBusyTaskIds((current) => {
        const next = new Set(current);
        next.delete(task.id);
        return next;
      });
    }
  }

  function runAction(action: LaunchAction) {
    if (action.kind === "section") onNavigate(action.target);
  }

  function exportPlan() {
    const lines = [
      "# KurdLove historical admin records",
      "",
      "Historical notes and workflow status only. PLAN.md remains authoritative; these records do not approve launch.",
      "",
      ...tasks.map((task) => [
        `## ${task.phase}. ${task.title}`,
        `- Timing: ${timingLabels[launchGuidance[task.slug].timing]}`,
        `- Status: ${statusLabels[task.status]}`,
        `- Owner: ${ownerLabels[task.owner]}`,
        `- Admin control: ${controlLabels[launchGuidance[task.slug].control]}`,
        `- Priority: ${task.priority}`,
        `- Why: ${launchGuidance[task.slug].why}`,
        `- Next action: ${task.next_action}`,
        `- Steps: ${launchGuidance[task.slug].steps.join(" | ")}`,
        `- Done when: ${launchGuidance[task.slug].doneWhen}`,
        task.due_date ? `- Due: ${task.due_date}` : "- Due: Not set",
        task.notes ? `- Notes: ${task.notes}` : "",
        task.evidence ? `- Evidence: ${task.evidence}` : "",
        "",
      ].filter(Boolean).join("\n")),
    ];
    const url = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/markdown" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `kurdlove-admin-history-${new Date().toISOString().slice(0, 10)}.md`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <section className="admin-launch-center">
      <LaunchPlanOverview onOpenHistory={openHistory} />
      <button type="button" className={integrationStyles.action} onClick={() => onNavigate("release-settings")}><Plug size={16} aria-hidden="true" />Open integration setup</button>
      <details ref={historyRef} className="admin-launch-history">
        <summary>Saved admin history and notes</summary>
        <p>Previous records are retained with their original storage IDs. Their workflow status does not change the plan status above. Do not enter secrets or private user data.</p>
        <div className="admin-launch-section-head">
          <strong>{historyPlanId ? `Related to ${historyPlanId}` : "Historical records"}</strong>
          <button type="button" onClick={() => { setHistoryPlanId(null); setStatusFilter("all"); setOwnerFilter("all"); setTimingFilter("all"); }}>Show all saved records</button>
          <button type="button" onClick={exportPlan}>Export saved history</button>
        </div>
      <div className="admin-launch-sync-line">
        <span className={`sync-${syncMode}`}>{syncMode === "supabase" ? "Historical records synced to Supabase" : syncMode === "local" ? "Historical records stored on this device" : "Loading historical records"}</span>
        <small>{summary.inProgress} historical records in progress</small>
      </div>

      <div className="admin-launch-toolbar">
        <div className="admin-launch-filter-stack">
          <div className="admin-launch-timing-filter" aria-label="Launch timing filter">
            {(["now", "next", "later", "all"] as const).map((timing) => (
              <button key={timing} type="button" className={timingFilter === timing ? "active" : ""} onClick={() => setTimingFilter(timing)}>
                {timing === "all" ? "All timing" : timingLabels[timing]}
              </button>
            ))}
          </div>
          <div className="admin-launch-owner-filter" aria-label="Launch task owner filter">
            {(["all", "admin", "codex", "shared", "external"] as const).map((owner) => (
              <button key={owner} type="button" className={ownerFilter === owner ? "active" : ""} onClick={() => setOwnerFilter(owner)}>
                {owner === "all" ? "Everyone" : ownerLabels[owner]}
              </button>
            ))}
          </div>
        </div>
        <label className="admin-launch-status-filter">
          <span>Status</span>
          <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as typeof statusFilter)} aria-label="Launch task status filter">
            <option value="open">Open tasks</option>
            <option value="all">All tasks</option>
            <option value="todo">Not started</option>
            <option value="in_progress">In progress</option>
            <option value="blocked">Blocked</option>
            <option value="done">Done</option>
          </select>
        </label>
      </div>

      {message ? <p className="admin-launch-message" role="status">{message}</p> : null}

      <div className="admin-launch-task-list">
        {filteredTasks.map((task) => {
          const guide = launchGuidance[task.slug];
          return (
          <article className={`admin-launch-task status-${task.status} timing-${guide.timing}`} key={task.slug}>
            <div className="admin-launch-task-main">
              <div className="admin-launch-task-badges">
                <span className={`admin-launch-priority priority-${task.priority}`}>{task.priority}</span>
                <span className={`admin-launch-control control-${guide.control}`}>{controlLabels[guide.control]}</span>
              </div>
              <div>
                <small>{timingLabels[guide.timing]} / Phase {task.phase} / {ownerLabels[task.owner]}</small>
                <h3>{task.title}</h3>
                <small>Plan references: {legacyPlanIds[task.slug]?.join(", ")}</small>
                <p>{task.description}</p>
                <p className="admin-launch-why"><strong>Why this matters:</strong> {guide.why}</p>
                <div className="admin-launch-next-action"><span>Next</span><strong>{task.next_action}</strong></div>
                <details className="admin-launch-guide">
                  <summary>Historical guidance</summary>
                  <ol>{guide.steps.map((step) => <li key={step}>{step}</li>)}</ol>
                  <p><strong>Done when:</strong> {guide.doneWhen}</p>
                </details>
                {guide.actions.length ? (
                  <div className="admin-launch-task-actions">
                    {guide.actions.map((action) => action.kind === "section" ? (
                      <button key={`${action.kind}-${action.target}`} type="button" onClick={() => runAction(action)}>{action.label}</button>
                    ) : (
                      <a key={`${action.kind}-${action.target}`} href={action.target} target="_blank" rel="noreferrer">{action.label}</a>
                    ))}
                  </div>
                ) : null}
              </div>
            </div>
            <div className="admin-launch-task-controls">
              <label>
                <span>Historical workflow status</span>
                <select value={task.status} disabled={syncMode === "loading" || busyTaskIds.has(task.id)} onChange={(event) => void updateTask(task, { status: event.target.value as LaunchStatus })}>
                  {Object.entries(statusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </label>
              <label>
                <span>Due date</span>
                <input type="date" value={task.due_date ?? ""} disabled={syncMode === "loading" || busyTaskIds.has(task.id)} onChange={(event) => void updateTask(task, { due_date: event.target.value || null })} />
              </label>
              <label className="admin-launch-notes">
                <span>Admin notes</span>
                <textarea
                  value={drafts[task.slug]?.notes ?? task.notes}
                  disabled={syncMode === "loading"}
                  onChange={(event) => {
                    const notes = event.target.value;
                    setDrafts((current) => ({ ...current, [task.slug]: { ...current[task.slug], notes } }));
                  }}
                  placeholder="Decision, blocker, contact, or follow-up..."
                  onBlur={(event) => { if (event.target.value !== task.notes) void updateTask(task, { notes: event.target.value }); }}
                />
              </label>
              <label className="admin-launch-evidence">
                <span>Evidence or link</span>
                <input
                  value={drafts[task.slug]?.evidence ?? task.evidence}
                  disabled={syncMode === "loading"}
                  onChange={(event) => {
                    const evidence = event.target.value;
                    setDrafts((current) => ({ ...current, [task.slug]: { ...current[task.slug], evidence } }));
                  }}
                  placeholder="Build, ticket, screenshot, or result"
                  onBlur={(event) => { if (event.target.value !== task.evidence) void updateTask(task, { evidence: event.target.value }); }}
                />
              </label>
              <small>{busyTaskIds.has(task.id) ? "Saving..." : `${formatUpdatedAt(task.updated_at)} / Completion evidence required`}</small>
            </div>
          </article>
          );
        })}
        {!filteredTasks.length ? <p className="admin-launch-empty">No launch tasks match this filter.</p> : null}
      </div>
      </details>
    </section>
  );
}
