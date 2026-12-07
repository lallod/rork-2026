const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const root = path.resolve(__dirname, '..');
const outputRoot = path.join(root, '.tmp', 'kurdlove-public-site');
const routes = ['legal', 'privacy', 'terms', 'community-guidelines', 'support', 'account-deletion'];

async function main() {
  const rendererUrl = pathToFileURL(path.join(root, 'scripts', 'lib', 'kurdlove-public-site.mjs')).href;
  const { renderPublicSite } = await import(rendererUrl);

  fs.rmSync(outputRoot, { recursive: true, force: true });
  fs.mkdirSync(outputRoot, { recursive: true });

  let totalBytes = 0;
  for (const route of routes) {
    const directory = path.join(outputRoot, route);
    const html = renderPublicSite('', `/${route}`);
    fs.mkdirSync(directory, { recursive: true });
    fs.writeFileSync(path.join(directory, 'index.html'), html, 'utf8');
    totalBytes += Buffer.byteLength(html);
  }

  fs.writeFileSync(path.join(outputRoot, '_redirects'), '/ /legal 302\n', 'utf8');
  fs.writeFileSync(path.join(outputRoot, '_headers'), [
    '/*',
    "  Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    '  Cross-Origin-Opener-Policy: same-origin',
    '  Referrer-Policy: no-referrer',
    '  X-Content-Type-Options: nosniff',
    '  X-Frame-Options: DENY',
    '  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()',
    '  Cache-Control: public, max-age=300',
    '',
  ].join('\n'), 'utf8');
  fs.writeFileSync(path.join(outputRoot, 'robots.txt'), 'User-agent: *\nDisallow: /\n', 'utf8');

  console.log(JSON.stringify({ ok: true, outputRoot, routes, totalBytes }));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
