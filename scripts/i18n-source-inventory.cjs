const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const ts = require("typescript");

const root = path.resolve(__dirname, "..");
const outDir = path.join(root, "docs", "i18n");

const sourceRoots = [
  { path: "rork-2026-main/expo/app", surface: "mobile-app" },
  { path: "rork-2026-main/expo/components", surface: "mobile-components" },
  { path: "rork-2026-main/expo/contexts", surface: "mobile-context" },
  { path: "rork-2026-main/expo/constants", surface: "mobile-constants" },
  { path: "rork-2026-main/expo/lib", surface: "mobile-runtime" },
  { path: "rork-2026-main/expo/mocks", surface: "mobile-visible-fixtures" },
  { path: "rork-2026-main/expo/types", surface: "mobile-types-review" },
  { path: "apps/web/app", surface: "web-admin-public" },
  { path: "apps/web/components", surface: "web-components" },
  { path: "apps/web/lib", surface: "web-runtime" },
  { path: "apps/mobile/app", surface: "legacy-mobile-review" },
  { path: "apps/mobile/components", surface: "legacy-mobile-review" },
  { path: "apps/mobile/constants", surface: "legacy-mobile-review" },
  { path: "apps/mobile/hooks", surface: "legacy-mobile-review" },
  { path: "apps/mobile/lib", surface: "legacy-mobile-review" },
  { path: "apps/mobile/services", surface: "legacy-mobile-review" },
  { path: "apps/mobile/store", surface: "legacy-mobile-review" },
  { path: "apps/mobile/types", surface: "legacy-mobile-review" },
  { path: "packages/shared/src", surface: "shared-contract-review" },
  { path: "supabase/functions", surface: "backend-edge" },
  { path: "supabase/migrations", surface: "backend-sql" },
  { path: "apps/api/src", surface: "legacy-api-review" },
  { path: "apps/api/prisma", surface: "legacy-api-review" },
  { path: "docs/store-submission", surface: "store-metadata" },
  { path: "rork-2026-main/expo/public", surface: "mobile-web-public-assets" },
];

const exactFiles = [
  { path: "rork-2026-main/expo/app.json", surface: "native-config" },
  { path: "apps/mobile/app.json", surface: "legacy-mobile-review" },
  { path: "supabase/config.toml", surface: "backend-auth-config" },
  { path: "supabase/seed.sql", surface: "backend-seed-data" },
  { path: "scripts/build-public-site.cjs", surface: "public-site-generator" },
  { path: "scripts/lib/kurdlove-public-site.mjs", surface: "public-site-generator" },
  { path: "scripts/beta-invite-messages.cjs", surface: "beta-communications" },
  { path: "apps/api/data/kurdlove-demo-store.json", surface: "legacy-visible-data-review" },
];

const codeExtensions = new Set([".ts", ".tsx", ".js", ".jsx", ".cjs", ".mjs"]);
const dataExtensions = new Set([".json", ".webmanifest"]);
const sqlExtensions = new Set([".sql"]);
const tomlExtensions = new Set([".toml"]);
const styleExtensions = new Set([".css", ".html"]);
const proseExtensions = new Set([".md"]);
const ignoredParts = new Set([
  "node_modules", ".next", ".expo", ".tmp", ".wrangler", "dist", "coverage", ".git",
]);
const separatelyGovernedDatasets = [
  "rork-2026-main/expo/lib/i18n/format-data/ckb-date.json",
  "rork-2026-main/expo/lib/i18n/format-data/ckb-number.json",
  "rork-2026-main/expo/lib/i18n/format-data/time-zones.json",
  "rork-2026-main/expo/lib/i18n/format-data/manifest.json",
  "apps/web/public/admin-geography/cities.json",
  "apps/web/public/admin-geography/world.json",
  "apps/web/public/admin-geography/sources.json",
];

const uiAttributeNames = new Set([
  "accessibilityLabel", "accessibilityHint", "aria-label", "aria-description", "alt",
  "placeholder", "title", "subtitle", "label", "description", "detail", "message", "text", "body",
  "subject", "caption", "heading", "eyebrow", "helperText", "hint", "emptyText", "errorText",
  "successText", "buttonText", "confirmText", "cancelText", "confirmLabel", "cancelLabel",
  "headerTitle", "screenTitle", "name", "summary", "details", "tooltip", "contentDescription",
  "ariaLabel", "screenReaderLabel", "placeholderText", "optionLabel", "tabLabel", "navLabel",
]);

const uiPropertyNames = new Set([
  ...uiAttributeNames,
  "sectionLabel", "sectionTitle", "emptyTitle", "emptyDescription", "loadingText", "errorMessage",
  "successMessage", "displayName", "shortLabel", "longLabel", "prompt", "question", "answer",
  "cta", "primaryAction", "secondaryAction", "badgeLabel", "statusLabel", "disclaimer", "notice",
  "reason", "planName", "featureLabel", "notificationTitle", "notificationBody", "emailSubject",
  "emailBody", "pushTitle", "pushBody", "pageTitle", "metaDescription",
  "dialogTitle", "modalTitle", "toastTitle", "toastDescription", "footerText", "helpText",
  "supportingText", "valueLabel", "unitLabel", "noResultsText", "validationMessage",
  "resultTitle", "permissionMessage", "emptyMessage", "errorTitle", "promptText", "callLabel",
  "draftMessage", "requestText", "resolvedSharedPostName", "lastMessage", "lastMessageTime",
  "emptySubtitle", "emptyTitle", "savedEmptyTitle", "savedEmptySubtitle", "replyPlaceholder",
  "statusCopy", "statusBody", "renewsCopy", "verificationSubtitle", "subscriptionSubtitle",
  "profileModeLabel", "visibilityLabel", "currentLocationLabel", "listingStatus", "listingPeriod",
  "userName", "storyTime", "options", "QUICK_REPLIES", "SERVICE_QUICK_REPLIES",
  "aboutRows", "kurdishRows", "datingRows",
  "features", "desc", "saveIssues", "eventsSectionTitle", "timeAgo", "premiumUnavailable",
  "priceIndication", "contentLanguage", "address", "area",
  "businessName", "organizer", "venue", "syntheticDisclosure", "SYNTHETIC_ACTIVITY_DISCLOSURE",
  "permissionTitle", "buildState", "AUTH_PASSWORD_REQUIREMENT", "tags",
  "category", "subcategories",
]);

const technicalPropertyNames = new Set([
  "id", "key", "slug", "route", "pathname", "href", "url", "uri", "icon", "type", "kind",
  "variant", "status", "code", "table", "column", "bucket", "queryKey", "event", "action",
  "mimeType", "contentType", "method", "schema", "provider", "featureFlag", "storageKey",
  "testID", "accessibilityRole", "accessibilityLiveRegion", "keyboardType", "keyboardShouldPersistTaps", "returnKeyType", "autoCapitalize", "textContentType",
  "className", "class", "selector", "css", "tagName", "aria-hidden", "aria-pressed", "aria-disabled",
  "boxShadow", "fontFamily", "fontStyle", "fontWeight", "textAlign", "textTransform", "position",
  "resizeMode", "overflow", "display", "flexDirection", "alignItems", "justifyContent",
]);
const localizableMachinePropertyNames = new Set([
  "status", "action", "code", "kind", "type", "provider",
]);

const technicalPatterns = [
  /^shared\{kind\}(?:Id|Name|Image)$/,
  /^@\/assets\//,
  /^\/[a-z0-9?=/_-]+$/i,
  /^\.?\.?\//,
  /^[@a-z0-9_-]+\/[a-z0-9_./-]+$/i,
  /^https?:\/\//i,
  /^(mailto|tel|sms|file|data|blob):/i,
  /^#[0-9a-f]{3,8}$/i,
  /^(rgb|rgba|hsl|hsla)\(/i,
  /^[A-Z][A-Z0-9]*_[A-Z0-9_]+$/,
  /^[a-z][a-z0-9_]*(\.[a-z0-9_]+)+$/,
  /^[a-z][a-z0-9]*(_[a-z0-9]+)+$/i,
  /^[a-z0-9]+(?:-[a-z0-9]+){2,}$/i,
  /^\[[a-z-]+(?:=[^\]]+)?\]$/i,
  /^[a-z][a-z0-9_-]*:[a-z0-9_:/.-]+$/i,
  /^(GET|POST|PUT|PATCH|DELETE|OPTIONS|HEAD)$/,
  /^(true|false|null|undefined|auto|none|normal|default|transparent)$/i,
  /^(button|checkbox|dialog|grid|iframe|input|link|list|map|navigate|person|pointer|radio|radiogroup|switch|tab|tablist|toggle|word|words)$/i,
  /^(approved|deleted|idle|live|pending_payment|pending_review|refunded|registered|rejected|reported|request|restoring|saved)$/i,
  /^(blur|boost|center|checkout|fade|flex|grid|hide|interactive|lazy|left|on-drag|padding|receipts|rewind|right|rtl|sparkles|stories|story|superlike|video|voice|web)$/i,
  /^(?:[0-9A-F]{2})$/,
  /^\d+(?:deg)$/i,
  /^-?\d+(?:deg)$/i,
  /(?:^|\s)rgba?\(/i,
  /^_(?:blank|self|parent|top)$/i,
  /^\d+-digit$/i,
  /^(?:absolute|relative|static|baseline|capitalize|lowercase|uppercase|clamp|dashed|solid|flex-start|flex-end|space-between|space-around|space-evenly)$/i,
  /^(ios|android|web|native)$/i,
  /^(image|video|audio|application)\/[a-z0-9.+-]+$/i,
  /^\d+(\.\d+)?(px|rem|em|ms|s|%)?$/i,
  /^\d+(\.\d+)?(svh|svw|vh|vw|dvh|dvw|ch|fr)$/i,
];

function readSource(filePath) {
  return fs.readFileSync(filePath, "utf8").replace(/\r\n?/g, "\n");
}

// Audit fingerprints must not depend on host language or ICU collation.
function compareText(left, right) {
  return left < right ? -1 : left > right ? 1 : 0;
}

function walk(dir) {
  if (!fs.existsSync(dir)) return [];
  const files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => compareText(a.name, b.name))) {
    if (ignoredParts.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...walk(full));
    else files.push(full);
  }
  return files;
}

function normalizeText(value) {
  return String(value)
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .trim();
}

function redactSensitiveText(value) {
  return value
    .replace(/-----BEGIN (?:RSA |OPENSSH |EC |DSA |)?PRIVATE KEY-----[\s\S]*?-----END (?:RSA |OPENSSH |EC |DSA |)?PRIVATE KEY-----/g, "[REDACTED_PRIVATE_KEY]")
    .replace(/\b(?:sb_secret_|sbp_|sntrys_|gh[pousr]_|github_pat_|(?:sk|rk)_(?:test|live)_)[A-Za-z0-9_-]{12,}/g, "[REDACTED_SECRET]")
    .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, "[REDACTED_JWT]")
    .replace(/\bpostgres(?:ql)?:\/\/[^\s"'<>]+:[^\s"'<>]+@/g, "postgresql://[REDACTED]@")
    .replace(/\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g, "[REDACTED_ACCESS_KEY]");
}

function hasHumanLetters(value) {
  return /\p{L}/u.test(value);
}

function propertyNameFor(node) {
  let current = node.parent;
  while (current && !ts.isStatement(current) && !ts.isSourceFile(current)) {
    if (ts.isJsxAttribute(current)) return current.name.getText();
    if (ts.isPropertyAssignment(current)) return current.name.getText().replace(/^['"]|['"]$/g, "");
    if (ts.isBindingElement(current) && current.name) return current.name.getText();
    if (ts.isVariableDeclaration(current) && current.name) return current.name.getText();
    if (ts.isParameter(current) && current.name) return current.name.getText();
    current = current.parent;
  }
  return "";
}

function isInsideJsxExpression(node) {
  let current = node.parent;
  while (current && !ts.isStatement(current) && !ts.isSourceFile(current)) {
    if (ts.isJsxExpression(current)) return true;
    current = current.parent;
  }
  return false;
}

function callNameFor(node) {
  let current = node.parent;
  while (current && !ts.isCallExpression(current) && !ts.isStatement(current)) current = current.parent;
  if (!current || !ts.isCallExpression(current)) return "";
  return current.expression.getText();
}

function isInsideErrorMessage(node) {
  let current = node.parent;
  while (current && !ts.isSourceFile(current)) {
    if (ts.isNewExpression(current) && /(?:^|\.)Error$/.test(current.expression.getText())) return true;
    if (ts.isCallExpression(current) && current.expression.kind === ts.SyntaxKind.SuperKeyword) {
      let owner = current.parent;
      while (owner && !ts.isClassDeclaration(owner) && !ts.isClassExpression(owner)) owner = owner.parent;
      if (owner?.heritageClauses?.some(clause => clause.token === ts.SyntaxKind.ExtendsKeyword
        && clause.types.some(type => /(?:^|\.)Error$/.test(type.expression.getText())))) return true;
    }
    if (ts.isThrowStatement(current)) return true;
    if (ts.isCallExpression(current) && /(?:^|\.)(?:reject|throwUserError)$/.test(current.expression.getText())) return true;
    if (ts.isStatement(current)) break;
    current = current.parent;
  }
  return false;
}

function isImportPath(node) {
  const parent = node.parent;
  return Boolean(parent && (
    (ts.isImportDeclaration(parent) && parent.moduleSpecifier === node)
    || (ts.isExportDeclaration(parent) && parent.moduleSpecifier === node)
    || (ts.isExternalModuleReference(parent))
  ));
}

function classify(value, context) {
  const text = normalizeText(value);
  const property = context.property || "";
  const callName = context.callName || "";
  const styleProperties = new Set([
    "boxShadow", "fontFamily", "fontStyle", "fontWeight", "textAlign", "textTransform", "position",
    "resizeMode", "overflow", "display", "flexDirection", "alignItems", "justifyContent",
  ]);

  if (!text || !hasHumanLetters(text)) {
    return { disposition: "exclude", reason: "no-human-language" };
  }
  if (context.kind === "template-literal" && /^(?:\{[^}]+\}|[-_:/.,\s])+$/.test(text)) {
    return { disposition: "exclude", reason: "interpolation-only-template" };
  }
  if (context.kind === "jsx-text") {
    return { disposition: "translate", reason: "visible-jsx-text" };
  }
  if (context.file === 'rork-2026-main/expo/components/translation/MemberTranslationControls.tsx'
    && context.jsxExpression && ['Show original', 'Cancel translation', 'Translate text'].includes(text)) {
    return { disposition: 'translate', reason: 'member-translation-action-label' };
  }
  if (context.technicalSyntax) return { disposition: 'exclude', reason: context.technicalSyntax };
  if (context.file === 'supabase/functions/_shared/providerEmailBinding.ts' && property === 'tags'
    && /^(?:h2|p|link|token)(?:,(?:h2|p|link|token))*$/.test(text)) {
    return { disposition: 'exclude', reason: 'provider-email-structure-signature' };
  }
  if (context.kind === "template-literal" && property === "fileName"
    && /^kurdlove-(?:draft-(?:text|recovery)|\{kind\}-recovery)-\{new Date\(\)\.toISOString\(\)\.slice\(0, 10\)\}\.json$/.test(text)) {
    return { disposition: "exclude", reason: "stable-draft-export-filename" };
  }
  if (context.internalPhaseComparison) {
    return { disposition: "exclude", reason: "internal-ui-phase-comparison" };
  }
  if (context.file === 'rork-2026-main/expo/app/create-service-profile.tsx'
    && context.jsxExpression && property === 'busy' && ['profile', 'cover', 'gallery'].includes(text)) {
    return { disposition: 'exclude', reason: 'service-image-picker-state' };
  }
  if (context.backendErrorComparison) {
    return { disposition: "exclude", reason: "backend-error-message-comparison" };
  }
  if (context.internalDraftErrorMatcher) {
    return { disposition: "exclude", reason: "internal-draft-error-matcher" };
  }
  if (context.file.endsWith('/lib/auth/googleWebOAuth.web.ts') && property === 'storageKey'
    && context.kind === 'template-literal' && text === 'kurdlove.google.pkce.{new URL(url).hostname}') {
    return { disposition: 'exclude', reason: 'internal-oauth-storage-key' };
  }
  if ((context.file.endsWith('/lib/auth/googleWebOAuth.web.ts') && property === 'FAILURE')
    || (context.file.endsWith('/lib/onboarding/cityLookup.ts') && ['CITY_LOOKUP_UNAVAILABLE', 'LOCATION_UNAVAILABLE', 'LOCATION_DENIED'].includes(property))
    || (context.file === 'rork-2026-main/expo/lib/supabase/messageMedia.ts' && property === 'failure'
      && ['Image attachment failed', 'Voice message failed'].includes(text))
    || context.profileDisplayLabel) {
    return { disposition: 'translate', reason: 'named-runtime-display-label' };
  }
  if (/^formatApp(?:Date|Time)$/.test(callName)
    && ["day", "month", "year", "hour", "minute", "second", "weekday", "dateStyle", "timeStyle"].includes(property)
    && ["numeric", "2-digit", "short", "long", "narrow", "full", "medium"].includes(text)) {
    return { disposition: "exclude", reason: "localized-date-format-option" };
  }
  if (/^t$|\.t$|translate$/i.test(callName)) {
    return { disposition: "exclude", reason: "existing-translation-key-or-value" };
  }
  if (callName === "reuseDraftUpload" && context.directCallArgumentIndex === 1) {
    return { disposition: "exclude", reason: "internal-draft-upload-cache-key" };
  }
  if (callName === "requireMessageAcknowledgement" && property === "sharedEntityMeta" && text === "Disclosed AI test content") {
    return { disposition: "exclude", reason: "server-message-acknowledgement-metadata" };
  }
  if (property === "direction" && ["ltr", "rtl", "inherit"].includes(text)) {
    return { disposition: "exclude", reason: "layout-direction-enum" };
  }
  if (/(?:^|\.)(?:from|select|rpc|channel|removeChannel|push|replace|prefetch|createURL|parse|resolve|join|querySelector|querySelectorAll|matchMedia|registerRootComponent|defineTask|require|requireNativeModule|requireOptionalNativeModule|include)$/i.test(callName)) {
    return { disposition: "exclude", reason: `technical-call-argument:${callName}` };
  }
  if (/^console\./.test(callName)) {
    return { disposition: "exclude", reason: "internal-console-output" };
  }
  if (technicalPropertyNames.has(property)) {
    if (styleProperties.has(property)) return { disposition: "exclude", reason: `style-property:${property}` };
    if (localizableMachinePropertyNames.has(property) && !context.jsxAttribute) {
      return { disposition: "review", reason: `machine-value-needs-localized-label:${property}` };
    }
    if (/\s/.test(text) && text.length >= 12) {
      return { disposition: "review", reason: `human-copy-in-technical-property:${property}` };
    }
    return { disposition: "exclude", reason: `technical-property:${property}` };
  }
  if (context.importPath) {
    return { disposition: "exclude", reason: "module-path" };
  }
  if (technicalPatterns.some((pattern) => pattern.test(text))) {
    return { disposition: "exclude", reason: "technical-pattern" };
  }
  if (context.jsxExpression) {
    return { disposition: "translate", reason: "visible-jsx-expression-text" };
  }
  if (uiAttributeNames.has(property)) {
    return { disposition: "translate", reason: `ui-attribute:${property}` };
  }
  if (uiPropertyNames.has(property)) {
    return { disposition: "translate", reason: `ui-property:${property}` };
  }
  if (
    /(?:Title|Subtitle|Label|Message|Notice|Copy|Placeholder|Description|Summary|Heading|Helper|Hint|Text)$/i.test(property)
    && !/^(?:file|table|route|path|storage|bucket|column|property|field|key|event|sender|recipient|mime|contentType)/i.test(property)
  ) {
    return { disposition: "translate", reason: `ui-property-suffix:${property}` };
  }
  if (/Alert\.alert|window\.alert|window\.confirm|showAlert|showAppAlert|showChatNotice|showSentReply|showToast|toast|notify|confirmAppAction|setError|setSuccess|setNotice|setStatus|setStatusMessage|set[A-Za-z]*(?:Notice|Message|Error|Success)|didAttach|throwUserError/i.test(callName)) {
    return { disposition: "translate", reason: `user-message-call:${callName}` };
  }
  if (context.errorMessage) {
    return { disposition: "translate", reason: "user-facing-error-message" };
  }
  if (context.file.endsWith("/lib/profile/profileOptions.ts") && property === "value") {
    return { disposition: "translate", reason: "visible-profile-option" };
  }
  if (
    context.file.endsWith("/lib/social/datingLimits.ts")
    && /^(?:Unlimited \{label\}|\{remaining\} \{label\} left)$/.test(text)
  ) {
    return { disposition: "translate", reason: "visible-dating-limit-label" };
  }
  if (
    context.file.endsWith("/lib/services/listingState.ts")
    && ["Active", "Scheduled", "Expired", "Payment pending", "Pending review", "Cancelled", "Not approved", "Draft", "Not active"].includes(text)
  ) {
    return { disposition: "translate", reason: "visible-service-listing-status-label" };
  }
  if (/Id$/.test(property)) {
    return { disposition: "exclude", reason: `technical-id-context:${property}` };
  }
  if (context.file.endsWith("/lib/services/mapInfo.ts") && property === "query") {
    return { disposition: "exclude", reason: "internal-place-search-query" };
  }
  if (context.file.endsWith("/lib/services/mapInfo.ts") && ["aliases", "regions"].includes(property)) {
    return { disposition: "exclude", reason: "internal-place-matching-alias" };
  }
  if (context.file.endsWith("/lib/profile/profileOptions.ts") && property === "keywords") {
    return { disposition: "exclude", reason: "internal-profile-search-keyword" };
  }
  if (property.includes("message.includes") || callName.includes("message.includes")) {
    return { disposition: "exclude", reason: "raw-auth-error-matcher" };
  }
  if (property.includes("getSupabaseSocialUserId") || callName.includes("getSupabaseSocialUserId")) {
    return { disposition: "exclude", reason: "internal-social-action-label" };
  }
  if (
    context.file.includes("/lib/notifications/pushNotifications")
    && (/\s/.test(text) || /[.!?,:;]/.test(text))
  ) {
    return { disposition: "translate", reason: "runtime-visible-fallback-or-state" };
  }
  if (new Set([
    "Just now", "Date TBA", "Time TBA", "Location TBA", "No device token", "This account is unavailable.",
    "Story recovery has expired", "Story is no longer available", "Story photo needs to be chosen again",
    "KurdLove organizer", "KurdLove service", "Synthetic test service", "Online status", "Read receipts",
  ]).has(text)) {
    return { disposition: "translate", reason: "runtime-visible-fallback" };
  }
  if (context.surface === "backend-sql") {
    if (/raise\s+exception|message|detail|hint|label|title|description|body|subject/i.test(context.nearby || "")) {
      return { disposition: "translate", reason: "sql-user-content-or-error" };
    }
    return { disposition: "review", reason: "sql-human-text" };
  }
  if (context.surface === "store-metadata" && context.kind === "markdown-copy") {
    return { disposition: "review", reason: "store-document-copy-or-internal-instruction" };
  }
  if (context.surface === "native-config" && property === "softwareKeyboardLayoutMode") {
    return { disposition: "exclude", reason: "native-keyboard-layout-enum" };
  }
  if (context.surface === "store-metadata" || context.surface === "native-config") {
    return { disposition: "translate", reason: "metadata-or-native-copy" };
  }
  if (context.surface === "backend-auth-config") {
    return { disposition: "review", reason: "auth-config-human-text" };
  }
  if (context.surface === "public-site-generator" || context.surface === "beta-communications") {
    return { disposition: "translate", reason: "generated-public-communication" };
  }
  if (
    ["mobile-app", "mobile-components", "mobile-context", "mobile-constants"].includes(context.surface)
    && (/\s/.test(text) || /[.!?,:;]/.test(text) || text.length >= 18)
  ) {
    return { disposition: "translate", reason: "active-app-human-copy" };
  }
  if (/\s/.test(text) || /[.!?,:;]/.test(text) || text.length >= 18) {
    return { disposition: "review", reason: "human-like-string" };
  }
  return { disposition: "review", reason: "short-human-label" };
}

function namespaceFor(file, text, property) {
  const lower = `${file} ${property} ${text}`.toLowerCase();
  const mappings = [
    ["accessibility", ["accessibility", "aria-", "screen reader"]],
    ["auth", ["auth", "login", "sign in", "sign up", "password", "recovery", "verification code"]],
    ["onboarding", ["onboarding", "welcome", "complete profile"]],
    ["notifications", ["notification", "alerts"]],
    ["chat", ["message", "chat", "inbox"]],
    ["comments", ["comment", "reply"]],
    ["dating", ["swipe", "match", "dating", "like"]],
    ["profile", ["profile", "bio", "occupation", "birthday", "gender"]],
    ["events", ["event", "rsvp", "attending"]],
    ["services", ["service", "marketplace"]],
    ["questions", ["question", "answer", "q&a"]],
    ["reports", ["report", "moderation", "safety enforcement"]],
    ["safety", ["safety", "block", "privacy", "guideline"]],
    ["billing", ["payment", "premium", "membership", "invoice", "price"]],
    ["legal", ["legal", "terms", "policy", "privacy", "account-deletion"]],
    ["settings", ["settings", "language", "theme", "preferences"]],
    ["admin", ["/admin", "admin-", "command center", "launch center"]],
    ["emails", ["email", "mail"]],
    ["push", ["push"]],
    ["store", ["store-submission", "app store", "google play"]],
    ["native", ["app.json", "permission"]],
    ["errors", ["error", "failed", "could not", "unable", "invalid"]],
  ];
  for (const [namespace, needles] of mappings) {
    if (needles.some((needle) => lower.includes(needle))) return namespace;
  }
  if (file.includes("apps/web")) return "admin";
  if (file.includes("supabase")) return "errors";
  return "common";
}

function makeSuggestedKey(namespace, file, text) {
  const base = path.basename(file, path.extname(file))
    .replace(/[^a-zA-Z0-9]+/g, " ")
    .trim()
    .replace(/\s+(.)/g, (_, char) => char.toUpperCase())
    .replace(/^(.)/, (_, char) => char.toLowerCase()) || "copy";
  const words = text
    .normalize("NFKD")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 6)
    .map((word) => word.toLowerCase());
  const suffix = words.length
    ? words[0] + words.slice(1).map((word) => word[0]?.toUpperCase() + word.slice(1)).join("")
    : crypto.createHash("sha1").update(text).digest("hex").slice(0, 8);
  return `${namespace}.${base}.${suffix}`.replace(/[^\p{L}\p{N}._-]/gu, "");
}

const rows = [];

function addRow({ surface, file, line, column, kind, value, property = "", callName = "", nearby = "", importPath = false, sourcePath = "", jsxAttribute = false, jsxExpression = false, errorMessage = false, directCallArgumentIndex = -1, internalPhaseComparison = false, backendErrorComparison = false, internalDraftErrorMatcher = false, profileDisplayLabel = false, technicalSyntax = '' }) {
  const text = redactSensitiveText(normalizeText(value));
  if (!text || !hasHumanLetters(text)) return;
  const classification = classify(text, {
    file,
    surface,
    kind,
    property,
    callName,
    nearby,
    importPath,
    jsxAttribute,
    jsxExpression,
    errorMessage,
    directCallArgumentIndex,
    internalPhaseComparison,
    backendErrorComparison,
    internalDraftErrorMatcher,
    profileDisplayLabel,
    technicalSyntax,
  });
  const namespace = namespaceFor(file, text, property);
  rows.push({
    occurrence_id: crypto.createHash("sha1").update(`${file}:${line}:${column}:${kind}:${text}`).digest("hex").slice(0, 16),
    surface,
    file,
    line,
    column,
    kind,
    property_or_context: property || callName || sourcePath,
    disposition: classification.disposition,
    reason: classification.reason,
    namespace,
    suggested_key: makeSuggestedKey(namespace, file, text),
    source_text: text,
  });
}

function templateText(node) {
  if (ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  if (!ts.isTemplateExpression(node)) return "";
  let value = node.head.text;
  node.templateSpans.forEach((span, index) => {
    const expr = span.expression.getText().replace(/\s+/g, " ").slice(0, 80);
    value += `{${expr || `value${index + 1}`}}${span.literal.text}`;
  });
  return value;
}

function memberTranslationSyntax(node, relative, sourceFile, value) {
  const base = 'rork-2026-main/expo/', parent = node.parent;
  const file = relative.startsWith(base) ? relative.slice(base.length) : '';
  const routes = new Set(['app/(tabs)/messages/chat.tsx', 'app/(tabs)/profile/index.tsx', 'app/events.tsx',
    'app/my-events.tsx', 'app/service-profile.tsx', 'app/social-list.tsx', 'components/PostCard.tsx']);
  if (!routes.has(file) && !file.startsWith('components/translation/') && !file.startsWith('lib/translation/')
    && file !== 'lib/messages/attachmentLabel.ts') return '';
  const equality = ts.isBinaryExpression(parent) && parent.right === node
    && [ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken].includes(parent.operatorToken.kind);
  if (equality && ts.isPropertyAccessExpression(parent.left)) {
    const property = parent.left.name.text;
    if ((property === 'status' && value === 'published') || (property === 'phase' && value === 'unavailable')
      || (property === 'kind' && ['synthetic-question', 'synthetic-answer', 'synthetic-story'].includes(value))
      || (property === 'previewMode' && value === 'exact')
      || (property === 'slot' && value === 'meta')) return 'member-translation-state-comparison';
  }
  if (ts.isCallExpression(parent) && parent.arguments[0] === node && value === 'ai:'
    && ts.isPropertyAccessExpression(parent.expression) && parent.expression.name.text === 'startsWith') return 'member-translation-id-prefix';
  if (file === 'app/(tabs)/profile/index.tsx' && value === 'synthetic-question'
    && ts.isConditionalExpression(parent) && parent.whenTrue === node
    && ts.isVariableDeclaration(parent.parent) && parent.parent.name.getText(sourceFile) === 'questionKind') return 'member-translation-kind-selector';
  if (file === 'app/social-list.tsx' && value === 'caption' && ts.isBinaryExpression(parent)
    && parent.operatorToken.kind === ts.SyntaxKind.InKeyword && parent.left === node) return 'member-translation-property-presence';
  if (file === 'lib/messages/attachmentLabel.ts' && equality && parent.left.getText(sourceFile) === 'text'
    && ['Shared an image', 'Voice message'].includes(value)) return 'attachment-system-label-comparison';
  if (['lib/translation/memberTranslationField.ts', 'lib/translation/memberTranslationText.ts'].includes(file)
    && ts.isArrayLiteralExpression(parent) && ts.isPropertyAssignment(parent.parent)
    && ts.isObjectLiteralExpression(parent.parent.parent)) {
    const object = parent.parent.parent, container = object.parent;
    const declaration = ts.isCallExpression(container) && container.expression.getText(sourceFile) === 'Object.freeze'
      && container.arguments[0] === object ? container.parent : container;
    if (ts.isVariableDeclaration(declaration) && declaration.name.getText(sourceFile) === 'fields') return 'member-translation-field-allowlist';
  }
  const attribute = ts.isJsxAttribute(parent) ? parent : ts.isJsxExpression(parent) && ts.isJsxAttribute(parent.parent) ? parent.parent : null;
  if (attribute && ['field', 'previewMode'].includes(attribute.name.getText(sourceFile))) {
    const tag = attribute.parent.parent.tagName?.getText(sourceFile);
    if (['MemberTranslationField', 'QuestionTextTranslation', 'SharedMemberTranslation'].includes(tag)
      && ['body', 'exact', 'saved-body'].includes(value)) return 'member-translation-routing-prop';
  }
  if (['questionTranslationSource', 'storyTranslationSource', 'syntheticEventTranslationSource', 'syntheticPostTranslationSource', 'syntheticServiceTranslationSource']
    .some(name => file === `lib/translation/${name}.ts`) && ts.isTemplateExpression(node)
    && /^AI test \u00b7 \{(?:source\.original|text)\}$/.test(value)) return 'member-translation-original-preview';
  return '';
}

function scanCode(filePath, surface) {
  const source = readSource(filePath);
  const ext = path.extname(filePath).toLowerCase();
  const scriptKind = ext === ".tsx" ? ts.ScriptKind.TSX : ext === ".jsx" ? ts.ScriptKind.JSX : ts.ScriptKind.TS;
  const sourceFile = ts.createSourceFile(filePath, source, ts.ScriptTarget.Latest, true, scriptKind);
  const relative = path.relative(root, filePath).replace(/\\/g, "/");

  function visit(node) {
    let value = null;
    let kind = "";
    if (ts.isJsxText(node)) {
      value = node.getText(sourceFile);
      kind = "jsx-text";
    } else if (ts.isStringLiteral(node)) {
      value = node.text;
      kind = "string-literal";
    } else if (ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateExpression(node)) {
      value = templateText(node);
      kind = "template-literal";
    }

    if (value !== null) {
      const start = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
      // Restricted post uploads select one of two cache keys in the second argument.
      // Only direct branches qualify. Nested messages and the condition stay auditable.
      const argument = ts.isConditionalExpression(node.parent)
        && (node.parent.whenTrue === node || node.parent.whenFalse === node)
        && callNameFor(node) === "reuseDraftUpload"
        && (value === "post:{uri}" || value === "post:{restrictedPostId}:{uri}")
        ? node.parent : node;
      addRow({
        surface,
        file: relative,
        line: start.line + 1,
        column: start.character + 1,
        kind,
        value,
        property: propertyNameFor(node),
        callName: callNameFor(node),
        directCallArgumentIndex: ts.isCallExpression(argument.parent) ? argument.parent.arguments.indexOf(argument) : -1,
        importPath: isImportPath(node),
        jsxAttribute: Boolean(node.parent && ts.isJsxAttribute(node.parent)),
        jsxExpression: isInsideJsxExpression(node),
        internalPhaseComparison: ts.isBinaryExpression(node.parent)
          && [ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken].includes(node.parent.operatorToken.kind)
          && ts.isIdentifier(node.parent.left) && node.parent.left.text === "phase" && node.parent.right === node,
        backendErrorComparison: relative === "rork-2026-main/expo/lib/api/dataExport.ts"
          && ts.isBinaryExpression(node.parent)
          && [ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken].includes(node.parent.operatorToken.kind)
          && node.parent.right === node && ts.isPropertyAccessExpression(node.parent.left)
          && ts.isIdentifier(node.parent.left.expression) && node.parent.left.expression.text === "error"
          && node.parent.left.name.text === "message",
        internalDraftErrorMatcher: (['lib/media/mediaUploadRecovery.ts', 'lib/messages/localMessageStorage.ts'].some(file => relative === `rork-2026-main/expo/${file}`)
          && ts.isBinaryExpression(node.parent) && node.parent.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken
          && node.parent.right === node && ts.isIdentifier(node.parent.left) && node.parent.left.text === 'message')
          || (relative === 'rork-2026-main/expo/lib/stories/storyPublicationJournal.ts'
            && ts.isArrayLiteralExpression(node.parent) && ts.isPropertyAccessExpression(node.parent.parent)
            && node.parent.parent.name.text === 'includes' && ts.isCallExpression(node.parent.parent.parent)
            && node.parent.parent.parent.arguments.length === 1 && node.parent.parent.parent.arguments[0].getText(sourceFile) === 'String(message)'),
        profileDisplayLabel: relative === 'rork-2026-main/expo/lib/profile/profileDisplay.ts'
          && ts.isPropertyAssignment(node.parent) && node.parent.initializer === node
          && ts.isObjectLiteralExpression(node.parent.parent) && ts.isVariableDeclaration(node.parent.parent.parent)
          && /^(LOOKING_FOR|RELIGIOUS|CHILDREN|TONGUE)_LABELS$/.test(node.parent.parent.parent.name.getText(sourceFile)),
        technicalSyntax: (() => {
          const parent = node.parent;
          const memberSyntax = memberTranslationSyntax(node, relative, sourceFile, value);
          if (memberSyntax) return memberSyntax;
          if (ts.isBinaryExpression(parent) && parent.right === node && ts.isTypeOfExpression(parent.left)
            && [ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken].includes(parent.operatorToken.kind)
            && ['object', 'string', 'number', 'boolean', 'function', 'undefined', 'symbol', 'bigint'].includes(value)) return 'typeof-comparison-enum';
          if (relative === 'rork-2026-main/expo/app/(tabs)/profile/index.tsx' && value === 'original'
            && ((ts.isArrayLiteralExpression(parent) && parent.elements.indexOf(node) === 2)
              || (ts.isBinaryExpression(parent) && parent.right === node && ts.isIdentifier(parent.left) && parent.left.text === 'textKind'))) return 'member-text-provenance-tag';
          if (relative === 'rork-2026-main/expo/app/story-viewer.tsx' && value === 'isOwn'
            && ts.isBinaryExpression(parent) && parent.operatorToken.kind === ts.SyntaxKind.InKeyword && parent.left === node) return 'story-property-presence-test';
          if (relative === 'rork-2026-main/expo/lib/release/nativeReleasePolicy.ts' && value === 'unavailable'
            && ts.isLiteralTypeNode(parent)) return 'release-decision-type-discriminant';
          if (relative === 'rork-2026-main/expo/app/service-profile.tsx' && value === 'offering'
            && ts.isBinaryExpression(parent) && parent.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken
            && parent.right === node && ts.isIdentifier(parent.left) && parent.left.text === 'contactErrorLocation') return 'service-contact-error-location';
          if (relative === 'rork-2026-main/expo/app/event-waitlist.tsx'
            && ts.isBinaryExpression(parent) && parent.right === node
            && [ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken].includes(parent.operatorToken.kind)
            && ((value === 'waitlisted' && parent.left.getText(sourceFile) === 'first.own?.status')
              || (['admit', 'leave'].includes(value) && ts.isIdentifier(parent.left) && parent.left.text === 'action'))) return 'event-waitlist-state-comparison';
          return '';
        })(),
        errorMessage: isInsideErrorMessage(node),
      });
    }
    ts.forEachChild(node, visit);
  }
  visit(sourceFile);
}

function scanJson(filePath, surface) {
  const source = readSource(filePath);
  let value;
  try {
    value = JSON.parse(source);
  } catch {
    return;
  }
  const relative = path.relative(root, filePath).replace(/\\/g, "/");
  const lineStarts = [0];
  for (let index = source.indexOf('\n'); index >= 0; index = source.indexOf('\n', index + 1)) lineStarts.push(index + 1);
  let searchOffset = 0;
  function visit(current, keyPath = []) {
    if (typeof current === "string") {
      const needle = JSON.stringify(current);
      const offset = source.indexOf(needle, searchOffset);
      if (offset >= 0) searchOffset = offset + needle.length;
      // Locate JSON values without repeatedly splitting the entire prefix of large snapshots.
      let low = 0, high = lineStarts.length;
      while (low + 1 < high) {
        const middle = (low + high) >>> 1;
        if (lineStarts[middle] <= Math.max(0, offset)) low = middle; else high = middle;
      }
      const line = low + 1;
      const column = offset >= 0 ? offset - lineStarts[low] + 1 : 1;
      addRow({
        surface,
        file: relative,
        line,
        column,
        kind: "json-value",
        value: current,
        property: keyPath.at(-1) || "",
        sourcePath: keyPath.join("."),
      });
      return;
    }
    if (Array.isArray(current)) current.forEach((item, index) => visit(item, [...keyPath, String(index)]));
    else if (current && typeof current === "object") Object.entries(current).forEach(([key, item]) => visit(item, [...keyPath, key]));
  }
  visit(value);
}

function scanSql(filePath, surface) {
  const source = readSource(filePath);
  const relative = path.relative(root, filePath).replace(/\\/g, "/");
  const regex = /'(?:''|[^'])*'/g;
  for (const match of source.matchAll(regex)) {
    const value = match[0].slice(1, -1).replace(/''/g, "'");
    const before = source.slice(0, match.index);
    const line = before.split(/\r?\n/).length;
    const column = match.index - before.lastIndexOf("\n");
    const lineStart = before.lastIndexOf("\n") + 1;
    const lineEnd = source.indexOf("\n", match.index);
    const nearby = source.slice(Math.max(0, lineStart - 160), lineEnd < 0 ? source.length : Math.min(source.length, lineEnd + 160));
    addRow({ surface, file: relative, line, column, kind: "sql-string", value, nearby });

    if (/^[{[]/.test(value.trim())) {
      try {
        const parsed = JSON.parse(value);
        const visitEmbeddedJson = (current, keyPath = []) => {
          if (typeof current === "string") {
            addRow({
              surface,
              file: relative,
              line,
              column,
              kind: "sql-embedded-json-value",
              value: current,
              property: keyPath.at(-1) || "",
              sourcePath: keyPath.join("."),
              nearby,
            });
            return;
          }
          if (Array.isArray(current)) {
            current.forEach((item, index) => visitEmbeddedJson(item, [...keyPath, String(index)]));
            return;
          }
          if (!current || typeof current !== "object") return;
          Object.entries(current).forEach(([key, item]) => {
            if (/\s/.test(key) || /^[A-Z]/.test(key)) {
              addRow({
                surface,
                file: relative,
                line,
                column,
                kind: "sql-embedded-json-display-key",
                value: key,
                property: key,
                sourcePath: [...keyPath, key].join("."),
                nearby,
              });
            }
            visitEmbeddedJson(item, [...keyPath, key]);
          });
        };
        visitEmbeddedJson(parsed);
      } catch {
        // PostgreSQL string literals often resemble JSON without being valid JSON.
      }
    }
  }
}

function scanToml(filePath, surface) {
  const source = readSource(filePath);
  const relative = path.relative(root, filePath).replace(/\\/g, "/");
  source.split(/\r?\n/).forEach((lineText, index) => {
    const match = lineText.match(/^\s*([A-Za-z0-9_.-]+)\s*=\s*["'](.*)["']\s*$/);
    if (!match) return;
    addRow({
      surface,
      file: relative,
      line: index + 1,
      column: lineText.indexOf(match[2]) + 1,
      kind: "toml-value",
      value: match[2],
      property: match[1],
      nearby: lineText,
    });
  });
}

function scanStyleOrHtml(filePath, surface) {
  const source = readSource(filePath);
  const relative = path.relative(root, filePath).replace(/\\/g, "/");
  const regex = path.extname(filePath).toLowerCase() === ".css"
    ? /content\s*:\s*["']([^"']+)["']/g
    : />\s*([^<>{}\n][^<>{}]*)\s*</g;
  for (const match of source.matchAll(regex)) {
    const before = source.slice(0, match.index);
    addRow({
      surface,
      file: relative,
      line: before.split(/\r?\n/).length,
      column: match.index - before.lastIndexOf("\n"),
      kind: path.extname(filePath).toLowerCase() === ".css" ? "css-content" : "html-text",
      value: match[1],
    });
  }
  if (path.extname(filePath).toLowerCase() === ".html") {
    const attributeRegex = /\b(aria-label|aria-description|alt|placeholder|title)\s*=\s*["']([^"']+)["']/gi;
    for (const match of source.matchAll(attributeRegex)) {
      const before = source.slice(0, match.index);
      addRow({
        surface,
        file: relative,
        line: before.split(/\r?\n/).length,
        column: match.index - before.lastIndexOf("\n"),
        kind: "html-attribute",
        value: match[2],
        property: match[1].toLowerCase(),
      });
    }
  }
}

function scanMarkdown(filePath, surface) {
  const source = readSource(filePath);
  const relative = path.relative(root, filePath).replace(/\\/g, "/");
  let inFence = false;
  source.split(/\r?\n/).forEach((lineText, index) => {
    if (/^\s*```/.test(lineText)) {
      inFence = !inFence;
      return;
    }
    if (inFence) return;
    const value = lineText
      .replace(/^\s{0,3}#{1,6}\s+/, "")
      .replace(/^\s*[-*+]\s+/, "")
      .replace(/^\s*\d+\.\s+/, "")
      .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
      .replace(/[*_`>|]/g, "")
      .trim();
    if (!value || /^[-:| ]+$/.test(value)) return;
    addRow({
      surface,
      file: relative,
      line: index + 1,
      column: Math.max(1, lineText.indexOf(value) + 1),
      kind: "markdown-copy",
      value,
      nearby: lineText,
    });
  });
}

function scanFile(filePath, surface) {
  const ext = path.extname(filePath).toLowerCase();
  if (codeExtensions.has(ext)) scanCode(filePath, surface);
  else if (dataExtensions.has(ext)) scanJson(filePath, surface);
  else if (sqlExtensions.has(ext)) scanSql(filePath, surface);
  else if (tomlExtensions.has(ext)) scanToml(filePath, surface);
  else if (styleExtensions.has(ext)) scanStyleOrHtml(filePath, surface);
  else if (proseExtensions.has(ext)) scanMarkdown(filePath, surface);
}

const scannedFiles = [];
for (const sourceRoot of sourceRoots) {
  const absolute = path.join(root, sourceRoot.path);
  for (const file of walk(absolute)) {
    const ext = path.extname(file).toLowerCase();
    if (![...codeExtensions, ...dataExtensions, ...sqlExtensions, ...tomlExtensions, ...styleExtensions, ...proseExtensions].includes(ext)) continue;
    scanFile(file, sourceRoot.surface);
    scannedFiles.push(path.relative(root, file).replace(/\\/g, "/"));
  }
}
for (const exact of exactFiles) {
  const absolute = path.join(root, exact.path);
  if (!fs.existsSync(absolute)) continue;
  scanFile(absolute, exact.surface);
  scannedFiles.push(exact.path.replace(/\\/g, "/"));
}

const visibleScriptNames = new Set([
  "seed-disclosed-beta-profiles.cjs",
  "seed-disclosed-ai-profile-200.cjs",
  "seed-disclosed-ai-activity.cjs",
  "seed-bashur-50-profiles.cjs",
  "seed-bashur-50-activity.cjs",
  "disclosed-ai-profile-200-plan.cjs",
  "synthetic-photo-ai20-build-assets.cjs",
  "synthetic-photo-realistic-pilot-plan.cjs",
]);
for (const file of walk(path.join(root, "scripts"))) {
  const relative = path.relative(root, file).replace(/\\/g, "/");
  if (!visibleScriptNames.has(path.basename(relative))) continue;
  if (scannedFiles.includes(relative)) continue;
  scanFile(file, "visible-seed-and-operations-review");
  scannedFiles.push(relative);
}

rows.sort((a, b) => compareText(a.file, b.file) || a.line - b.line || a.column - b.column);

function csvCell(value) {
  const text = String(value ?? "").replace(/\r\n?/g, "\n");
  return `"${text.replace(/"/g, '""')}"`;
}

function writeCsv(filePath, data) {
  if (!data.length) return;
  const headers = Object.keys(data[0]);
  const lines = [headers.map(csvCell).join(",")];
  data.forEach((row) => lines.push(headers.map((header) => csvCell(row[header])).join(",")));
  const content = `${lines.join("\n")}\n`;
  // Repeated validation should not rewrite identical large generated files.
  if (fs.existsSync(filePath) && fs.readFileSync(filePath, "utf8") === content) return;
  fs.writeFileSync(filePath, content, "utf8");
}

function backendFieldDisposition(table, column) {
  const systemTables = new Set([
    "profile_option_groups", "profile_options", "service_categories", "service_category_options",
    "event_categories", "question_categories", "report_categories", "safety_content_pages",
    "membership_plans", "feature_flags", "app_content_blocks", "legal_policy_versions",
    "admin_launch_tasks", "store_products", "data_retention_policies",
  ]);
  const systemColumns = new Set([
    "label", "title", "summary", "description", "body", "content", "cta_label", "name",
    "price_label", "features", "keywords", "subcategories",
  ]);
  const userTables = new Set([
    "profiles", "kurdish_culture_info", "posts", "post_comments", "stories", "messages",
    "service_providers", "services", "service_offerings", "service_reviews", "service_contacts",
    "events", "questions", "answers", "reports", "blocks", "beta_synthetic_profiles",
    "beta_synthetic_activities", "beta_synthetic_post_comments", "beta_synthetic_question_answers",
    "beta_synthetic_service_reviews", "beta_synthetic_service_contacts", "beta_synthetic_profile_messages",
  ]);
  const placeColumns = new Set(["city", "country", "hometown", "location_label", "venue_name", "address"]);
  const technicalColumns = /(?:^id$|_id$|_key$|_path$|_url$|_uri$|_token$|_hash$|_checksum$|^status$|^type$|^kind$|^slug$|^locale$|^language$|^source$|^metadata$|^evidence$|^payload$|^data$|^limits$|^email$|^platform$|^user_agent$|^mime_type$|^content_type$|^action$|^reason_code$)/;

  if (placeColumns.has(column)) return { disposition: "place-catalog", reason: "preserve-original-and-localize-via-place-data" };
  if (systemTables.has(table) && systemColumns.has(column)) return { disposition: "system-localize", reason: "admin-managed-visible-content" };
  if (table === "notifications" && (column === "title" || column === "body")) {
    return { disposition: "migrate-to-key-params", reason: "render-by-recipient-locale" };
  }
  if (userTables.has(table) && !technicalColumns.test(column)) {
    return { disposition: "preserve-user-content", reason: "not-a-system-translation-key" };
  }
  if (technicalColumns.test(column)) return { disposition: "technical-no-translate", reason: "stable-machine-or-audit-value" };
  return { disposition: "review-field", reason: "confirm-owner-and-visible-use" };
}

function collectBackendTextFields() {
  const fields = new Map();
  const migrationsDir = path.join(root, "supabase", "migrations");
  for (const filePath of walk(migrationsDir).filter((file) => path.extname(file).toLowerCase() === ".sql")) {
    const relative = path.relative(root, filePath).replace(/\\/g, "/");
    const lines = readSource(filePath).split("\n");
    let table = "";
    let mode = "";
    lines.forEach((lineText, index) => {
      const createMatch = lineText.match(/^\s*create\s+table(?:\s+if\s+not\s+exists)?\s+public\.([a-z0-9_]+)/i);
      const alterMatch = lineText.match(/^\s*alter\s+table\s+public\.([a-z0-9_]+)/i);
      if (createMatch) {
        table = createMatch[1];
        mode = "create";
        return;
      }
      if (alterMatch) {
        table = alterMatch[1];
        mode = "alter";
      }
      if (!table) return;

      const columnMatch = mode === "create"
        ? lineText.match(/^\s*([a-z][a-z0-9_]*)\s+((?:text|varchar|character\s+varying|jsonb)(?:\[\])?)\b/i)
        : lineText.match(/\badd\s+column(?:\s+if\s+not\s+exists)?\s+([a-z][a-z0-9_]*)\s+((?:text|varchar|character\s+varying|jsonb)(?:\[\])?)\b/i);
      if (columnMatch) {
        const column = columnMatch[1];
        const key = `${table}.${column}`;
        if (!fields.has(key)) {
          const decision = backendFieldDisposition(table, column);
          fields.set(key, {
            table,
            column,
            storage_type: columnMatch[2].replace(/\s+/g, " ").toLowerCase(),
            disposition: decision.disposition,
            reason: decision.reason,
            first_declaration: `${relative}:${index + 1}`,
            human_decision: "",
            notes: "",
          });
        }
      }
      if (mode === "create" && /^\s*\);/.test(lineText)) {
        table = "";
        mode = "";
      } else if (mode === "alter" && /;\s*$/.test(lineText)) {
        table = "";
        mode = "";
      }
    });
  }
  return [...fields.values()].sort((a, b) => compareText(a.table, b.table) || compareText(a.column, b.column));
}

const grouped = new Map();
for (const row of rows) {
  const key = row.source_text;
  const existing = grouped.get(key) || {
    source_id: crypto.createHash("sha1").update(key).digest("hex").slice(0, 16),
    source_text: key,
    occurrence_count: 0,
    translate_count: 0,
    review_count: 0,
    exclude_count: 0,
    surfaces: new Set(),
    namespaces: new Set(),
    files: new Set(),
    first_location: `${row.file}:${row.line}`,
    suggested_key: row.suggested_key,
    final_disposition: "exclude",
  };
  existing.occurrence_count += 1;
  existing[`${row.disposition}_count`] += 1;
  existing.surfaces.add(row.surface);
  existing.namespaces.add(row.namespace);
  existing.files.add(row.file);
  if (row.disposition === "translate") existing.final_disposition = "translate";
  else if (row.disposition === "review" && existing.final_disposition !== "translate") existing.final_disposition = "review";
  grouped.set(key, existing);
}

const catalog = [...grouped.values()]
  .map((entry) => ({
    source_id: entry.source_id,
    final_disposition: entry.final_disposition,
    namespace: [...entry.namespaces].join(" | "),
    suggested_key: entry.suggested_key,
    source_text: entry.source_text,
    occurrence_count: entry.occurrence_count,
    translate_count: entry.translate_count,
    review_count: entry.review_count,
    exclude_count: entry.exclude_count,
    surfaces: [...entry.surfaces].join(" | "),
    first_location: entry.first_location,
    files: [...entry.files].join(" | "),
    human_decision: "",
    translator_context: "",
  }))
  .sort((a, b) => {
    const rank = { translate: 0, review: 1, exclude: 2 };
    return rank[a.final_disposition] - rank[b.final_disposition]
      || compareText(a.namespace, b.namespace)
      || compareText(a.source_text, b.source_text);
  });

const contextualGrouped = new Map();
for (const row of rows) {
  const contextKey = [
    row.surface,
    row.file,
    row.namespace,
    row.property_or_context,
    row.source_text,
  ].join("\u0000");
  const existing = contextualGrouped.get(contextKey) || {
    context_id: crypto.createHash("sha1").update(contextKey).digest("hex").slice(0, 16),
    final_disposition: "exclude",
    namespace: row.namespace,
    suggested_key: `${row.suggested_key}.${crypto.createHash("sha1").update(contextKey).digest("hex").slice(0, 6)}`,
    source_text: row.source_text,
    occurrence_count: 0,
    surface: row.surface,
    file: row.file,
    lines: new Set(),
    kinds: new Set(),
    property_or_context: row.property_or_context,
    reasons: new Set(),
  };
  existing.occurrence_count += 1;
  existing.lines.add(row.line);
  existing.kinds.add(row.kind);
  existing.reasons.add(row.reason);
  if (row.disposition === "translate") existing.final_disposition = "translate";
  else if (row.disposition === "review" && existing.final_disposition !== "translate") existing.final_disposition = "review";
  contextualGrouped.set(contextKey, existing);
}

const contextCatalog = [...contextualGrouped.values()]
  .map((entry) => ({
    context_id: entry.context_id,
    final_disposition: entry.final_disposition,
    namespace: entry.namespace,
    suggested_key: entry.suggested_key,
    source_text: entry.source_text,
    occurrence_count: entry.occurrence_count,
    surface: entry.surface,
    file: entry.file,
    lines: [...entry.lines].sort((a, b) => Number(a) - Number(b)).join(" | "),
    kinds: [...entry.kinds].join(" | "),
    property_or_context: entry.property_or_context,
    reasons: [...entry.reasons].join(" | "),
    human_decision: "",
    translator_context: "",
  }))
  .sort((a, b) => {
    const rank = { translate: 0, review: 1, exclude: 2 };
    return rank[a.final_disposition] - rank[b.final_disposition]
      || compareText(a.surface, b.surface)
      || compareText(a.file, b.file)
      || Number(a.lines.split(" | ")[0]) - Number(b.lines.split(" | ")[0])
      || compareText(a.source_text, b.source_text);
  });

fs.mkdirSync(outDir, { recursive: true });
writeCsv(path.join(outDir, "translation-source-occurrences.csv"), rows);
writeCsv(path.join(outDir, "translation-source-catalog-draft.csv"), catalog);
writeCsv(path.join(outDir, "translation-context-catalog-draft.csv"), contextCatalog);
writeCsv(
  path.join(outDir, "translation-review-worklist.csv"),
  contextCatalog.filter((entry) => entry.final_disposition !== "exclude"),
);
writeCsv(
  path.join(outDir, "translation-exclusion-review.csv"),
  contextCatalog.filter((entry) => entry.final_disposition === "exclude"),
);
const reviewCatalog = contextCatalog.filter((entry) => entry.final_disposition !== "exclude");
const surfaceWorklists = [
  {
    file: "translation-worklist-user-app.csv",
    matches: (surfaces) => surfaces.some((surface) => surface.startsWith("mobile-") || surface === "native-config"),
  },
  {
    file: "translation-worklist-admin-and-public-web.csv",
    matches: (surfaces) => surfaces.some((surface) => surface.startsWith("web-") || surface === "public-site-generator"),
  },
  {
    file: "translation-worklist-backend-and-content.csv",
    matches: (surfaces) => surfaces.some((surface) => surface.startsWith("backend-") || surface === "visible-seed-and-operations-review" || surface === "shared-contract-review"),
  },
  {
    file: "translation-worklist-store-and-communications.csv",
    matches: (surfaces) => surfaces.some((surface) => surface === "store-metadata" || surface === "beta-communications"),
  },
  {
    file: "translation-worklist-legacy-review.csv",
    matches: (surfaces) => surfaces.some((surface) => surface.startsWith("legacy-")),
  },
];
for (const worklist of surfaceWorklists) {
  writeCsv(
    path.join(outDir, worklist.file),
    reviewCatalog.filter((entry) => worklist.matches([entry.surface])),
  );
}
const backendTextFields = collectBackendTextFields();
writeCsv(path.join(outDir, "backend-text-field-register.csv"), backendTextFields);
writeCsv(
  path.join(outDir, "translation-scanned-files.csv"),
  [...new Set(scannedFiles)].sort().map((file) => ({ file })),
);

const countBy = (key) => rows.reduce((result, row) => {
  result[row[key]] = (result[row[key]] || 0) + 1;
  return result;
}, {});
const dispositionCounts = countBy("disposition");
const surfaceCounts = countBy("surface");
const namespaceCounts = countBy("namespace");
const uniqueCounts = catalog.reduce((result, row) => {
  result[row.final_disposition] = (result[row.final_disposition] || 0) + 1;
  return result;
}, {});
const contextCounts = contextCatalog.reduce((result, row) => {
  result[row.final_disposition] = (result[row.final_disposition] || 0) + 1;
  return result;
}, {});
const backendFieldCounts = backendTextFields.reduce((result, field) => {
  result[field.disposition] = (result[field.disposition] || 0) + 1;
  return result;
}, {});

const markdown = [
  "# KurdLove translation source inventory",
  "",
  `Generated ${new Date().toISOString()} by \`scripts/i18n-source-inventory.cjs\`.`,
  "",
  "This is a source inventory, not a finished translation catalog. `translate` is high confidence, `review` requires a human decision, and `exclude` remains in the occurrence file so technical text cannot disappear from the audit.",
  "",
  "## Totals",
  "",
  `- Files scanned: ${new Set(scannedFiles).size}`,
  `- Human-language occurrences: ${rows.length}`,
  `- Unique source texts: ${catalog.length}`,
  `- Occurrences marked translate: ${dispositionCounts.translate || 0}`,
  `- Occurrences marked review: ${dispositionCounts.review || 0}`,
  `- Occurrences marked exclude: ${dispositionCounts.exclude || 0}`,
  `- Unique texts marked translate: ${uniqueCounts.translate || 0}`,
  `- Unique texts marked review: ${uniqueCounts.review || 0}`,
  `- Unique texts marked exclude: ${uniqueCounts.exclude || 0}`,
  `- Context candidates marked translate: ${contextCounts.translate || 0}`,
  `- Context candidates marked review: ${contextCounts.review || 0}`,
  `- Context candidates marked exclude: ${contextCounts.exclude || 0}`,
  `- Context candidates requiring translation decision: ${(contextCounts.translate || 0) + (contextCounts.review || 0)}`,
  `- Backend text/JSON fields registered: ${backendTextFields.length}`,
  "",
  "## By surface",
  "",
  "| Surface | Occurrences |",
  "| --- | ---: |",
  ...Object.entries(surfaceCounts).sort(([a], [b]) => compareText(a, b)).map(([name, count]) => `| ${name} | ${count} |`),
  "",
  "## By suggested namespace",
  "",
  "| Namespace | Occurrences |",
  "| --- | ---: |",
  ...Object.entries(namespaceCounts).sort(([a], [b]) => compareText(a, b)).map(([name, count]) => `| ${name} | ${count} |`),
  "",
  "## Backend text fields by disposition",
  "",
  "| Disposition | Fields |",
  "| --- | ---: |",
  ...Object.entries(backendFieldCounts).sort(([a], [b]) => compareText(a, b)).map(([name, count]) => `| ${name} | ${count} |`),
  "",
  "## Required human pass",
  "",
  "1. Review every row in `translation-review-worklist.csv`; this list is context-based so identical English text on different surfaces is not silently merged.",
  "2. Confirm every row in `translation-exclusion-review.csv`, especially safety-critical, legal, auth, payment and notification surfaces.",
  "3. Keep or merge identical English text only after placeholder, grammar, tone and screen-context review.",
  "4. Merge duplicate occurrences only after placeholder and context review.",
  "5. Add database rows and provider templates that are not present in Git before declaring the catalog complete.",
  "6. Re-run this inventory and require zero unreviewed rows before implementation closes.",
  "",
  "## Separately governed datasets",
  "",
  "These files are deliberately not converted into translation keys. Place names require original-name preservation plus a CLDR/GeoNames-style localized-name source:",
  "",
  ...separatelyGovernedDatasets.map((file) => `- \`${file}\``),
  "",
].join("\n");
fs.writeFileSync(path.join(outDir, "translation-source-inventory-summary.md"), markdown, "utf8");

console.log(JSON.stringify({
  filesScanned: new Set(scannedFiles).size,
  occurrences: rows.length,
  uniqueTexts: catalog.length,
  contextCandidates: contextCatalog.length,
  occurrenceDispositions: dispositionCounts,
  uniqueDispositions: uniqueCounts,
  contextDispositions: contextCounts,
}, null, 2));
