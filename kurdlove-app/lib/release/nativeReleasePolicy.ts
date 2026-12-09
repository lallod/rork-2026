export type NativePlatform = 'android' | 'ios';
export type NativeReleaseScope = Readonly<{
  platform: NativePlatform;
  applicationId: string;
  environment: 'preview' | 'production';
  projectId: string;
  backendOrigin: string;
}>;
export type NativeVersion = Readonly<{ version: string; build: string }>;
export type NativeReleaseContext = Readonly<{
  scope: NativeReleaseScope;
  installed: NativeVersion;
  nowMs: number;
  lastAcceptedRevision: number;
  // Supplied by the build's trusted configuration, never by the policy response.
  allowedUpdateUrls: readonly string[];
}>;
export type NativeReleaseDecision =
  | Readonly<{ status: 'unavailable'; reason: 'context' | 'schema' | 'scope' | 'freshness' | 'revision' | 'versions' | 'destination' }>
  | Readonly<{ status: 'disabled' | 'current'; revision: number }>
  | Readonly<{ status: 'update-available' | 'update-required'; revision: number; target: NativeVersion; updateUrl: string }>;

type NumericVersion = readonly number[];
type RecordValue = Record<string, unknown>;
const MAX_POLICY_LIFETIME_MS = 24 * 60 * 60 * 1000;
const SCOPE_KEYS = ['platform', 'applicationId', 'environment', 'projectId', 'backendOrigin'];
const POLICY_KEYS = ['schemaVersion', 'revision', 'issuedAt', 'expiresAt', 'scope', 'mode', 'minimum', 'latest', 'updateUrl'];

function record(value: unknown): value is RecordValue {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function exactKeys(value: RecordValue, keys: readonly string[]): boolean {
  return Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

function positiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function numericParts(value: unknown, min: number, max: number): NumericVersion | null {
  if (typeof value !== 'string' || value.length > 48 || value.trim() !== value
      || !/^(0|[1-9]\d*)(\.(0|[1-9]\d*))*$/.test(value)) return null;
  const parts = value.split('.').map(Number);
  return parts.length >= min && parts.length <= max && parts.every(Number.isSafeInteger) ? parts : null;
}

function version(value: unknown, platform: NativePlatform): value is NativeVersion {
  if (!record(value) || !exactKeys(value, ['version', 'build'])) return false;
  const marketing = numericParts(value.version, 3, 3);
  const build = numericParts(value.build, 1, platform === 'android' ? 1 : 3);
  return marketing !== null && build !== null && build[0] > 0
    && (platform !== 'android' || build[0] <= 2100000000);
}

function compareParts(left: string, right: string): number {
  const a = left.split('.').map(Number);
  const b = right.split('.').map(Number);
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
    const delta = (a[index] ?? 0) - (b[index] ?? 0);
    if (delta !== 0) return Math.sign(delta);
  }
  return 0;
}

function meetsMinimum(value: NativeVersion, minimum: NativeVersion, platform: NativePlatform): boolean {
  const marketingOrder = compareParts(value.version, minimum.version);
  // Android versionCode is monotonic across marketing versions; iOS builds may restart per version.
  return platform === 'android'
    ? marketingOrder >= 0 && compareParts(value.build, minimum.build) >= 0
    : marketingOrder > 0 || (marketingOrder === 0 && compareParts(value.build, minimum.build) >= 0);
}

function isUpgrade(target: NativeVersion, installed: NativeVersion, platform: NativePlatform): boolean {
  const marketingOrder = compareParts(target.version, installed.version);
  const buildOrder = compareParts(target.build, installed.build);
  return platform === 'android'
    ? marketingOrder >= 0 && buildOrder > 0
    : marketingOrder > 0 || (marketingOrder === 0 && buildOrder > 0);
}

function httpsUrl(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 2048) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' && !parsed.username && !parsed.password && !parsed.hash
      && parsed.href === value;
  } catch {
    return false;
  }
}

function validScope(value: unknown): value is NativeReleaseScope {
  if (!record(value) || !exactKeys(value, SCOPE_KEYS)) return false;
  if (value.platform !== 'android' && value.platform !== 'ios') return false;
  if (value.environment !== 'preview' && value.environment !== 'production') return false;
  if (typeof value.applicationId !== 'string' || value.applicationId.length > 255
      || !/^[A-Za-z][A-Za-z0-9_-]*(\.[A-Za-z][A-Za-z0-9_-]*)+$/.test(value.applicationId)) return false;
  if (typeof value.projectId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value.projectId)) return false;
  return typeof value.backendOrigin === 'string' && httpsUrl(`${value.backendOrigin}/`)
    && new URL(`${value.backendOrigin}/`).origin === value.backendOrigin;
}

function timestamp(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) && new Date(ms).toISOString() === value ? ms : null;
}

export function isNativeReleaseContext(context: unknown): context is NativeReleaseContext {
  return record(context) && validScope(context.scope) && version(context.installed, context.scope.platform)
    && typeof context.nowMs === 'number' && Number.isSafeInteger(context.nowMs) && context.nowMs > 0
    && typeof context.lastAcceptedRevision === 'number' && Number.isSafeInteger(context.lastAcceptedRevision) && context.lastAcceptedRevision >= 0
    && Array.isArray(context.allowedUpdateUrls) && context.allowedUpdateUrls.every(httpsUrl);
}

/** Pure UX policy, not server authorization. Unavailable policy cannot block or redirect. */
export function evaluateNativeReleasePolicy(raw: unknown, context: NativeReleaseContext): NativeReleaseDecision {
  const unavailable = (reason: Extract<NativeReleaseDecision, { status: 'unavailable' }>['reason']): NativeReleaseDecision => ({ status: 'unavailable', reason });
  if (!isNativeReleaseContext(context)) return unavailable('context');
  if (!record(raw) || !exactKeys(raw, POLICY_KEYS) || raw.schemaVersion !== 1 || !positiveInteger(raw.revision)
      || typeof raw.mode !== 'string' || !['disabled', 'advisory', 'required'].includes(raw.mode)) return unavailable('schema');
  const policyScope = raw.scope;
  if (!validScope(policyScope) || !SCOPE_KEYS.every(key => policyScope[key as keyof NativeReleaseScope] === context.scope[key as keyof NativeReleaseScope])) return unavailable('scope');
  const issuedAt = timestamp(raw.issuedAt);
  const expiresAt = timestamp(raw.expiresAt);
  if (issuedAt === null || expiresAt === null || issuedAt > context.nowMs || expiresAt <= context.nowMs
      || expiresAt <= issuedAt || expiresAt - issuedAt > MAX_POLICY_LIFETIME_MS) return unavailable('freshness');
  if (raw.revision < context.lastAcceptedRevision) return unavailable('revision');
  if (raw.mode === 'disabled') {
    return raw.minimum === null && raw.latest === null && raw.updateUrl === null
      ? { status: 'disabled', revision: raw.revision } : unavailable('schema');
  }
  const platform = context.scope.platform;
  if (!version(raw.minimum, platform) || !version(raw.latest, platform)
      || !meetsMinimum(raw.latest, raw.minimum, platform)) return unavailable('versions');
  if (!httpsUrl(raw.updateUrl) || !context.allowedUpdateUrls.includes(raw.updateUrl)) return unavailable('destination');
  const belowMinimum = !meetsMinimum(context.installed, raw.minimum, platform);
  if (!isUpgrade(raw.latest, context.installed, platform)) {
    return belowMinimum ? unavailable('versions') : { status: 'current', revision: raw.revision };
  }
  return {
    status: belowMinimum && raw.mode === 'required' ? 'update-required' : 'update-available',
    revision: raw.revision,
    target: { version: raw.latest.version, build: raw.latest.build },
    updateUrl: raw.updateUrl,
  };
}
