#!/usr/bin/env node

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const EXPO_ROOT = path.join(ROOT, "rork-2026-main", "expo");
const SOURCE_ROOTS = ["app", "components", "contexts"];
const SKIP_FILES = new Set([
  path.join(EXPO_ROOT, "components", "LocalizedText.tsx"),
]);

const LOCALIZED_PRIMITIVES = new Map([
  ["Text", "LocalizedText as Text"],
  ["TextInput", "LocalizedTextInput as TextInput"],
  ["TouchableOpacity", "LocalizedTouchableOpacity as TouchableOpacity"],
  ["TouchableWithoutFeedback", "LocalizedTouchableWithoutFeedback as TouchableWithoutFeedback"],
  ["Pressable", "LocalizedPressable as Pressable"],
  ["Switch", "LocalizedSwitch as Switch"],
  ["ActivityIndicator", "LocalizedActivityIndicator as ActivityIndicator"],
  ["Image", "LocalizedImage as Image"],
  ["Alert", "LocalizedAlert as Alert"],
]);

function walk(directory) {
  if (!fs.existsSync(directory)) return [];
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) return walk(fullPath);
    return /\.tsx?$/.test(entry.name) ? [fullPath] : [];
  });
}

function localizeReactNativeImport(source) {
  let localized = false;
  const nextSource = source.replace(
    /import\s*\{([^}]*)\}\s*from\s*["']react-native["'];?/g,
    (statement, specifierSource) => {
      const specifiers = specifierSource
        .split(",")
        .map((value) => value.trim())
        .filter(Boolean);
      const localizedNames = specifiers.filter((value) => LOCALIZED_PRIMITIVES.has(value));
      if (localizedNames.length === 0) return statement;

      const kept = specifiers.filter((value) => !LOCALIZED_PRIMITIVES.has(value));
      const nativeImport = kept.length > 0
        ? `import { ${kept.join(", ")} } from "react-native";`
        : "";
      const localizedImports = localizedNames.map((value) => LOCALIZED_PRIMITIVES.get(value));
      localized = true;
      return `${nativeImport}${nativeImport ? "\n" : ""}import { ${localizedImports.join(", ")} } from "@/components/LocalizedText";`;
    },
  );
  return { source: nextSource, localized };
}

let changedFiles = 0;
for (const sourceRoot of SOURCE_ROOTS) {
  for (const file of walk(path.join(EXPO_ROOT, sourceRoot))) {
    if (SKIP_FILES.has(file)) continue;
    const original = fs.readFileSync(file, "utf8");
    const result = localizeReactNativeImport(original);
    if (!result.localized || result.source === original) continue;
    fs.writeFileSync(file, result.source, "utf8");
    changedFiles += 1;
  }
}

console.log(`Localized React Native text primitives in ${changedFiles} files.`);
