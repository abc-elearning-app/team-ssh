// SSO giả cho test: JWKS thật (RSA), endpoint token và authorize có thể tuỳ biến.
import http from 'node:http';
import { generateKeyPair, exportJWK, SignJWT } from 'jose';

export async function startMockSso({ clientId }) {
  const { privateKey, publicKey } = await generateKeyPair('RS256');
  const jwk = { ...(await exportJWK(publicKey)), kid: 'test-key', alg: 'RS256', use: 'sig' };

  async function mint(claims = {}, { key = privateKey, exp = '1h', aud = clientId, iss = 'credential-vault' } = {}) {
    const body = { sub: 'u1', email: 'alice@example.com', name: 'Alice', role: 'user', services: [clientId], ...claims };
    return new SignJWT(body)
      .setProtectedHeader({ alg: 'RS256', kid: 'test-key' })
      .setIssuer(iss)
      .setAudience(aud)
      .setIssuedAt()
      .setExpirationTime(exp)
      .sign(key);
  }

  const mock = {
    tokenRequests: [],
    // Ghi đè để giả lập lỗi hoặc token khác: (body) => ({ status, json })
    tokenHandler: async () => ({ status: 200, json: { access_token: await mint(), token_type: 'Bearer', expires_in: 86400 } }),
    mint,
  };

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    if (req.method === 'GET' && url.pathname === '/api/sso/jwks') {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ keys: [jwk] }));
    }
    if (req.method === 'GET' && url.pathname === '/api/sso/authorize') {
      const to = new URL(url.searchParams.get('redirect_uri'));
      to.searchParams.set('code', 'test-code');
      to.searchParams.set('state', url.searchParams.get('state'));
      res.writeHead(302, { location: to.toString() });
      return res.end();
    }
    if (req.method === 'POST' && url.pathname === '/api/sso/token') {
      let raw = '';
      for await (const chunk of req) raw += chunk;
      const body = JSON.parse(raw);
      mock.tokenRequests.push(body);
      const { status, json } = await mock.tokenHandler(body);
      res.writeHead(status, { 'content-type': 'application/json' });
      return res.end(JSON.stringify(json));
    }
    res.writeHead(404).end();
  });

  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  mock.url = `http://127.0.0.1:${server.address().port}`;
  mock.close = () => new Promise((r) => { server.closeAllConnections(); server.close(() => r()); });
  return mock;
}
