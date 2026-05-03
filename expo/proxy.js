const http = require('http');
const net = require('net');

const PROXY_PORT = 5000;
const TARGET_PORT = 8081;
const TARGET_HOST = 'localhost';

function proxyRequest(req, res) {
  const options = {
    hostname: TARGET_HOST,
    port: TARGET_PORT,
    path: req.url,
    method: req.method,
    headers: {
      ...req.headers,
      host: `${TARGET_HOST}:${TARGET_PORT}`,
    },
  };

  const proxyReq = http.request(options, (proxyRes) => {
    res.writeHead(proxyRes.statusCode, proxyRes.headers);
    proxyRes.pipe(res, { end: true });
  });

  proxyReq.on('error', (err) => {
    console.error('Proxy request error:', err.message);
    if (!res.headersSent) {
      res.writeHead(502);
      res.end('Bad Gateway');
    }
  });

  req.pipe(proxyReq, { end: true });
}

const server = http.createServer(proxyRequest);

server.on('upgrade', (req, clientSocket, head) => {
  const targetSocket = net.connect(TARGET_PORT, TARGET_HOST, () => {
    const headers = [
      `GET ${req.url} HTTP/1.1`,
      `Host: ${TARGET_HOST}:${TARGET_PORT}`,
    ];

    for (const [key, value] of Object.entries(req.headers)) {
      if (key.toLowerCase() !== 'host') {
        headers.push(`${key}: ${value}`);
      }
    }

    headers.push('', '');
    targetSocket.write(headers.join('\r\n'));
  });

  targetSocket.pipe(clientSocket);
  clientSocket.pipe(targetSocket);

  clientSocket.on('error', () => targetSocket.destroy());
  targetSocket.on('error', () => clientSocket.destroy());
  clientSocket.on('end', () => targetSocket.destroy());
  targetSocket.on('end', () => clientSocket.destroy());
});

server.listen(PROXY_PORT, '0.0.0.0', () => {
  console.log(`Proxy server listening on port ${PROXY_PORT} -> ${TARGET_HOST}:${TARGET_PORT}`);
});
