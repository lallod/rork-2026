const fs = require("node:fs");
const path = require("node:path");

const APP_DIRECTORY = "kurdlove-app";
const LEGACY_DIRECTORY = "rork-2026-main/expo";

function inspect(root) {
  const repository = fs.realpathSync(root);
  const app = path.join(repository, APP_DIRECTORY);
  const parent = path.join(repository, "rork-2026-main");
  const legacy = path.join(repository, LEGACY_DIRECTORY);
  const appStat = fs.lstatSync(app);
  if (!appStat.isDirectory() || appStat.isSymbolicLink()) {
    throw new Error("The canonical app must be a real directory inside this checkout.");
  }
  const appPackage = JSON.parse(fs.readFileSync(path.join(app, "package.json"), "utf8"));
  if (appPackage.main !== "expo-router/entry") {
    throw new Error("The canonical directory is not the expected Expo application.");
  }
  let parentStat;
  try { parentStat = fs.lstatSync(parent); } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  if (parentStat && (!parentStat.isDirectory() || parentStat.isSymbolicLink())) {
    throw new Error("Refusing a linked or non-directory compatibility parent.");
  }
  let legacyStat;
  try { legacyStat = fs.lstatSync(legacy); } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  if (legacyStat) {
    if (!legacyStat.isSymbolicLink()) {
      throw new Error("The old app path contains real files. Preserve them and migrate explicitly; nothing was replaced.");
    }
    let target;
    try { target = fs.realpathSync(legacy); } catch {
      throw new Error("The old app link is broken. Refusing to replace it automatically.");
    }
    if (target !== fs.realpathSync(app)) {
      throw new Error("The old app link points somewhere else. Nothing was replaced.");
    }
  }
  return { repository, app, parent, legacy, exists: Boolean(legacyStat) };
}

function prepare(root = path.resolve(__dirname, ".."), mode = "ensure") {
  if (!["ensure", "check", "remove"].includes(mode)) throw new Error("Unknown app-path operation.");
  const state = inspect(root);
  if (mode === "check" && !state.exists) {
    throw new Error("Run node scripts/rork-app-path.cjs once to prepare the compatibility path.");
  }
  if (mode === "remove") {
    if (state.exists) {
      // inspect() proved this is a link to this checkout's real app. Never recurse.
      if (process.platform === "win32") fs.rmdirSync(state.legacy);
      else fs.unlinkSync(state.legacy);
    }
    return { status: "removed", canonical: APP_DIRECTORY, compatibility: LEGACY_DIRECTORY };
  }
  if (!state.exists) {
    fs.mkdirSync(state.parent, { recursive: true });
    // Junctions need no Windows Developer Mode; POSIX uses a relative symlink.
    const target = process.platform === "win32" ? state.app : path.relative(state.parent, state.app);
    fs.symlinkSync(target, state.legacy, process.platform === "win32" ? "junction" : "dir");
    inspect(root);
  }
  return { status: state.exists ? "verified" : "created", canonical: APP_DIRECTORY, compatibility: LEGACY_DIRECTORY };
}

if (require.main === module) {
  const arg = process.argv[2];
  if (process.argv.length > 3 || (arg && !["--check", "--remove"].includes(arg))) {
    console.error("Usage: node scripts/rork-app-path.cjs [--check|--remove]");
    process.exitCode = 1;
  } else {
    try { console.log(JSON.stringify(prepare(undefined, arg ? arg.slice(2) : "ensure"))); }
    catch (error) { console.error(error.message); process.exitCode = 1; }
  }
}

module.exports = { prepare, APP_DIRECTORY, LEGACY_DIRECTORY };
