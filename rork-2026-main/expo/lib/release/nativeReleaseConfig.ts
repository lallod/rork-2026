import type { NativeReleaseScope } from './nativeReleasePolicy';

export type NativeReleaseConfiguration = Readonly<{
  scope: NativeReleaseScope;
  policyUrl: string;
  allowedUpdateUrls: readonly string[];
}>;

// Remains disabled until a reviewed public policy source and distribution address are verified.
export const NATIVE_RELEASE_CONFIGURATION: NativeReleaseConfiguration | null = null;
