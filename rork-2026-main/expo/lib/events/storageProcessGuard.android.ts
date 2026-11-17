import { requireOptionalNativeModule } from "expo";
import Constants, { ExecutionEnvironment } from "expo-constants";

type ProcessGuard = { policyVersion: number; isReady: () => boolean };

export function assertStorageProcessReady(): void {
  const guard = requireOptionalNativeModule<ProcessGuard>("KurdLoveStorageProcessGuard");
  // Expo Go cannot recover old locks and retains the conservative directory
  // protocol. A standalone binary must include its native process guard.
  if (guard === null && Constants.executionEnvironment === ExecutionEnvironment.StoreClient) return;
  if (!guard || guard.policyVersion !== 1 || typeof guard.isReady !== "function" || guard.isReady() !== true) {
    throw new Error("Storage process is not ready");
  }
}
