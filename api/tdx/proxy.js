const {
  setCorsHeaders,
  formatTaipeiTime,
  buildDefaultEndpoints,
  fetchEndpoints
} = require('../_tdx');

module.exports = async function handler(req, res) {
  setCorsHeaders(res);

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }
  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method Not Allowed' });
  }

  let body = req.body || {};
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch {
      return res.status(400).json({ ok: false, error: '無效的 JSON 請求內容' });
    }
  }

  const clientId = String(body.clientId || process.env.TDX_CLIENT_ID || '').trim();
  const clientSecret = String(body.clientSecret || process.env.TDX_CLIENT_SECRET || '').trim();

  if (!clientId || !clientSecret) {
    return res.status(400).json({ ok: false, error: '缺少 TDX Client ID 或 Client Secret' });
  }

  const endpoints =
    Array.isArray(body.endpoints) && body.endpoints.length > 0
      ? body.endpoints
      : buildDefaultEndpoints();

  try {
    const { data, errors } = await fetchEndpoints(clientId, clientSecret, endpoints);
    return res.status(200).json({
      ok: true,
      data,
      errors,
      fetchedAt: formatTaipeiTime()
    });
  } catch (err) {
    return res.status(502).json({ ok: false, error: err.message || 'TDX 代理錯誤' });
  }
};
