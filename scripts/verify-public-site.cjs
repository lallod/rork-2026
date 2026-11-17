const baseUrl = String(process.env.KURDLOVE_PUBLIC_SITE_URL || 'https://kurdlove-public.pages.dev').replace(/\/+$/u, '');
const routes = [
  ['legal', 'Legal, safety, and support'],
  ['privacy', 'Privacy Policy'],
  ['terms', 'Terms of Service'],
  ['community-guidelines', 'Community Guidelines'],
  ['support', 'KurdLove Support'],
  ['account-deletion', 'Delete a KurdLove Account'],
];

async function main() {
  const results = [];
  for (const [route, title] of routes) {
    const response = await fetch(`${baseUrl}/${route}/`, { redirect: 'follow' });
    const body = await response.text();
    const contentType = response.headers.get('content-type') || '';
    const csp = response.headers.get('content-security-policy') || '';
    const checks = {
      status: response.status === 200,
      html: contentType.toLowerCase().includes('text/html'),
      title: body.includes(`<title>${title} | KurdLove</title>`),
      navigation: routes.every(([target]) => body.includes(`href="/${target}"`)),
      noFrame: (response.headers.get('x-frame-options') || '').toUpperCase() === 'DENY',
      csp: csp.includes("default-src 'none'") && csp.includes("frame-ancestors 'none'"),
    };
    results.push({ route, status: response.status, contentType, checks });
  }

  const failed = results.flatMap((result) => Object.entries(result.checks)
    .filter(([, passed]) => !passed)
    .map(([check]) => `${result.route}:${check}`));
  console.log(JSON.stringify({ ok: failed.length === 0, baseUrl, failed, results }));
  if (failed.length) process.exit(1);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
