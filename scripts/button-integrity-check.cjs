const fs = require("node:fs");
const path = require("node:path");
const { linkedActionOffsets } = require("./lib/jsx-link-action.cjs");
const { buttonFacts } = require("./lib/jsx-button-facts.cjs");

const activeAppOnly = process.argv.includes("--active-app");
const roots = activeAppOnly
  ? ["rork-2026-main/expo"]
  : ["apps/mobile", "rork-2026-main/expo"];
const extensions = new Set([".ts", ".tsx"]);
const ignoredDirectories = new Set([".expo", ".next", ".next-admin-live", "dist", "node_modules"]);
const pressableTags = [
  "TouchableOpacity",
  "Pressable",
  "AnimatedPressable",
  "ActionPillButton",
  "CardSurface",
  "CreateSubmitBar",
  "DetailActionBar",
  "InlineComposerCard",
  "PillButton",
  "SegmentedTabs",
  "SelectionChip",
  "SelectionOptionCard",
  "SettingsActionCard",
];
const emptyActionPatterns = [
  /\bonPress\s*=\s*\{\s*undefined\s*\}/,
  /\bonPress\s*=\s*\{\s*(?:\([^)]*\)|[A-Za-z0-9_$]+)?\s*=>\s*(?:\{\s*\}|null|undefined)\s*\}/,
  /\bonLongPress\s*=\s*\{\s*undefined\s*\}/,
  /\bonLongPress\s*=\s*\{\s*(?:\([^)]*\)|[A-Za-z0-9_$]+)?\s*=>\s*(?:\{\s*\}|null|undefined)\s*\}/,
];
const optionalActionPatterns = [
  /\bonPress\s*=\s*\{[\s\S]*?\bon[A-Z][A-Za-z0-9_$]*\?\.\(/,
  /\bonLongPress\s*=\s*\{[\s\S]*?\bon[A-Z][A-Za-z0-9_$]*\?\.\(/,
];
const emptyLabelPatterns = [
  /\baccessibilityLabel\s*=\s*\{\s*["']\s*["']\s*\}/,
  /\baccessibilityLabel\s*=\s*["']\s*["']/,
  /\blabel\s*=\s*\{\s*["']\s*["']\s*\}/,
  /\blabel\s*=\s*["']\s*["']/,
];
const disabledStateRequiredTags = new Set(["TouchableOpacity", "Pressable", "AnimatedPressable"]);

function walk(directory, files = []) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (ignoredDirectories.has(entry.name)) {
      continue;
    }

    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      walk(fullPath, files);
    } else if (extensions.has(path.extname(entry.name))) {
      files.push(fullPath);
    }
  }
  return files;
}

function lineNumberForIndex(source, index) {
  return source.slice(0, index).split(/\r?\n/).length;
}

function findOpeningTagEnd(source, start) {
  let quote = null;
  let braceDepth = 0;

  for (let index = start; index < source.length; index += 1) {
    const char = source[index];
    const previous = source[index - 1];

    if (quote) {
      if (char === quote && previous !== "\\") {
        quote = null;
      }
      continue;
    }

    if (char === "\"" || char === "'" || char === "`") {
      quote = char;
      continue;
    }

    if (char === "{") {
      braceDepth += 1;
      continue;
    }

    if (char === "}") {
      braceDepth = Math.max(0, braceDepth - 1);
      continue;
    }

    if (char === ">" && braceDepth === 0) {
      return index;
    }
  }

  return -1;
}

function hasAction(openingTag, tag) {
  if (tag === "CardSurface") {
    return !/\bonPress\s*=/.test(openingTag) || /\baccessibilityLabel\s*=/.test(openingTag);
  }

  if (tag === "InlineComposerCard") {
    return /\bonSubmit\s*=/.test(openingTag) && /\bonChangeText\s*=/.test(openingTag);
  }

  if (tag === "DetailActionBar") {
    return /\bitems\s*=/.test(openingTag) && /\bonPress\s*:/.test(openingTag);
  }

  if (tag === "SegmentedTabs") {
    return /\bonChange\s*=/.test(openingTag);
  }

  return /\bonPress\s*=/.test(openingTag)
    || /\bhref\s*=/.test(openingTag)
    || /\bonLongPress\s*=/.test(openingTag);
}

function isIntentionallyDisabled(openingTag) {
  return /\bdisabled\s*=\s*\{?\s*true\s*\}?/.test(openingTag)
    || /\baccessibilityRole\s*=\s*["']none["']/.test(openingTag);
}

function hasEmptyAction(openingTag) {
  return emptyActionPatterns.some((pattern) => pattern.test(openingTag));
}

function hasOptionalAction(openingTag) {
  return optionalActionPatterns.some((pattern) => pattern.test(openingTag));
}

function hasEmptyLabel(openingTag) {
  return emptyLabelPatterns.some((pattern) => pattern.test(openingTag));
}

function hasDisabledWithoutState(openingTag, tag) {
  return disabledStateRequiredTags.has(tag)
    && /\bdisabled\s*=/.test(openingTag)
    && !/\baccessibilityState\s*=/.test(openingTag)
    && !/\baria-disabled\s*=/.test(openingTag);
}

const failures = [];

for (const root of roots) {
  if (!fs.existsSync(root)) {
    continue;
  }

  for (const file of walk(root)) {
    const source = fs.readFileSync(file, "utf8");
    const linkedActions = source.includes("asChild") ? linkedActionOffsets(source, file) : new Set();
    const facts = buttonFacts(source, file, root);

    for (const tag of pressableTags) {
      const matcher = new RegExp(`<${tag}\\b`, "g");
      let match;

      while ((match = matcher.exec(source))) {
        const tagEnd = findOpeningTagEnd(source, match.index);
        if (tagEnd === -1) {
          continue;
        }

        const openingTag = source.slice(match.index, tagEnd + 1);
        const actual = facts.get(match.index);
        if (hasEmptyAction(openingTag)) {
          failures.push({
            file,
            line: lineNumberForIndex(source, match.index),
            tag,
            preview: `Empty action: ${openingTag.replace(/\s+/g, " ").slice(0, 160)}`,
          });
          continue;
        }

        if (hasOptionalAction(openingTag) && !actual?.guaranteedAction) {
          failures.push({
            file,
            line: lineNumberForIndex(source, match.index),
            tag,
            preview: `Optional action callback: ${openingTag.replace(/\s+/g, " ").slice(0, 160)}`,
          });
          continue;
        }

        if (hasEmptyLabel(openingTag)) {
          failures.push({
            file,
            line: lineNumberForIndex(source, match.index),
            tag,
            preview: `Empty button label: ${openingTag.replace(/\s+/g, " ").slice(0, 160)}`,
          });
          continue;
        }

        if (hasDisabledWithoutState(openingTag, tag) && !actual?.disabledStateFromRuntime) {
          failures.push({
            file,
            line: lineNumberForIndex(source, match.index),
            tag,
            preview: `Disabled button missing accessibility state: ${openingTag.replace(/\s+/g, " ").slice(0, 160)}`,
          });
          continue;
        }

        if (hasAction(openingTag, tag) || linkedActions.has(match.index) || actual?.alwaysDisabled || isIntentionallyDisabled(openingTag)) {
          continue;
        }

        failures.push({
          file,
          line: lineNumberForIndex(source, match.index),
          tag,
          preview: openingTag.replace(/\s+/g, " ").slice(0, 180),
        });
      }
    }
  }
}

if (failures.length > 0) {
  console.error("Button integrity check failed: pressable UI without onPress/href.");
  for (const failure of failures) {
    console.error(`${failure.file}:${failure.line} <${failure.tag}> ${failure.preview}`);
  }
  process.exit(1);
}

console.log(`Button integrity check passed: ${pressableTags.length} pressable component types checked.`);
