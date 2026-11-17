const secretPatterns = [
  { name: 'Stripe key', pattern: /\b(?:sk|pk)_(?:live|test)_[0-9A-Za-z]{16,}\b/g },
  { name: 'Private key block', pattern: /-----BEGIN (?:RSA |OPENSSH |EC |DSA |)PRIVATE KEY-----/g },
  { name: 'Hardcoded JWT_SECRET assignment', pattern: /\bJWT_SECRET\s*=\s*["'][^"']{12,}["']/g },
  { name: 'Hardcoded DATABASE_URL assignment', pattern: /\bDATABASE_URL\s*=\s*["']postgres(?:ql)?:\/\/[^"']+["']/g },
];
const firebaseApiKeyPattern = { name: 'Firebase API key', pattern: /\bAIza[0-9A-Za-z_-]{20,}\b/g };
const tokenStoragePattern = /["'](?:kurdlove-api-token|kurdlove\.authToken)["']/g;

function scanSource(source, {
  allowedFirebaseClientConfig = false,
  allowedTokenStorage = false,
  ignoredTemporaryFile = false,
} = {}) {
  const findings = [];
  const patterns = [...secretPatterns];
  if (!allowedFirebaseClientConfig) {
    patterns.push(firebaseApiKeyPattern);
  }
  if (!allowedTokenStorage && !ignoredTemporaryFile) {
    patterns.push({ name: 'Direct auth token storage key access', pattern: tokenStoragePattern });
  }
  for (const { name, pattern } of patterns) {
    pattern.lastIndex = 0;
    let match;
    while ((match = pattern.exec(source))) {
      findings.push({ name, line: source.slice(0, match.index).split(/\r?\n/u).length });
    }
  }
  return findings;
}

module.exports = { scanSource };
