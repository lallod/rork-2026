function expectedEnvironmentRefs(config, env) {
  const refs = {};
  for (const [environment, key] of [['production', 'SUPABASE_PRODUCTION_PROJECT_REF'], ['preview', 'SUPABASE_PREVIEW_PROJECT_REF']]) {
    const url = config.build?.[environment]?.env?.EXPO_PUBLIC_SUPABASE_URL;
    const match = /^https:\/\/([a-z0-9]{20})\.supabase\.co\/?$/u.exec(url || '');
    const ref = env[key] ?? match?.[1];
    if (!/^[a-z0-9]{20}$/u.test(ref || '')) throw new Error(`Expected ${environment} project is missing or invalid`);
    refs[`${environment}ExpectedRef`] = ref;
  }
  return refs;
}

function evaluateEnvironmentPolicy({
  scans,
  productionExpectedRef,
  previewExpectedRef,
  expectedPublicSiteUrl,
  localProductionAnonKeyAvailable = false,
  remoteAnonKeysMatch = false,
}) {
  const failures = [];
  const scansByEnvironment = new Map(scans.map((scan) => [scan.environment, scan]));

  for (const environment of ['preview', 'production']) {
    const scan = scansByEnvironment.get(environment);
    if (!scan) {
      failures.push(`${environment}: environment was not scanned`);
      continue;
    }
    if (!scan.readable) {
      failures.push(`${environment}: remote environment could not be read`);
      continue;
    }

    const expectedRef = environment === 'production' ? productionExpectedRef : previewExpectedRef;
    if (!expectedRef) {
      failures.push(`${environment}: expected Supabase project ref is missing`);
    } else {
      if (scan.profileRef !== expectedRef) {
        failures.push(`${environment}: EAS build profile points to ${scan.profileRef || 'no project'}, expected ${expectedRef}`);
      }
      if (scan.remoteRef !== expectedRef) {
        failures.push(`${environment}: remote EAS environment points to ${scan.remoteRef || 'no project'}, expected ${expectedRef}`);
      }
      if (scan.anonKeyProjectRef && scan.anonKeyProjectRef !== expectedRef) {
        failures.push(`${environment}: remote Supabase public key belongs to a different project`);
      }
    }

    if (!scan.hasRemoteAnonKey) failures.push(`${environment}: remote Supabase public key is missing`);
    if (scan.profilePublicSiteUrl !== expectedPublicSiteUrl) {
      failures.push(`${environment}: EAS build profile public policy site URL is missing or does not match ${expectedPublicSiteUrl}`);
    }
    if (scan.remotePublicSiteUrl !== expectedPublicSiteUrl) {
      failures.push(`${environment}: remote EAS public policy site URL is missing or does not match ${expectedPublicSiteUrl}`);
    }
    if (scan.requiresBetaInvite) failures.push(`${environment}: public registration must not require a beta invite`);
    if (!scan.publicSignupApproved) failures.push(`${environment}: public signup approval must be enabled`);
  }

  const preview = scansByEnvironment.get('preview');
  const production = scansByEnvironment.get('production');
  const previewRef = preview?.readable ? preview.remoteRef : null;
  const productionRef = production?.readable ? production.remoteRef : null;
  if (previewExpectedRef && productionExpectedRef && previewExpectedRef === productionExpectedRef) {
    failures.push('preview and production build profiles must use different Supabase projects');
  }
  if (previewRef && productionRef && previewRef === productionRef) {
    failures.push('preview and production remote EAS environments must use different Supabase projects');
  }
  if (previewRef && productionRef && previewRef !== productionRef && remoteAnonKeysMatch) {
    failures.push('preview and production remote EAS environments must not share the same Supabase public key');
  }
  if (production?.readable && localProductionAnonKeyAvailable && !production.anonKeyMatchesLocal) {
    failures.push('production: remote Supabase public key does not match the locally selected production project key');
  }

  return failures;
}

module.exports = { evaluateEnvironmentPolicy, expectedEnvironmentRefs };
