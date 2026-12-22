const {
  setCorsHeaders,
  formatTaipeiTime,
  fetchEndpoints,
  getCachedRouteStops,
  setCachedRouteStops
} = require('../_tdx');

module.exports = async function handler(req, res) {
  setCorsHeaders(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'GET') return res.status(405).json({ ok: false, error: 'Method Not Allowed' });

  const clientId = String(process.env.TDX_CLIENT_ID || '').trim();
  const clientSecret = String(process.env.TDX_CLIENT_SECRET || '').trim();
  if (!clientId || !clientSecret) {
    return res.status(200).json({ ok: false, configured: false, error: '尚未設定 TDX 環境變數' });
  }

  const routeName = String(req.query?.route || '').trim();
  const type = req.query?.type === 'InterCity' ? 'InterCity' : 'City';
  if (!routeName) return res.status(400).json({ ok: false, error: '缺少 route 參數' });

  const key = `${type}:${routeName}`;
  const cached = getCachedRouteStops(key);
  if (cached) {
    res.setHeader('Cache-Control', 's-maxage=3600, stale-while-revalidate=600');
    return res.status(200).json({ ...cached, cached: true });
  }

  try {
    const filter = encodeURIComponent(`RouteName/Zh_tw eq '${routeName}'`);
    const url =
      type === 'InterCity'
        ? `https://tdx.transportdata.tw/api/basic/v2/Bus/StopOfRoute/InterCity?$filter=${filter}&$format=JSON`
        : `https://tdx.transportdata.tw/api/basic/v2/Bus/StopOfRoute/City/PingtungCounty?$filter=${filter}&$format=JSON`;
    const { data, errors } = await fetchEndpoints(clientId, clientSecret, [{ key: 'stopOfRoutes', url }]);
    const payload = { ok: true, configured: true, route: routeName, type, stopOfRoutes: data.stopOfRoutes || [], errors, fetchedAt: formatTaipeiTime() };
    setCachedRouteStops(key, payload);
    res.setHeader('Cache-Control', 's-maxage=3600, stale-while-revalidate=600');
    return res.status(200).json({ ...payload, cached: false });
  } catch (err) {
    return res.status(502).json({ ok: false, configured: true, error: err.message });
  }
};
