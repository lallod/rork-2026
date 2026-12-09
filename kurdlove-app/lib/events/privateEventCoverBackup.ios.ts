import { requireOptionalNativeModule } from "expo";
import { Directory, Paths } from "expo-file-system";

type BackupModule = {
  policyVersion: number;
  prepareDirectory(owner: string): boolean;
  protectFile(owner: string, name: string): boolean;
};

const failure = () => new Error("Could not save cover");
const ownerPattern = /^[a-f0-9]{64}$/;
const filePattern = /^(?:[a-f0-9]{64}\.jpg|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.part)$/;

function parts(uri: string, file: boolean): string[] {
  const root = new Directory(Paths.document, "kurdlove-event-covers-v1").uri.replace(/\/+$/, "") + "/";
  if (!uri.startsWith(root) || /[\r\n]/.test(uri)) throw failure();
  const result = uri.slice(root.length).split("/");
  if (result.length !== (file ? 2 : 1) || !ownerPattern.test(result[0]) || (file && !filePattern.test(result[1]))) throw failure();
  return result;
}

function nativeModule(): BackupModule {
  const module = requireOptionalNativeModule<BackupModule>("KurdLovePrivateDeviceBackup");
  // Expo Go/older binaries cannot attest this policy. Do not fall back to an unprotected save.
  if (!module || module.policyVersion !== 1) throw failure();
  return module;
}

export function preparePrivateEventCoverDirectory(uri: string): void {
  try {
    const [owner] = parts(uri.replace(/\/+$/, ""), false);
    if (nativeModule().prepareDirectory(owner) !== true) throw failure();
  } catch { throw failure(); }
}

export function protectPrivateEventCoverFile(uri: string): void {
  try {
    const [owner, name] = parts(uri, true);
    if (nativeModule().protectFile(owner, name) !== true) throw failure();
  } catch { throw failure(); }
}
