// Run with node tests-fetch.cjs. Tests the link-import service against a local mock website (no internet needed).
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const { handleFetch, isPrivateIP, parseWayback, waybackRaw } = require('./server/fetch-handler.js');

const ARTICLE = '<html><head><title>T</title></head><body><p>Hello article.</p></body></html>';
let base, server;
test.before(async () => {
  server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/article') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return res.end(ARTICLE); }
    if (u.pathname === '/redirect') { res.writeHead(301, { Location: '/article' }); return res.end(); }
    if (u.pathname === '/paywall') { res.writeHead(403); return res.end('no'); }
    if (u.pathname === '/gone') { res.writeHead(404); return res.end('no'); }
    if (u.pathname === '/gone-forever') { res.writeHead(410); return res.end('no'); }
    if (u.pathname === '/pdf') { res.writeHead(200, { 'Content-Type': 'application/pdf' }); return res.end('%PDF'); }
    if (u.pathname === '/big') { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end('x'.repeat(7 * 1024 * 1024)); }
    if (u.pathname === '/wayback/available') {
      const target = u.searchParams.get('url');
      const closest = target.endsWith('/gone') ? { available: true, url: base + '/web/20200102030405/' + target, timestamp: '20200102030405' } : undefined;
      res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ archived_snapshots: closest ? { closest } : {} }));
    }
    if (u.pathname.startsWith('/web/20200102030405id_/')) { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end('<p>Archived copy.</p>'); }
    res.writeHead(500); res.end();
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = 'http://127.0.0.1:' + server.address().port;
});
test.after(() => server.close());
const O = () => ({ allowPrivate: true, waybackApi: base + '/wayback/available' });

test('fetches a page and follows redirects', async () => {
  const r = await handleFetch(base + '/redirect', O());
  assert.equal(r.body.ok, true); assert.equal(r.body.url, base + '/article'); assert.match(r.body.html, /Hello article/);
});
test('reports paywalls/bot blocks instead of bypassing them', async () => {
  const r = await handleFetch(base + '/paywall', O());
  assert.equal(r.body.ok, false); assert.equal(r.body.code, 'blocked'); assert.equal(r.body.httpStatus, 403);
});
test('dead link falls back to the Wayback Machine and cites the original URL', async () => {
  const r = await handleFetch(base + '/gone', O());
  assert.equal(r.body.ok, true); assert.equal(r.body.url, base + '/gone'); assert.equal(r.body.deadOriginal, true);
  assert.match(r.body.archiveUrl, /\/web\/20200102030405\//); assert.match(r.body.html, /Archived copy/);
});
test('dead link with no archive reports clearly', async () => {
  const r = await handleFetch(base + '/gone-forever', O());
  assert.equal(r.body.ok, false); assert.equal(r.body.code, 'dead'); assert.match(r.body.message, /No archived copy/);
});
test('PDFs, oversize pages and bad input are refused with explanations', async () => {
  assert.equal((await handleFetch(base + '/pdf', O())).body.code, 'pdf');
  assert.equal((await handleFetch(base + '/big', O())).body.code, 'too_large');
  assert.equal((await handleFetch('not a url', O())).body.code, 'bad_url');
  assert.equal((await handleFetch('ftp://example.org/x', O())).body.code, 'bad_url');
});
test('private and loopback addresses are blocked in production mode', async () => {
  for (const u of [base + '/article', 'http://localhost/', 'http://[::1]/', 'http://169.254.169.254/latest/meta-data/', 'http://10.0.0.5/']) {
    const r = await handleFetch(u, {});
    assert.equal(r.body.ok, false, u); assert.match(r.body.code, /bad_url|dead/, u);
  }
  assert.ok(isPrivateIP('192.168.1.1') && isPrivateIP('::ffff:127.0.0.1') && isPrivateIP('fd00::1') && !isPrivateIP('93.184.216.34'));
});
test('wayback link parsing', () => {
  assert.deepEqual(parseWayback('https://web.archive.org/web/20190520000000/https://uknow.uky.edu/x'), { timestamp: '20190520000000', original: 'https://uknow.uky.edu/x' });
  assert.equal(waybackRaw('https://web.archive.org/web/20190520000000/https://a.b/c'), 'https://web.archive.org/web/20190520000000id_/https://a.b/c');
});
