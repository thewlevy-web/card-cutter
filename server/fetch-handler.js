// Fetches an article page for Card Cutter link import. Same-origin service: the browser cannot fetch other sites directly (CORS).
// Safety: http(s) only, standard ports, no private/loopback/link-local addresses (checked on every redirect),
// 12 s timeout, 6 MB cap, HTML/text only. It does not bypass paywalls or bot protection: 401/402/403/429/451 are reported as blocked.
// Dead links (404/410/DNS failure) fall back to the Internet Archive's Wayback Machine availability API.
'use strict';
const dns = require('dns').promises;
const net = require('net');

const UA = 'DebateCardCutter/1.0 (citation fetcher)';
const MAX_BYTES = 6 * 1024 * 1024;
const TIMEOUT_MS = 12000;

function ipv4ToInt(ip) { return ip.split('.').reduce((n, o) => (n << 8) + (+o), 0) >>> 0; }
function inRange(ip, cidr) { const [base, bits] = cidr.split('/'); const mask = bits === '0' ? 0 : (~0 << (32 - +bits)) >>> 0; return (ipv4ToInt(ip) & mask) === (ipv4ToInt(base) & mask); }
const PRIVATE4 = ['0.0.0.0/8', '10.0.0.0/8', '100.64.0.0/10', '127.0.0.0/8', '169.254.0.0/16', '172.16.0.0/12', '192.0.0.0/24', '192.168.0.0/16', '198.18.0.0/15', '224.0.0.0/4', '240.0.0.0/4'];
function isPrivateIP(ip) {
  if (net.isIPv4(ip)) return PRIVATE4.some(c => inRange(ip, c));
  const v = ip.toLowerCase();
  if (v === '::' || v === '::1') return true;
  const mapped = v.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/); if (mapped) return isPrivateIP(mapped[1]);
  return /^(fc|fd|fe8|fe9|fea|feb|ff)/.test(v);
}
async function assertPublic(u, opts) {
  if (!/^https?:$/.test(u.protocol)) throw coded('bad_url', 'Only http and https links are supported.');
  if (u.username || u.password) throw coded('bad_url', 'Links with embedded credentials are not supported.');
  if (u.port && !['80', '443'].includes(u.port) && !opts.allowPrivate) throw coded('bad_url', 'Only standard web ports are supported.');
  if (opts.allowPrivate) return;
  const host = u.hostname.replace(/^\[|\]$/g, '');
  const addrs = net.isIP(host) ? [{ address: host }] : await dns.lookup(host, { all: true }).catch(() => { throw coded('dead', 'That website could not be found.'); });
  if (!addrs.length || addrs.some(a => isPrivateIP(a.address))) throw coded('bad_url', 'That address is not a public website.');
}
function coded(code, message, status) { const e = new Error(message); e.code = code; if (status) e.status = status; return e; }

async function readCapped(res) {
  const reader = res.body.getReader(); const chunks = []; let n = 0;
  for (;;) {
    const { done, value } = await reader.read(); if (done) break;
    n += value.length; if (n > MAX_BYTES) { reader.cancel(); throw coded('too_large', 'That page is too large to import.'); }
    chunks.push(value);
  }
  const buf = Buffer.concat(chunks.map(c => Buffer.from(c)));
  const ct = res.headers.get('content-type') || '';
  const cs = (ct.match(/charset=([\w-]+)/i) || [])[1] || (buf.slice(0, 2048).toString('latin1').match(/<meta[^>]+charset=["']?([\w-]+)/i) || [])[1] || 'utf-8';
  try { return new TextDecoder(cs.toLowerCase()).decode(buf); } catch (e) { return new TextDecoder('utf-8').decode(buf); }
}

async function get(urlStr, opts) {
  let u = new URL(urlStr);
  for (let hop = 0; hop <= 5; hop++) {
    await assertPublic(u, opts);
    let res;
    try {
      res = await (opts.fetch || fetch)(u.href, { redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS), headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml,text/plain;q=0.8,*/*;q=0.5' } });
    } catch (e) {
      if (e.code) throw e;
      throw coded(e.name === 'TimeoutError' ? 'timeout' : 'dead', e.name === 'TimeoutError' ? 'The website took too long to respond.' : 'The website could not be reached.');
    }
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) { u = new URL(res.headers.get('location'), u); continue; }
    return { res, finalUrl: u.href };
  }
  throw coded('dead', 'Too many redirects.');
}

function waybackRaw(snapshotUrl) { return snapshotUrl.replace(/\/web\/(\d+)(?:[a-z_]+)?\//, '/web/$1id_/'); }
function parseWayback(urlStr) {
  const m = urlStr.match(/^https?:\/\/web\.archive\.org\/web\/(\d+)[a-z_]*\/(.+)$/i);
  return m ? { timestamp: m[1], original: m[2].replace(/^(https?):\/(?!\/)/, '$1://') } : null;
}

async function fetchPage(urlStr, opts) {
  const { res, finalUrl } = await get(urlStr, opts);
  if ([401, 402, 403, 407, 429, 451].includes(res.status)) throw coded('blocked', 'This site blocks automatic access (usually a paywall, sign-in or bot protection).', res.status);
  if (res.status === 404 || res.status === 410) throw coded('dead', 'The page no longer exists at that address.', res.status);
  if (res.status >= 400) throw coded('http', 'The website returned an error (' + res.status + ').', res.status);
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  if (ct.includes('application/pdf')) throw coded('pdf', 'This link is a PDF. Download it and copy the text into the article box.');
  if (ct && !/text\/html|application\/xhtml|text\/plain|application\/xml|text\/xml/.test(ct)) throw coded('type', 'That link is not a web page (' + ct.split(';')[0] + ').');
  return { html: await readCapped(res), finalUrl, contentType: ct };
}

async function handleFetch(target, opts) {
  opts = opts || {};
  let url;
  try { url = new URL(String(target || '').trim()); } catch (e) { return { status: 400, body: { ok: false, code: 'bad_url', message: 'That is not a valid link.' } }; }
  const wb = parseWayback(url.href);
  try {
    if (wb) { // user pasted a Wayback Machine link: read the raw snapshot, cite the original
      const page = await fetchPage(waybackRaw(url.href), opts);
      return { status: 200, body: { ok: true, html: page.html, url: wb.original, archiveUrl: url.href, archivedAt: wb.timestamp } };
    }
    const page = await fetchPage(url.href, opts);
    return { status: 200, body: { ok: true, html: page.html, url: page.finalUrl } };
  } catch (err) {
    if (err.code !== 'dead') return { status: 200, body: { ok: false, code: err.code || 'error', message: err.message, httpStatus: err.status } };
    // Dead link: try the Wayback Machine's official availability API.
    try {
      const api = (opts.waybackApi || 'https://archive.org/wayback/available') + '?url=' + encodeURIComponent(url.href);
      const { res } = await get(api, opts);
      const data = res.ok ? JSON.parse(await readCapped(res)) : null;
      const snap = data && data.archived_snapshots && data.archived_snapshots.closest;
      if (snap && snap.available && snap.url) {
        const snapUrl = snap.url.replace(/^http:\/\/web\.archive\.org/, 'https://web.archive.org');
        const page = await fetchPage(waybackRaw(snapUrl), opts);
        return { status: 200, body: { ok: true, html: page.html, url: url.href, archiveUrl: snapUrl, archivedAt: snap.timestamp, deadOriginal: true } };
      }
    } catch (e) { /* fall through */ }
    return { status: 200, body: { ok: false, code: 'dead', message: err.message + ' No archived copy was found either.' } };
  }
}

module.exports = { handleFetch, isPrivateIP, parseWayback, waybackRaw };
