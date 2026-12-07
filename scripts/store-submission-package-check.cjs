const fs = require("node:fs");
const path = require("node:path");

const root = process.cwd();
const packageDir = path.join(root, "docs", "store-submission");
const failures = [];

const requiredFiles = [
  "store-metadata.json",
  "app-store-connect-copy-en-US.md",
  "google-play-copy-en-US.md",
  "apple-app-privacy-answers.md",
  "google-play-data-safety-answers.md",
  "age-rating-and-content-declarations.md",
  "reviewer-access-and-notes.md",
  "screenshot-production-matrix.md",
  "master-store-submission-package-2026-08-02.md",
];

function read(name) {
  const filePath = path.join(packageDir, name);
  if (!fs.existsSync(filePath)) {
    failures.push(`Missing submission-package file: ${name}`);
    return "";
  }
  return fs.readFileSync(filePath, "utf8");
}

function requireValue(condition, message) {
  if (!condition) failures.push(message);
}

function requireText(source, pattern, label) {
  if (!pattern.test(source)) failures.push(`${label} must include ${pattern}`);
}

for (const file of requiredFiles) read(file);

let metadata = {};
try {
  metadata = JSON.parse(read("store-metadata.json"));
} catch (error) {
  failures.push(`store-metadata.json is invalid JSON: ${error.message}`);
}

const app = metadata.app ?? {};
const apple = metadata.apple ?? {};
const google = metadata.google ?? {};

requireValue(app.name === "KurdLove", "App name must remain KurdLove");
requireValue(app.version === "1.0.0", "Submission package must match app version 1.0.0");
requireValue(app.iosBundleId === "com.kurdlove.app", "Apple bundle ID must be com.kurdlove.app");
requireValue(app.androidPackage === "com.kurdlove.app", "Android package must be com.kurdlove.app");
requireValue(app.primaryLanguage === "en-US", "The prepared v1 listing language must be en-US");
requireValue(app.minimumAge === 18, "KurdLove minimum account age must remain 18");
requireValue(app.containsAds === false, "The prepared v1 package must declare no ads");
requireValue(app.tracking === false, "The prepared v1 package must declare no tracking");
requireValue(app.paymentsEnabledInV1 === false, "The prepared v1 package must keep payments disabled");

requireValue(String(apple.name ?? "").length <= 30, "Apple name exceeds 30 characters");
requireValue(String(apple.subtitle ?? "").length <= 30, "Apple subtitle exceeds 30 characters");
requireValue(String(apple.promotionalText ?? "").length <= 170, "Apple promotional text exceeds 170 characters");
requireValue(String(apple.description ?? "").length <= 4000, "Apple description exceeds 4000 characters");
requireValue(Buffer.byteLength(String(apple.keywords ?? ""), "utf8") <= 100, "Apple keywords exceed 100 UTF-8 bytes");
requireValue(String(google.appName ?? "").length <= 30, "Google app name exceeds 30 characters");
requireValue(String(google.shortDescription ?? "").length <= 80, "Google short description exceeds 80 characters");
requireValue(String(google.fullDescription ?? "").length <= 4000, "Google full description exceeds 4000 characters");

for (const [label, value] of [
  ["Apple privacy URL", apple.privacyPolicyUrl],
  ["Apple privacy choices URL", apple.privacyChoicesUrl],
  ["Apple support URL", apple.supportUrl],
  ["Google privacy URL", google.privacyPolicyUrl],
  ["Google deletion URL", google.accountDeletionUrl],
  ["Google support website", google.website],
]) {
  requireValue(String(value ?? "").startsWith("[PUBLIC_ORIGIN]/"), `${label} must use an explicit public route placeholder`);
}

const appleCopy = read("app-store-connect-copy-en-US.md");
const googleCopy = read("google-play-copy-en-US.md");
const applePrivacy = read("apple-app-privacy-answers.md");
const googleSafety = read("google-play-data-safety-answers.md");
const ageDeclarations = read("age-rating-and-content-declarations.md");
const reviewerAccess = read("reviewer-access-and-notes.md");
const screenshotMatrix = read("screenshot-production-matrix.md");
const planPath = path.join(root, "PLAN.md");
const consoleChecklist = fs.existsSync(planPath) ? fs.readFileSync(planPath, "utf8") : "";
requireValue(Boolean(consoleChecklist), "The single PLAN.md must contain the store execution requirements");
const masterPackage = read("master-store-submission-package-2026-08-02.md");
const allCopy = [appleCopy, googleCopy, apple.description, google.fullDescription].join("\n");
const submittedStoreCopy = [
  apple.name,
  apple.subtitle,
  apple.promotionalText,
  apple.description,
  apple.keywords,
  google.appName,
  google.shortDescription,
  google.fullDescription,
].join("\n");

requireText(allCopy, /Paid memberships are not enabled/i, "Store descriptions");
requireText(applePrivacy, /Does this app collect data:\s*Yes/i, "Apple privacy answers");
requireText(applePrivacy, /Is any data used to track users:\s*No/i, "Apple privacy answers");
requireText(googleSafety, /Does the app collect or share required user data types:\s*Yes/i, "Google Data Safety answers");
requireText(googleSafety, /In-app deletion path/i, "Google Data Safety answers");
requireText(ageDeclarations, /Restrict Minor Access/i, "Age/content declarations");
requireText(ageDeclarations, /User-generated content/i, "Age/content declarations");
requireText(reviewerAccess, /\[STORE_REVIEW_EMAIL\]/, "Reviewer access template");
requireText(reviewerAccess, /\[DELETION_REVIEW_EMAIL\]/, "Reviewer access template");
requireText(reviewerAccess, /must not expire/i, "Reviewer access template");
requireText(screenshotMatrix, /Eight-Scene Storyboard/i, "Screenshot matrix");
requireText(screenshotMatrix, /1290 x 2796/i, "Screenshot matrix");
requireText(screenshotMatrix, /1024 x 500/i, "Screenshot matrix");
requireText(consoleChecklist, /App Store Connect/i, "Console checklist");
requireText(consoleChecklist, /Google Play Console/i, "Console checklist");
requireText(masterPackage, /External Release Blockers/i, "Master submission package");

for (const unsupportedClaim of [
  /#1 dating/i,
  /best dating app/i,
  /million downloads/i,
  /end-to-end encrypted/i,
  /every profile is verified/i,
  /all profiles are verified/i,
]) {
  requireValue(!unsupportedClaim.test(submittedStoreCopy), `Store copy contains unsupported claim ${unsupportedClaim}`);
}

requireValue(!/@gmail\.com|@hotmail\.com/i.test(reviewerAccess), "Reviewer documentation must not contain personal tester email addresses");
requireValue((screenshotMatrix.match(/^\| [1-8] \|/gm) ?? []).length === 8, "Screenshot matrix must contain exactly eight numbered scenes");

if (failures.length > 0) {
  console.error("Store submission package check failed:");
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

console.log(
  `Store submission package check passed (${requiredFiles.length} files; Apple copy ${String(apple.description).length}/4000 chars; Google copy ${String(google.fullDescription).length}/4000 chars).`,
);
