#!/usr/bin/env node

const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = process.cwd();
const args = process.argv.slice(2);
const jsonMode = args.includes("--json");

function readArg(name) {
  const index = args.indexOf(name);
  return index === -1 ? "" : args[index + 1] || "";
}

function printHelp() {
  console.log(`Usage:
  pnpm beta:launch-status
  pnpm beta:launch-status -- --json
  pnpm beta:launch-status -- --out beta-launch-status.csv

Reads real beta invite/account/activity status from the linked Supabase database.
It does not create users, activity, posts, messages, or data.
`);
}

if (args.includes("--help") || args.includes("-h")) {
  printHelp();
  process.exit(0);
}

const outPath = readArg("--out");

const sql = `
select
  status_rows.*,
  coalesce(nullif(bi.metadata ->> 'tester_id', ''), split_part(status_rows.note, ':', 1), 'unassigned') as tester_id,
  coalesce(nullif(bi.metadata ->> 'human_session_status', ''), 'not_started') as human_session_status,
  nullif(bi.metadata ->> 'human_session_verified_at', '') as human_session_verified_at,
  nullif(bi.metadata ->> 'human_session_device', '') as human_session_device,
  nullif(bi.metadata ->> 'human_session_build', '') as human_session_build,
  nullif(bi.metadata ->> 'human_session_evidence', '') as human_session_evidence
from public.beta_launch_status() status_rows
join public.beta_invites bi on bi.id = status_rows.id;
`;

function runQuery() {
  const tempDir = fs.mkdtempSync(path.join(root, ".beta-launch-status-"));
  const sqlPath = path.join(tempDir, "status.sql");
  fs.writeFileSync(sqlPath, sql, "utf8");

  const command = `supabase db query --linked --file "${sqlPath}"`;
  const result = spawnSync(command, {
    cwd: root,
    encoding: "utf8",
    shell: true,
  });

  fs.rmSync(tempDir, { recursive: true, force: true });

  if (result.status !== 0) {
    const detail = [result.error?.message, result.stderr, result.stdout].filter(Boolean).join("\n").trim();
    throw new Error(detail || "Could not query linked Supabase project.");
  }

  const parsed = JSON.parse(result.stdout);
  return parsed.rows ?? [];
}

function numberValue(row, key) {
  const value = Number(row[key] ?? 0);
  return Number.isFinite(value) ? value : 0;
}

function isProfileReady(row) {
  if (typeof row.profile_ready === "boolean") return row.profile_ready;
  if (typeof row.profile_ready === "string") return row.profile_ready.toLowerCase() === "true";
  return row.profile_status === "active"
    && Boolean(row.profile_completed_at)
    && numberValue(row, "completion_score") >= 70;
}

function nextAction(row) {
  const serverAction = typeof row.next_action === "string" ? row.next_action.trim() : "";
  if (serverAction && !serverAction.startsWith("Assigned tester baseline complete")) return serverAction;
  if (row.invite_status !== "accepted" && !row.user_id) return "Send invite code and wait for signup";
  if (!row.user_id) return "Account not linked to invite yet";
  if (!isProfileReady(row)) return "Complete onboarding and make profile launch-ready";
  if (numberValue(row, "approved_photos") < 1) return "Upload and approve at least one real profile photo";
  const note = String(row.note ?? "").toLowerCase();
  if (note.includes("dating") && numberValue(row, "dating_actions") < 1) return "Perform assigned dating swipe/like/pass";
  if (note.includes("dating") && numberValue(row, "messages_sent") < 1) return "Complete assigned match/message flow";
  if (note.includes("community") && numberValue(row, "approved_posts") + numberValue(row, "approved_comments") + numberValue(row, "post_reactions") + numberValue(row, "active_stories") < 1) return "Create assigned community content";
  if (note.includes("q&a") && numberValue(row, "approved_questions") + numberValue(row, "approved_answers") < 1) return "Complete assigned Q&A action";
  if (note.includes("event") && numberValue(row, "upcoming_events") + numberValue(row, "event_rsvps") < 1) return "Complete assigned event/RSVP action";
  if (note.includes("service") && numberValue(row, "approved_service_providers") + numberValue(row, "service_contacts") + numberValue(row, "approved_service_reviews") < 1) return "Complete assigned service action";
  if (note.includes("native") && numberValue(row, "enabled_push_devices") < 1) return "Log in on a real device and enable push";
  if (!isHumanSessionVerified(row)) return "Record audited human test session in admin";
  return serverAction || "Assigned tester baseline complete; check global readiness gaps";
}

function isHumanSessionVerified(row) {
  return String(row.human_session_status ?? "") === "passed"
    && Boolean(String(row.human_session_verified_at ?? "").trim())
    && String(row.human_session_device ?? "").trim().length >= 2
    && String(row.human_session_build ?? "").trim().length >= 2
    && String(row.human_session_evidence ?? "").trim().length >= 20;
}

function isAssignedBaselineDone(row) {
  const assignment = `${row.note ?? ""} ${row.required_actions ?? ""}`.toLowerCase();
  if (!isProfileReady(row) || numberValue(row, "approved_photos") < 1) return false;
  if (assignment.includes("dating")) return numberValue(row, "dating_actions") > 0 && numberValue(row, "messages_sent") > 0;
  if (assignment.includes("community")) {
    return numberValue(row, "approved_posts")
      + numberValue(row, "approved_comments")
      + numberValue(row, "post_reactions")
      + numberValue(row, "active_stories") > 0;
  }
  if (assignment.includes("q&a") || assignment.includes("question")) {
    return numberValue(row, "approved_questions") + numberValue(row, "approved_answers") > 0;
  }
  if (assignment.includes("event")) return numberValue(row, "upcoming_events") + numberValue(row, "event_rsvps") > 0;
  if (assignment.includes("service")) {
    return numberValue(row, "approved_service_providers")
      + numberValue(row, "approved_services")
      + numberValue(row, "live_service_listings")
      + numberValue(row, "service_contacts")
      + numberValue(row, "approved_service_reviews") > 0;
  }
  if (assignment.includes("native") || assignment.includes("push") || assignment.includes("safety")) {
    return numberValue(row, "enabled_push_devices") > 0 && numberValue(row, "notifications") > 0;
  }
  return false;
}

function csvString(value) {
  const raw = String(value ?? "");
  if (!/[",\r\n]/.test(raw)) return raw;
  return `"${raw.replace(/"/g, '""')}"`;
}

let rows;
try {
  rows = runQuery();
} catch (error) {
  console.error(error instanceof Error ? error.message : "Could not read beta launch status.");
  process.exit(1);
}

const enrichedRows = rows.map((row) => ({
  ...row,
  invite_status: row.invite_status ?? row.status,
  profile_ready: isProfileReady(row),
  assigned_activity_done: isAssignedBaselineDone(row),
  human_session_verified: isHumanSessionVerified(row),
  next_action: nextAction(row),
}));

const summary = {
  invites: enrichedRows.length,
  accepted: enrichedRows.filter((row) => row.invite_status === "accepted").length,
  profilesReady: enrichedRows.filter(isProfileReady).length,
  approvedPhotos: enrichedRows.reduce((total, row) => total + numberValue(row, "approved_photos"), 0),
  profilesWithApprovedPhoto: enrichedRows.filter((row) => numberValue(row, "approved_photos") > 0).length,
  datingActions: enrichedRows.reduce((total, row) => total + numberValue(row, "dating_actions"), 0),
  messagesSent: enrichedRows.reduce((total, row) => total + numberValue(row, "messages_sent"), 0),
  communityActions: enrichedRows.reduce((total, row) => total + numberValue(row, "approved_posts") + numberValue(row, "approved_comments") + numberValue(row, "post_reactions") + numberValue(row, "active_stories") + numberValue(row, "approved_questions") + numberValue(row, "approved_answers"), 0),
  eventActions: enrichedRows.reduce((total, row) => total + numberValue(row, "upcoming_events") + numberValue(row, "event_rsvps"), 0),
  serviceActions: enrichedRows.reduce((total, row) => total + numberValue(row, "approved_service_providers") + numberValue(row, "approved_services") + numberValue(row, "live_service_listings") + numberValue(row, "service_contacts") + numberValue(row, "approved_service_reviews"), 0),
  pushDevices: enrichedRows.reduce((total, row) => total + numberValue(row, "enabled_push_devices"), 0),
  assignedActivityDone: enrichedRows.filter((row) => row.assigned_activity_done).length,
  humanSessionsVerified: enrichedRows.filter((row) => row.human_session_verified).length,
};

if (jsonMode) {
  console.log(JSON.stringify({
    ok: true,
    source: "linked_supabase",
    summary,
    testers: enrichedRows.map((row) => ({
      testerId: String(row.tester_id || "unassigned"),
      assignment: String(row.required_actions || row.note || ""),
      inviteAccepted: row.invite_status === "accepted",
      profileReady: Boolean(row.profile_ready),
      approvedPhotos: numberValue(row, "approved_photos"),
      assignedActivityDone: Boolean(row.assigned_activity_done),
      humanSessionVerified: Boolean(row.human_session_verified),
      nextAction: String(row.next_action || ""),
    })),
  }));
} else {
  console.log("KurdLove beta launch status");
  console.log(`- Invites: ${summary.invites}/10`);
  console.log(`- Accepted: ${summary.accepted}/10`);
  console.log(`- Launch-ready profiles: ${summary.profilesReady}/10`);
  console.log(`- Approved photos: ${summary.approvedPhotos}/10`);
  console.log(`- Assigned activity complete: ${summary.assignedActivityDone}/10`);
  console.log(`- Human sessions verified: ${summary.humanSessionsVerified}/10`);
  console.log(`- Dating actions: ${summary.datingActions}`);
  console.log(`- Messages sent: ${summary.messagesSent}`);
  console.log(`- Community actions: ${summary.communityActions}`);
  console.log(`- Event actions: ${summary.eventActions}`);
  console.log(`- Service actions: ${summary.serviceActions}`);
  console.log(`- Enabled push devices: ${summary.pushDevices}`);

  for (const row of enrichedRows) {
    console.log(`\n${row.note || "Launch tester"} / ${row.email}`);
    console.log(`  invite=${row.invite_status} profile=${row.profile_status || "none"} ready=${row.profile_ready ? "yes" : "no"} photos=${row.approved_photos}`);
    if (row.required_actions || row.paired_with) {
      console.log(`  assignment=${row.required_actions || "No task"}${row.paired_with ? ` / paired=${row.paired_with}` : ""}`);
    }
    console.log(`  next=${row.next_action}`);
  }
}

if (outPath) {
  const columns = [
    "email",
    "note",
    "required_actions",
    "paired_with",
    "invite_status",
    "profile_status",
    "completion_score",
    "profile_ready",
    "approved_photos",
    "dating_actions",
    "active_matches",
    "conversations",
    "messages_sent",
    "pending_message_requests",
    "approved_posts",
    "approved_comments",
    "post_reactions",
    "active_stories",
    "approved_questions",
    "approved_answers",
    "upcoming_events",
    "event_rsvps",
    "approved_service_providers",
    "approved_services",
    "live_service_listings",
    "service_contacts",
    "approved_service_reviews",
    "notifications",
    "enabled_push_devices",
    "next_action",
  ];
  const csv = [
    columns.join(","),
    ...enrichedRows.map((row) => columns.map((column) => csvString(row[column])).join(",")),
  ].join("\n");
  const absoluteOut = path.resolve(root, outPath);
  fs.writeFileSync(absoluteOut, `${csv}\n`, "utf8");
  console.log(`\nWrote beta launch CSV: ${absoluteOut}`);
}
