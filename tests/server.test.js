import test from 'node:test';
import assert from 'node:assert/strict';

process.env.ACCESS_PIN = '2468';
process.env.DEMO_MODE = 'true';
process.env.APPS_SCRIPT_URL = '';

const { createServer } = await import('../src/server.js');

async function startTestServer() {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return { server, baseUrl: `http://127.0.0.1:${port}` };
}

test('auth flow, demo codes endpoint, and health check', async () => {
  const { server, baseUrl } = await startTestServer();
  try {
    // 1. Health check
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const health = await healthRes.json();
    assert.equal(health.ok, true);

    // 2. Unauthenticated /api/codes is blocked
    const blockedRes = await fetch(`${baseUrl}/api/codes`);
    assert.equal(blockedRes.status, 401);

    // 3. Wrong PIN rejected
    const badLogin = await fetch(`${baseUrl}/api/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin: '0000' })
    });
    assert.equal(badLogin.status, 401);

    // 4. Correct default PIN (2468) issues HttpOnly signed cookie
    const goodLogin = await fetch(`${baseUrl}/api/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin: '2468', remember: true })
    });
    assert.equal(goodLogin.status, 200);
    const setCookie = goodLogin.headers.get('set-cookie') || '';
    assert.match(setCookie, /nf_hub_session=/);
    assert.match(setCookie, /HttpOnly/i);
    const cookieHeader = setCookie.split(';')[0];

    // 5. Authenticated /api/codes returns active demo items
    const codesRes = await fetch(`${baseUrl}/api/codes`, {
      headers: { Cookie: cookieHeader }
    });
    assert.equal(codesRes.status, 200);
    const codes = await codesRes.json();
    assert.equal(codes.ok, true);
    assert.ok(Array.isArray(codes.activeItems));
    assert.ok(codes.activeItems.length >= 1);
    assert.equal(codes.activeItems[0].code, '0675');

    // 6. Static UI + font files serve cleanly
    const htmlRes = await fetch(`${baseUrl}/`);
    assert.equal(htmlRes.status, 200);
    assert.match(await htmlRes.text(), /id="site-title"/);

    const fontRes = await fetch(`${baseUrl}/fonts/JetBrainsMono-Regular.woff2`);
    assert.equal(fontRes.status, 200);
    assert.equal(fontRes.headers.get('content-type'), 'font/woff2');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
