const ts = require('typescript');

function expectedArtifactProject(env) {
  const explicit = env.ARTIFACT_EXPECTED_PROJECT_REF;
  if (explicit !== undefined) {
    if (!/^[a-z0-9]{20}$/u.test(explicit)) throw new Error('Invalid expected artifact project');
    return explicit;
  }
  const match = /^https:\/\/([a-z0-9]{20})\.supabase\.co\/?$/u.exec(env.EXPO_PUBLIC_SUPABASE_URL || '');
  if (!match) throw new Error('The app build target must be configured');
  return match[1];
}

function decodedStrings(source, extension) {
  const values = new Set([source]);
  if (extension === '.js') {
    const tree = ts.createSourceFile('artifact.js', source, ts.ScriptTarget.Latest, false, ts.ScriptKind.JS);
    if (tree.parseDiagnostics.length) throw new Error('JavaScript artifact could not be parsed');
    const stack = [tree];
    while (stack.length) {
      const node = stack.pop();
      if (ts.isStringLiteralLike(node)) values.add(node.text);
      ts.forEachChild(node, (child) => { stack.push(child); });
    }
  } else if (['.json', '.map', '.webmanifest'].includes(extension)) {
    const stack = [JSON.parse(source)];
    while (stack.length) {
      const value = stack.pop();
      if (typeof value === 'string') values.add(value);
      else if (value && typeof value === 'object') stack.push(...Object.values(value));
    }
  }
  return values;
}

function projectSecrets(env) {
  const namePattern = /(?:SERVICE_ROLE_KEY|JWT_SECRET|DATABASE_URL|CLIENT_SECRET|PRIVATE_KEY|(?:^|_)PASSWORD|SENTRY_AUTH_TOKEN|SUPABASE_ACCESS_TOKEN|STRIPE_SECRET_KEY|RESEND_API_KEY)$/u;
  return Object.entries(env).filter(([name, value]) => namePattern.test(name) && typeof value === 'string'
    && value.length >= 12 && !/^(?:<|your[-_]|replace[-_]|example[-_])/iu.test(value)).map(([, value]) => value);
}

function scanArtifact(source, extension, { projectRef, knownSecrets = [] } = {}) {
  const findings = new Set();
  const publicSupabaseRefs = new Set();
  let matchingSupabaseOrigin = false;
  const patterns = [
    ['private-key-block', /-----BEGIN (?:RSA |OPENSSH |EC |DSA |)PRIVATE KEY-----/u],
    ['supabase-secret-key', /\bsb_secret_[A-Za-z0-9_-]{16,}/u],
    ['supabase-management-token', /\bsbp_[A-Za-z0-9]{20,}/u],
    ['stripe-secret-key', /\b(?:sk|rk)_(?:test|live)_[A-Za-z0-9]{16,}/u],
    ['sentry-auth-token', /\bsntrys_[A-Za-z0-9_-]{20,}/u],
    ['github-access-token', /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})/u],
    ['database-credential-url', /\bpostgres(?:ql)?:\/\/[^\s"'<>]+:[^\s"'<>]+@/u],
  ];
  for (const value of decodedStrings(source, extension)) {
    for (const [kind, pattern] of patterns) if (pattern.test(value)) findings.add(kind);
    if (knownSecrets.some((secret) => value.includes(secret))) findings.add('known-project-secret');
    if (value === `https://${projectRef}.supabase.co`) matchingSupabaseOrigin = true;
    const tokens = value.match(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/gu) || [];
    for (const token of tokens) {
      let payload;
      try { payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8')); }
      catch { findings.add('unclassified-embedded-jwt'); continue; }
      if (payload.role === 'anon' && /^[a-z0-9]{20}$/u.test(payload.ref || '')) {
        publicSupabaseRefs.add(payload.ref);
        if (payload.ref !== projectRef) findings.add('unexpected-supabase-project');
      } else findings.add(payload.role === 'service_role' ? 'supabase-service-role-jwt' : 'embedded-session-or-unclassified-jwt');
    }
  }
  return { findings: [...findings].sort(), publicSupabaseKeyProjects: publicSupabaseRefs.size, matchingSupabaseOrigin };
}

module.exports = { decodedStrings, projectSecrets, scanArtifact, expectedArtifactProject };
