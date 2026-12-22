const {
  setCorsHeaders,
  formatTaipeiTime,
  buildDefaultEndpoints,
  buildSingleRouteLiveEndpoints,
  fetchEndpoints,
  getCachedLive,
  setCachedLive
} = require('../_tdx');

module.exports = async function handler(req, res) {
  setCorsHeaders(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'GET') return res.status(405).json({ ok: false, error: 'Method Not Allowed' });

  const clientId = String(process.env.TDX_CLIENT_ID || '').trim();
  const clientSecret = String(process.env.TDX_CLIENT_SECRET || '').trim();

  if (!clientId || !clientSecret) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({
      ok: false,
      configured: false,
      error: '雲端後端尚未設定 TDX_CLIENT_ID / TDX_CLIENT_SECRET 環境變數'
    });
  }

  const routeParam = String(req.query?.route || '').trim();
  const typeParam = req.query?.type === 'InterCity' ? 'InterCity' : 'City';

  if (routeParam) {
    try {
      const { data, errors } = await fetchEndpoints(
        clientId,
        clientSecret,
        buildSingleRouteLiveEndpoints(typeParam, routeParam)
      );
      res.setHeader('Cache-Control', 's-maxage=20, stale-while-revalidate=10');
      return res.status(200).json({
        ok: true,
        configured: true,
        source: 'cloud-env',
        route: routeParam,
        type: typeParam,
        data,
        errors,
        fetchedAt: formatTaipeiTime()
      });
    } catch (err) {
      return res.status(502).json({ ok: false, configured: true, error: err.message });
    }
  }

  const cached = getCachedLive();
  if (cached) {
    res.setHeader('Cache-Control', 's-maxage=20, stale-while-revalidate=10');
    return res.status(200).json({ ...cached, cached: true });
  }

  try {
    const { data, errors } = await fetchEndpoints(
      clientId,
      clientSecret,
      buildDefaultEndpoints()
    );
    const payload = {
      ok: true,
      configured: true,
      source: 'cloud-env',
      data,
      errors,
      fetchedAt: formatTaipeiTime()
    };
    setCachedLive(payload);

    res.setHeader('Cache-Control', 's-maxage=20, stale-while-revalidate=10');
    return res.status(200).json({ ...payload, cached: false });
  } catch (err) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(502).json({
      ok: false,
      configured: true,
      error: err.message || 'TDX 連線失敗'
    });
  }
};
