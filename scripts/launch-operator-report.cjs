#!/usr/bin/env node

const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { cell, isReservedOrPlaceholderEmail, isYes, readCsv } = require("./beta-csv-utils.cjs");

const args = process.argv.slice(2);
const root = process.cwd();

function readArg(name) {
  const index = args.indexOf(name);
  return index === -1 ? "" : args[index + 1] || "";
}

function printHelp() {
  console.log(`Usage:
  pnpm launch:operator-report
  pnpm launch:operator-report -- --tracker docs/beta-launch-tracker.csv --intake docs/beta-tester-intake.csv --data-report docs/latest-launch-data-report.md --out docs/launch-operator-report.md

Creates a privacy-safe launch operator report from linked Supabase status, the local tracker fallback, and the latest launch data report.
It does not create users, send invites, or write database rows.
`);
}

if (args.includes("--help") || args.includes("-h")) {
  printHelp();
  process.exit(0);
}

const trackerPath = path.resolve(root, readArg("--tracker") || "docs/beta-launch-tracker.csv");
const intakePath = path.resolve(root, readArg("--intake") || "docs/beta-tester-intake.csv");
const dataReportPath = path.resolve(root, readArg("--data-report") || "docs/latest-launch-data-report.md");
const outPath = path.resolve(root, readArg("--out") || "docs/launch-operator-report.md");
const imageExtensions = new Set([".avif", ".jpg", ".jpeg", ".png", ".webp"]);

function relative(filePath) {
  return path.relative(root, filePath).replaceAll(path.sep, "/");
}

function parseDataBlockers(markdown) {
  return markdown
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.startsWith("| `"))
    .map((line) => {
      const columns = line.split("|").map((value) => value.trim()).filter(Boolean);
      if (columns.length < 4) return null;
      return {
        area: columns[0].replaceAll("`", ""),
        current: columns[1],
        minimum: columns[2],
        action: columns.slice(3).join(" | "),
      };
    })
    .filter(Boolean);
}

function categoryFor(area) {
  if (area.includes("beta") || area.includes("invite") || area.includes("profile") || area.includes("photo")) return "Real users";
  if (["dating_actions", "active_matches", "conversations", "messages", "pending_message_requests"].includes(area)) return "Dating and chat";
  if (area.includes("post") || area.includes("stories") || area.includes("questions") || area.includes("answers")) return "Community";
  if (area.includes("event") || area.includes("service")) return "Events and services";
  if (area.includes("notification") || area.includes("push")) return "Native and notifications";
  return "Configuration";
}

function readSyntheticPhotoPoolSummary() {
  const publicRoot = path.resolve(root, "sites/synthetic-photo-pool-host/public");
  const pools = [
    {
      name: "realistic pilot",
      dir: path.join(publicRoot, "synthetic-pool-realistic-pilot"),
      manifest: path.join(publicRoot, "synthetic-photo-pool-realistic-pilot-hosted-manifest.csv"),
      baseUrl: "https://kurdlove-synthetic-photo-pool.autoviken.chatgpt.site/synthetic-pool-realistic-pilot",
    },
    {
      name: "coherent 30",
      dir: path.join(publicRoot, "synthetic-pool-coherent-30"),
      manifest: path.join(publicRoot, "synthetic-photo-pool-coherent-30-hosted-manifest.csv"),
      baseUrl: String(process.env.SYNTHETIC_PHOTO_POOL_BASE_URL || "https://kurdlove-synthetic-photo-pool.autoviken.chatgpt.site/synthetic-pool-coherent-30").trim(),
    },
  ];
  const requiredAssignments = 6_900 * 4;
  const summaries = pools.map((pool) => {
    const images = fs.existsSync(pool.dir)
      ? fs.readdirSync(pool.dir, { withFileTypes: true })
        .filter((entry) => entry.isFile() && imageExtensions.has(path.extname(entry.name).toLowerCase()))
      : [];
    const bytes = images.reduce((sum, entry) => sum + fs.statSync(path.join(pool.dir, entry.name)).size, 0);
    const manifest = fs.existsSync(pool.manifest)
      ? readCsv(pool.manifest, `${pool.name} manifest`)
      : { header: [], rows: [] };
    const capacity = manifest.rows.reduce((sum, row) => {
      const maxProfileAssignments = Number(cell(row, manifest.header, "max_profile_assignments"));
      return sum + (Number.isFinite(maxProfileAssignments) ? maxProfileAssignments : 80);
    }, 0);
    const hasBaseUrl = /^https:\/\//i.test(pool.baseUrl)
      && !/\/\/(example\.com|example\.org|example\.net|localhost|127\.0\.0\.1)/i.test(pool.baseUrl);
    return { ...pool, bytes, capacity, hasBaseUrl, imageCount: images.length, manifestRows: manifest.rows.length };
  });
  const images = summaries.reduce((sum, pool) => sum + pool.imageCount, 0);
  const bytes = summaries.reduce((sum, pool) => sum + pool.bytes, 0);
  const manifestRows = summaries.reduce((sum, pool) => sum + pool.manifestRows, 0);
  const totalAssignmentCapacity = summaries.reduce((sum, pool) => sum + pool.capacity, 0);
  const hasBaseUrl = summaries.every((pool) => pool.hasBaseUrl);
  const localReady = summaries.every((pool) => pool.imageCount > 0 && pool.imageCount === pool.manifestRows)
    && totalAssignmentCapacity >= requiredAssignments;
  const baseUrl = summaries.map((pool) => pool.baseUrl).join(", ");

  return {
    baseUrl,
    bytes,
    hasBaseUrl,
    images,
    localReady,
    manifestRows,
    nextAction: hasBaseUrl
      ? "Verify Supabase photo pool status after assignment/sync."
      : "Deploy the static synthetic-pool folder and set SYNTHETIC_PHOTO_POOL_BASE_URL.",
    command: hasBaseUrl
      ? "pnpm synthetic:photo-pool:status -- --photos-per-profile 4"
      : "pnpm synthetic:photo-pool:package",
    poolName: "combined realistic + coherent hosted pool",
    cleanupCommand: "pnpm synthetic:photo-pool:cleanup-legacy-storage",
    requiredAssignments,
    totalAssignmentCapacity,
  };
}

function recommendedRowAction(record) {
  if (!record.email || isReservedOrPlaceholderEmail(record.email)) return "Collect/apply real tester intake";
  if (!record.consentConfirmed) return "Confirm consent";
  if (!record.inviteSent) return "Send invite message";
  if (!record.signupDone) return "Wait for signup or follow up";
  if (!record.onboardingDone) return "Ask tester to complete onboarding";
  if (!record.photoUploaded) return "Ask tester to upload a real profile photo";
  if (!record.photoApproved) return "Approve photo or resolve photo blocker";
  if (!record.assignedActionsDone) return record.blockedBy || record.nextAdminAction || "Complete assigned launch-test action";
  if (!record.adminReviewDone) return "Complete admin review";
  return "Done";
}

function readIntakeSummary() {
  if (!fs.existsSync(intakePath)) {
    return {
      exists: false,
      ready: false,
      summary: [
        `Intake file: missing (${relative(intakePath)})`,
        "Valid email rows: 0/10",
        "Unique receiving mailboxes: 0/10",
        "Consent confirmed: 0/10",
      ],
      nextAction: "Create the private beta tester intake file.",
      command: "pnpm beta:intake-init",
    };
  }

  try {
    const intake = readCsv(intakePath, "Intake");
    const { header, rows } = intake;
    const requiredColumns = ["email", "consent_confirmed"];
    const missingColumns = requiredColumns.filter((column) => !header.includes(column));
    if (missingColumns.length) {
      return {
        exists: true,
        ready: false,
        summary: [
          `Intake file: ${relative(intakePath)}`,
          `Missing columns: ${missingColumns.join(", ")}`,
          "Valid email rows: 0/10",
          "Unique receiving mailboxes: 0/10",
          "Consent confirmed: 0/10",
        ],
        nextAction: "Fix the private beta tester intake columns.",
        command: "pnpm beta:intake-init -- --force",
      };
    }

    const realEmailCount = rows.filter((row) => {
      const email = cell(row, header, "email");
      return email && !isReservedOrPlaceholderEmail(email);
    }).length;
    const uniqueReceivingMailboxes = new Set(rows.map((row) => {
      const email = cell(row, header, "email").trim().toLowerCase();
      const separator = email.lastIndexOf("@");
      if (separator <= 0) return "";
      return `${email.slice(0, separator).replace(/\+.*/u, "")}@${email.slice(separator + 1)}`;
    }).filter(Boolean)).size;
    const consentCount = rows.filter((row) => isYes(cell(row, header, "consent_confirmed"))).length;
    const ready = rows.length === 10
      && realEmailCount === 10
      && uniqueReceivingMailboxes === 10
      && consentCount === 10;

    let nextAction = "Prepare the invite package from real tester intake.";
    let command = "pnpm beta:prepare-invites -- --intake docs/beta-tester-intake.csv";
    if (rows.length !== 10 || realEmailCount !== 10) {
      nextAction = "Fill and validate the private beta tester intake file.";
      command = "pnpm beta:intake-check -- --intake docs/beta-tester-intake.csv";
    } else if (uniqueReceivingMailboxes !== 10) {
      nextAction = `Replace alias-only intake with ${10 - uniqueReceivingMailboxes} additional consenting adult tester contact(s).`;
      command = "pnpm beta:intake-check -- --intake docs/beta-tester-intake.csv";
    } else if (consentCount !== 10) {
      nextAction = `Record explicit consent for ${10 - consentCount} remaining tester(s).`;
      command = "pnpm beta:intake-check -- --intake docs/beta-tester-intake.csv";
    }

    return {
      exists: true,
      ready,
      summary: [
        `Intake file: ${relative(intakePath)}`,
        `Intake rows: ${rows.length}/10`,
        `Valid email rows: ${realEmailCount}/10`,
        `Unique receiving mailboxes: ${uniqueReceivingMailboxes}/10`,
        `Consent confirmed: ${consentCount}/10`,
      ],
      nextAction,
      command,
    };
  } catch (error) {
    return {
      exists: true,
      ready: false,
      summary: [
        `Intake file: ${relative(intakePath)}`,
        `Read error: ${error.message}`,
      ],
      nextAction: "Fix the private beta tester intake file.",
      command: "pnpm beta:intake-check -- --intake docs/beta-tester-intake.csv",
    };
  }
}

function readLiveBetaStatus() {
  const result = spawnSync(process.execPath, [path.join(root, "scripts", "beta-launch-status.cjs"), "--json"], {
    cwd: root,
    encoding: "utf8",
    timeout: 30_000,
    maxBuffer: 1024 * 1024,
  });
  if (result.status !== 0) return null;

  return result.stdout
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter((line) => line.startsWith("{") && line.endsWith("}"))
    .map((line) => {
      try { return JSON.parse(line); } catch { return null; }
    })
    .find((value) => value?.ok && value?.source === "linked_supabase") ?? null;
}

function liveTrackerSummary(liveStatus, localSummary) {
  const summary = liveStatus.summary ?? {};
  const testers = Array.isArray(liveStatus.testers) ? liveStatus.testers : [];
  const expected = 10;
  const accepted = Number(summary.accepted || 0);
  const profilesReady = Number(summary.profilesReady || 0);
  const profilesWithApprovedPhoto = Number(summary.profilesWithApprovedPhoto || 0);
  const assignedActivityDone = Number(summary.assignedActivityDone || 0);
  const humanSessionsVerified = Number(summary.humanSessionsVerified || 0);
  const nextRows = testers
    .filter((tester) => tester.nextAction && tester.nextAction !== "Assigned tester baseline complete; check global readiness gaps")
    .map((tester) => ({
      testerId: tester.testerId,
      role: tester.assignment,
      recommendedAction: tester.nextAction,
    }));

  let nextAction = "Re-run production readiness and resolve remaining launch blockers.";
  if (accepted < expected) nextAction = `Complete signup for ${expected - accepted} beta account(s).`;
  else if (profilesReady < expected) nextAction = `Complete onboarding and legal consent for ${expected - profilesReady} beta account(s).`;
  else if (profilesWithApprovedPhoto < expected) nextAction = `Approve a profile photo for ${expected - profilesWithApprovedPhoto} additional beta account(s).`;
  else if (assignedActivityDone < expected) nextAction = `Complete assigned activity for ${expected - assignedActivityDone} beta account(s).`;
  else if (humanSessionsVerified < expected) nextAction = `Record audited human test evidence for ${expected - humanSessionsVerified} tester(s).`;

  return {
    exists: true,
    source: "Linked Supabase",
    summary: [
      `Source: linked Supabase beta_launch_status`,
      `Invite rows: ${Number(summary.invites || 0)}/${expected}`,
      `Accepted accounts: ${accepted}/${expected}`,
      `Launch-ready profiles: ${profilesReady}/${expected}`,
      `Profiles with approved photo: ${profilesWithApprovedPhoto}/${expected}`,
      `Assigned activity complete: ${assignedActivityDone}/${expected}`,
      `Human sessions verified: ${humanSessionsVerified}/${expected}`,
    ],
    nextRows,
    nextAction,
    command: "pnpm beta:launch-status",
    intakeSummary: localSummary.intakeSummary,
    localSnapshot: localSummary.summary,
  };
}

function readTrackerSummary() {
  const intakeSummary = readIntakeSummary();

  if (!fs.existsSync(trackerPath)) {
    return {
      exists: false,
      summary: ["Tracker file: missing"],
      nextRows: [],
      nextAction: "Create the private 10-person beta tracker.",
      command: "pnpm beta:tracker-template",
      intakeSummary,
    };
  }

  const tracker = readCsv(trackerPath, "Tracker");
  const { header, rows } = tracker;
  const requiredColumns = [
    "tester_id",
    "email",
    "role",
    "consent_confirmed",
    "invite_sent",
    "signup_done",
    "onboarding_done",
    "photo_uploaded",
    "photo_approved",
    "assigned_actions_done",
    "admin_review_done",
    "blocked_by",
    "next_admin_action",
  ];
  const missingColumns = requiredColumns.filter((column) => !header.includes(column));
  if (missingColumns.length) {
    return {
      exists: true,
      summary: [`Tracker file: ${relative(trackerPath)}`, `Missing columns: ${missingColumns.join(", ")}`],
      nextRows: [],
      nextAction: "Fix tracker columns before launch operations continue.",
      command: "pnpm beta:tracker-template",
      intakeSummary,
    };
  }

  const records = rows.map((row) => ({
    testerId: cell(row, header, "tester_id"),
    email: cell(row, header, "email"),
    role: cell(row, header, "role"),
    consentConfirmed: isYes(cell(row, header, "consent_confirmed")),
    inviteSent: isYes(cell(row, header, "invite_sent")),
    signupDone: isYes(cell(row, header, "signup_done")),
    onboardingDone: isYes(cell(row, header, "onboarding_done")),
    photoUploaded: isYes(cell(row, header, "photo_uploaded")),
    photoApproved: isYes(cell(row, header, "photo_approved")),
    assignedActionsDone: isYes(cell(row, header, "assigned_actions_done")),
    adminReviewDone: isYes(cell(row, header, "admin_review_done")),
    blockedBy: cell(row, header, "blocked_by"),
    nextAdminAction: cell(row, header, "next_admin_action"),
  }));

  function countBy(predicate) {
    return records.filter(predicate).length;
  }

  const nextRows = records
    .map((record) => ({ ...record, recommendedAction: recommendedRowAction(record) }))
    .filter((record) => record.recommendedAction !== "Done");

  let nextAction = "Re-run production readiness and resolve any remaining launch blockers.";
  let command = "pnpm production:check";
  if (records.length !== 10) {
    nextAction = "Fix tracker so it has exactly 10 real beta tester rows.";
    command = "pnpm beta:tracker-check -- --strict --pre-send";
  } else if (nextRows.length) {
    nextAction = nextRows[0].recommendedAction;
    if (nextAction === "Collect/apply real tester intake") {
      nextAction = intakeSummary.nextAction;
      command = intakeSummary.command;
    } else {
      command = "pnpm beta:next-action";
    }
  }

  return {
    exists: true,
    summary: [
      `Tracker file: ${relative(trackerPath)}`,
      `Tester rows: ${records.length}/10`,
      `Consent confirmed: ${countBy((record) => record.consentConfirmed)}/10`,
      `Invites sent: ${countBy((record) => record.inviteSent)}/10`,
      `Signups: ${countBy((record) => record.signupDone)}/10`,
      `Onboarding done: ${countBy((record) => record.onboardingDone)}/10`,
      `Photos uploaded: ${countBy((record) => record.photoUploaded)}/10`,
      `Photos approved: ${countBy((record) => record.photoApproved)}/10`,
      `Assigned actions done: ${countBy((record) => record.assignedActionsDone)}/10`,
      `Admin review done: ${countBy((record) => record.adminReviewDone)}/10`,
    ],
    nextRows,
    nextAction,
    command,
    intakeSummary,
  };
}

const localTrackerSummary = readTrackerSummary();
const liveBetaStatus = readLiveBetaStatus();
const trackerSummary = liveBetaStatus
  ? liveTrackerSummary(liveBetaStatus, localTrackerSummary)
  : { ...localTrackerSummary, source: "Local tracker fallback", localSnapshot: [] };
if (!localTrackerSummary.intakeSummary.ready) {
  trackerSummary.nextAction = localTrackerSummary.intakeSummary.nextAction;
  trackerSummary.command = localTrackerSummary.intakeSummary.command;
}
const syntheticPhotoPoolSummary = readSyntheticPhotoPoolSummary();
const dataReportExists = fs.existsSync(dataReportPath);
const dataBlockers = dataReportExists ? parseDataBlockers(fs.readFileSync(dataReportPath, "utf8")) : [];
const dataByCategory = dataBlockers.reduce((map, blocker) => {
  const category = categoryFor(blocker.area);
  map.set(category, [...(map.get(category) ?? []), blocker]);
  return map;
}, new Map());

const lines = [
  "# KurdLove Launch Operator Report",
  "",
  `Generated: ${new Date().toISOString()}`,
  "",
  "This report is safe to share inside the project repo: it does not print tester email addresses or invite codes.",
  "It is an action guide only; it does not create users, activity, or database rows.",
  `Beta status source: ${trackerSummary.source}.`,
  "",
  "## Immediate Next Action",
  "",
  `- ${trackerSummary.nextAction}`,
  `- Command: \`${trackerSummary.command}\``,
  "",
  "## Synthetic Photo Pool",
  "",
  `- Pool: ${syntheticPhotoPoolSummary.poolName}`,
  `- Local pool images: ${syntheticPhotoPoolSummary.images}`,
  `- Local pool size: ${(syntheticPhotoPoolSummary.bytes / 1024 / 1024).toFixed(2)} MB`,
  `- Manifest rows: ${syntheticPhotoPoolSummary.manifestRows}`,
  `- Assignment capacity: ${syntheticPhotoPoolSummary.totalAssignmentCapacity}/${syntheticPhotoPoolSummary.requiredAssignments}`,
  `- Hosted base URL: ${syntheticPhotoPoolSummary.baseUrl || "missing"}`,
  `- Local package status: ${syntheticPhotoPoolSummary.localReady ? "ready" : "blocked"}`,
  `- Next action: ${syntheticPhotoPoolSummary.nextAction}`,
  `- Command: \`${syntheticPhotoPoolSummary.command}\``,
  `- Cleanup check after finalize: \`${syntheticPhotoPoolSummary.cleanupCommand}\``,
  "",
  "## Beta Round",
  "",
  ...trackerSummary.summary.map((line) => `- ${line}`),
  "",
  ...(trackerSummary.localSnapshot.length ? [
    "## Local Tracker Snapshot",
    "",
    "This file is operational history only and is not used as the current production truth.",
    ...trackerSummary.localSnapshot.map((line) => `- ${line}`),
    "",
  ] : []),
  "## Private Tester Intake",
  "",
  ...trackerSummary.intakeSummary.summary.map((line) => `- ${line}`),
  "",
  "## Beta Tester Next Actions",
  "",
  trackerSummary.nextRows.length
    ? "| Tester | Role | Next action |\n| --- | --- | --- |\n" + trackerSummary.nextRows.map((record) => `| ${record.testerId || "Tester"} | ${record.role || ""} | ${record.recommendedAction} |`).join("\n")
    : "_No open beta tracker actions._",
  "",
  "## Production Data Blockers",
  "",
  dataReportExists
    ? `Source: \`${relative(dataReportPath)}\``
    : `Source report missing. Generate it with \`pnpm launch:data-report\`.`,
  "",
];

if (dataBlockers.length) {
  lines.push(`Total blockers: ${dataBlockers.length}`, "");
  for (const [category, blockers] of dataByCategory.entries()) {
    lines.push(`### ${category}`, "", "| Area | Current | Minimum | Next action |", "| --- | ---: | ---: | --- |");
    for (const blocker of blockers) {
      lines.push(`| \`${blocker.area}\` | ${blocker.current} | ${blocker.minimum} | ${blocker.action} |`);
    }
    lines.push("");
  }
} else if (dataReportExists) {
  lines.push("_No production data blockers found in the latest local report._", "");
}

fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, `${lines.join("\n").trim()}\n`, "utf8");

console.log(`Wrote launch operator report: ${outPath}`);
console.log(`Immediate next action: ${trackerSummary.nextAction}`);
