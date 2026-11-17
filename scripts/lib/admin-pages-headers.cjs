const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { parse } = require('parse5');
const { expectedArtifactProject } = require('./artifact-secret-policy.cjs');

const baselineCsp = "object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; script-src-attr 'none'; upgrade-insecure-requests";
const baselineHeaders = {
  'Content-Security-Policy': baselineCsp,
  'Strict-Transport-Security': 'max-age=31536000',
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
  'X-Robots-Tag': 'noindex, nofollow',
};

function inlineScriptHashes(html) {
  const hashes = new Set();
  function visit(node) {
    for (const attribute of node.attrs || []) {
      if (/^on/i.test(attribute.name) || /^\s*javascript:/i.test(attribute.value)) {
        throw new Error('Admin export contains an inline handler or javascript URL');
      }
    }
    if (node.tagName === 'script') {
      const source = node.attrs.find(attribute => attribute.name === 'src');
      if (source) {
        if (!source.value.startsWith('/') || source.value.startsWith('//') || /[\\\s]/.test(source.value)) {
          throw new Error('Admin export scripts must use same-origin root-relative URLs');
        }
      } else {
        // Hash the browser's script text, including HTML's CR/LF normalization.
        const text = (node.childNodes || []).map(child => child.value || '').join('');
        if (text.trim()) hashes.add(`'sha256-${createHash('sha256').update(text).digest('base64')}'`);
      }
    }
    for (const child of node.childNodes || []) visit(child);
  }
  visit(parse(html));
  return [...hashes].sort();
}

function connectSources(env) {
  const project = expectedArtifactProject({ EXPO_PUBLIC_SUPABASE_URL: env.NEXT_PUBLIC_SUPABASE_URL });
  const sources = ["'self'", `https://${project}.supabase.co`, `wss://${project}.supabase.co`];
  if (env.NEXT_PUBLIC_SENTRY_DSN?.trim()) {
    const dsn = new URL(env.NEXT_PUBLIC_SENTRY_DSN);
    if (dsn.protocol !== 'https:' || dsn.port || dsn.password) throw new Error('Admin monitoring requires a valid HTTPS DSN');
    sources.push(dsn.origin);
  }
  return [...new Set(sources)];
}

function pagePolicy(hashes, sources) {
  return [
    "default-src 'none'",
    `script-src 'self' ${hashes.join(' ')}`.trim(),
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' https: data: blob:",
    "media-src 'self' https: blob:",
    "font-src 'self'",
    `connect-src ${sources.join(' ')}`,
    "worker-src 'self'",
    "manifest-src 'self'",
    baselineCsp,
  ].join('; ');
}

function routeAliases(file) {
  const url = '/' + file.split(path.sep).join('/');
  if (url === '/index.html') return ['/', '/index.html'];
  if (url.endsWith('/index.html')) {
    const directory = url.slice(0, -'/index.html'.length);
    return [directory, directory + '/', url];
  }
  return [url.slice(0, -'.html'.length), url];
}

function createHeaders(directory, env) {
  const sources = connectSources(env);
  const rules = [{ path: '/*', headers: baselineHeaders }];
  const routes = new Map();
  const files = fs.readdirSync(directory, { recursive: true, withFileTypes: true });
  for (const entry of files) {
    if (entry.isSymbolicLink()) throw new Error('Admin header generation rejects symbolic links');
    if (!entry.isFile() || !entry.name.endsWith('.html')) continue;
    const absolute = path.join(entry.parentPath || entry.path, entry.name);
    const relative = path.relative(directory, absolute);
    if (!/^[a-zA-Z0-9_./\\-]+$/.test(relative)) throw new Error('Unsupported admin export route');
    const hashes = inlineScriptHashes(fs.readFileSync(absolute, 'utf8'));
    const policy = pagePolicy(hashes, sources);
    for (const route of routeAliases(relative)) {
      const previous = routes.get(route);
      if (previous && previous.policy !== policy) throw new Error('Conflicting admin route policies');
      routes.set(route, { policy, inlineScripts: hashes.length });
    }
  }
  if (!routes.has('/') || !routes.has('/admin/')) throw new Error('Admin header generation requires root and admin pages');
  for (const [route, { policy }] of [...routes].sort(([a], [b]) => a.localeCompare(b))) {
    const headers = { 'Content-Security-Policy': policy };
    if (['/', '/index.html', '/admin'].includes(route)) headers['Cache-Control'] = 'no-store';
    rules.push({ path: route, headers });
  }
  // Global CSP provides framing/base/handler protection for assets and unknown 404 URLs.
  // Known HTML routes add a second, intersecting policy with exact inline-script hashes.
  rules.push({ path: '/admin/*', headers: { 'Cache-Control': 'no-store' } });
  if (rules.length > 100) throw new Error('Admin headers exceed Cloudflare Pages rule limit');
  const content = rules.map(rule => [rule.path, ...Object.entries(rule.headers).map(([key, value]) => `  ${key}: ${value}`)].join('\n')).join('\n\n') + '\n';
  if (content.split('\n').some(line => line.length > 2000)) throw new Error('Admin headers exceed Cloudflare Pages line limit');
  return { content, rules, routes: [...routes].map(([route, value]) => ({ route, inlineScripts: value.inlineScripts })), connectSources: sources };
}

function writeHeaders(directory, env) {
  const result = createHeaders(directory, env);
  fs.writeFileSync(path.join(directory, '_headers'), result.content);
  return result;
}

function verifyHeaders(directory, env) {
  const expected = createHeaders(directory, env);
  const file = path.join(directory, '_headers');
  if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== expected.content) {
    throw new Error('Admin Pages security headers are missing or stale; regenerate for this exact export');
  }
  return { routes: expected.routes.length, rules: expected.rules.length, sha256: createHash('sha256').update(expected.content).digest('hex') };
}

module.exports = { baselineHeaders, inlineScriptHashes, pagePolicy, createHeaders, writeHeaders, verifyHeaders };
