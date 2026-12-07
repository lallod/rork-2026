const publicAuthPaths = new Set(['/welcome', '/auth']);

function inspectAuthBoundary({ requestedUrl, renderedUrl, expectAuthGate }) {
  const requested = new URL(requestedUrl);
  const rendered = new URL(renderedUrl);
  const requestedPath = requested.pathname.replace(/\/$/u, '') || '/';
  const renderedPath = rendered.pathname.replace(/\/$/u, '') || '/';
  const sameOrigin = requested.origin === rendered.origin;
  const publicRoute = publicAuthPaths.has(requestedPath);
  const authGate = sameOrigin && renderedPath === '/auth';
  const welcomeGate = sameOrigin && renderedPath === '/welcome';
  return {
    renderedPath,
    authGate,
    welcomeGate,
    missingAuthGate: Boolean(expectAuthGate && !publicRoute && !authGate && !welcomeGate),
    unexpectedAuthGate: Boolean(!expectAuthGate && !publicRoute && (authGate || welcomeGate)),
    unexpectedOrigin: !sameOrigin,
  };
}

module.exports = { inspectAuthBoundary };
