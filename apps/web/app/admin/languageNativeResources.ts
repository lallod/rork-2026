import catalog from "./language-catalog.generated.json";
import mapping from "./language-export.generated.json";
import source from "./language-source.generated.json";
import appConfig from "../../../../rork-2026-main/expo/app.json";
import type { WorkbookReview } from "./languageImportTypes";

export const NATIVE_PERMISSION_FORMAT = "kurdlove.native-permission-review.v1";
export const NATIVE_PERMISSION_KEYS = {
  "native.expo-image-picker.photosPermission": "NSPhotoLibraryUsageDescription",
  "native.expo-image-picker.cameraPermission": "NSCameraUsageDescription",
  "native.expo-location.locationWhenInUsePermission": "NSLocationWhenInUseUsageDescription",
  "native.expo-audio.microphonePermission": "NSMicrophoneUsageDescription",
} as const;
const configFile = "rork-2026-main/expo/app.json";
const hex = /^[a-f0-9]{64}$/;
const encoder = new TextEncoder();
const digest = async (value: string) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value))),
  byte => byte.toString(16).padStart(2, "0")).join("");

function permissionText(value: string) {
  if (typeof value !== "string" || !value.trim() || value.length > 32767 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\ufffe\uffff]/.test(value)) {
    throw new Error("Invalid native permission text.");
  }
  for (let index = 0; index < value.length; index++) {
    const unit = value.charCodeAt(index);
    if (unit >= 0xd800 && unit <= 0xdbff) {
      const next = value.charCodeAt(++index);
      if (!(next >= 0xdc00 && next <= 0xdfff)) throw new Error("Invalid native permission Unicode.");
    } else if (unit >= 0xdc00 && unit <= 0xdfff) throw new Error("Invalid native permission Unicode.");
  }
  return value;
}

// Escape values, never keys. The installed Expo writer interpolates values without escaping.
export function nativeStringsValue(value: string) {
  return permissionText(value).replace(/\\/g, "\\\\").replace(/"/g, '\\"')
    .replace(/\r/g, "\\r").replace(/\n/g, "\\n").replace(/\t/g, "\\t");
}

export function hasNativePermissionChanges(review: WorkbookReview) {
  return review.valid && review.changes.some(change => change.sheet === "Resources" && change.field === "Proposed translation"
    && mapping.resources.some(row => row.id === change.id && Object.hasOwn(NATIVE_PERMISSION_KEYS, row.key)));
}

export async function createNativePermissionReview(review: WorkbookReview) {
  if (!hasNativePermissionChanges(review) || review.issueCount !== 0 || review.issues.length !== 0 || !hex.test(review.fingerprint)) {
    throw new Error("A valid workbook with native permission changes is required.");
  }
  const language = catalog.languages.find(row => row.code === review.locale);
  if (!language || !["en", "ckb"].includes(language.code) || !["en-US", "ckb-IQ"].includes(language.locale) || mapping.catalogHash !== catalog.sourceHash
    || catalog.sourceAppVersion !== appConfig.expo.version) throw new Error("Native source or locale mismatch.");
  const fingerprint = review.fingerprint;
  // Snapshot mutable input before hashing; this is a local proposal, never an approval receipt.
  const changes = review.changes.map(change => ({ ...change }));
  const selected = changes.filter(change => change.sheet === "Resources" && change.field === "Proposed translation"
    && mapping.resources.some(row => row.id === change.id && Object.hasOwn(NATIVE_PERMISSION_KEYS, row.key)));
  if (new Set(selected.map(change => change.id)).size !== selected.length) throw new Error("Duplicate native proposal.");
  const resources: Array<{ id: string; key: string; iosKey: string; sourceHash: string; source: string; text: string; origin: string }> = [];
  for (const [key, iosKey] of Object.entries(NATIVE_PERMISSION_KEYS)) {
    const rows = mapping.resources.filter(row => row.key === key);
    if (rows.length !== 1) throw new Error("Native resource mapping mismatch.");
    const row = rows[0];
    const [, plugin, property] = key.split(".");
    const plugins = appConfig.expo.plugins.filter(item => Array.isArray(item) && item[0] === plugin);
    const options = plugins[0]?.[1] as Record<string, unknown> | undefined;
    if (plugins.length !== 1 || options?.[property] !== row.source || row.file !== configFile
      || row.delivery !== "native-build-required" || await digest(row.source) !== row.sourceHash) {
      throw new Error("Native permission source has changed. Refresh its resource mapping first.");
    }
    const baseline = language.code === "ckb" ? row.translation : row.source;
    const change = selected.find(value => value.id === row.id);
    if (change && (change.source !== row.source || change.before !== baseline || !change.reviewOnly || change.after === baseline)) {
      throw new Error("Native proposal does not match the checked source.");
    }
    resources.push({ id: row.id, key, iosKey, sourceHash: row.sourceHash, source: permissionText(row.source),
      text: permissionText(change ? change.after : baseline), origin: change ? "workbook-proposal" : "existing-review-draft" });
  }
  const strings = (target: boolean) => resources.map(row => `${row.iosKey} = "${nativeStringsValue(target ? row.text : row.source)}";`).join("\n");
  const files = [{ name: `${language.code}.lproj/InfoPlist.strings`, content: strings(true) }];
  if (language.code !== "en") files.push({ name: "en.lproj/InfoPlist.strings", content: strings(false) });
  const artifacts = [];
  for (const file of files) artifacts.push({ name: file.name, bytes: encoder.encode(file.content).byteLength, sha256: await digest(file.content) });
  const manifest = {
    format: NATIVE_PERMISSION_FORMAT, status: "review-only-not-installed", locale: language.locale, iosLanguage: language.code, direction: language.direction,
    sourceAppVersion: appConfig.expo.version, proposalFingerprint: fingerprint, catalogHash: catalog.sourceHash,
    mappingHash: mapping.sourceHash, currentSourceHash: source.sourceHash,
    permissionSourceHash: await digest(JSON.stringify(resources.map(({ key, iosKey, sourceHash }) => ({ key, iosKey, sourceHash })))),
    approval: "not-granted", activation: "not-requested", buildRequired: true,
    android: "System permission dialog wording is controlled by Android; no Android resources are generated.",
    delivery: "iOS review artifacts only. Build integration, human review and device/OS locale acceptance are still required. No OTA or Expo Go activation.",
    fallback: language.code === "en" ? "The source app Info.plist remains unchanged." : "English source strings are included unchanged; OS fallback must be verified in a native build.",
    excludedChanges: changes.length - selected.length,
    resources: resources.map(({ source: _source, text: _text, ...row }) => row), artifacts,
  };
  return { manifest, files, filename: `kurdlove-ios-permissions-${language.code}-${fingerprint.slice(0, 12)}-review.zip` };
}

export async function nativePermissionReviewZip(review: WorkbookReview) {
  const result = await createNativePermissionReview(review);
  const { ZipWriter, BlobWriter, TextReader } = await import("@zip.js/zip.js");
  const writer = new ZipWriter(new BlobWriter("application/zip"), { useWebWorkers: false, level: 0 });
  for (const file of [...result.files, { name: "review-manifest.json", content: JSON.stringify(result.manifest, null, 2) + "\n" }]) {
    await writer.add(file.name, new TextReader(file.content));
  }
  return { blob: await writer.close(), filename: result.filename };
}
