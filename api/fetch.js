// Vercel serverless function: GET /api/fetch?url=<article url>
const { handleFetch } = require('../server/fetch-handler.js');
module.exports = async (req, res) => {
  if (req.method !== 'GET') { res.statusCode = 405; return res.end(); }
  const url = new URL(req.url, 'http://x').searchParams.get('url');
  const out = await handleFetch(url);
  res.statusCode = out.status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(out.body));
};
