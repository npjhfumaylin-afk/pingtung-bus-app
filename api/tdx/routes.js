const {
  setCorsHeaders,
  formatTaipeiTime,
  normalizeRouteList,
  fetchEndpoints,
  getCachedRoutes,
  setCachedRoutes
} = require('../_tdx');

module.exports = async function handler(req, res) {
  setCorsHeaders(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'GET') return res.status(405).json({ ok: false, error: 'Method Not Allowed' });

  const clientId = String(process.env.TDX_CLIENT_ID || '').trim();
  const clientSecret = String(process.env.TDX_CLIENT_SECRET || '').trim();
  if (!clientId || !clientSecret) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({ ok: false, configured: false, routes: [] });
  }

  const cached = getCachedRoutes();
  if (cached) {
    res.setHeader('Cache-Control', 's-maxage=21600, stale-while-revalidate=3600');
    return res.status(200).json({ ...cached, cached: true });
  }

  try {
    const interCond = encodeURIComponent(
      "startswith(RouteName/Zh_tw,'82') or RouteName/Zh_tw eq '1773' or RouteName/Zh_tw eq '1780' or RouteName/Zh_tw eq '9117' or RouteName/Zh_tw eq '9127' or RouteName/Zh_tw eq '9188' or RouteName/Zh_tw eq '9189'"
    );
    const { data, errors } = await fetchEndpoints(clientId, clientSecret, [
      { key: 'cityRoutes', url: 'https://tdx.transportdata.tw/api/basic/v2/Bus/Route/City/PingtungCounty?$select=RouteUID,RouteName,DepartureStopNameZh,DestinationStopNameZh,Operators&$format=JSON' },
      { key: 'interRoutes', url: `https://tdx.transportdata.tw/api/basic/v2/Bus/Route/InterCity?$filter=${interCond}&$select=RouteUID,RouteName,DepartureStopNameZh,DestinationStopNameZh,Operators&$format=JSON` }
    ]);
    const routes = normalizeRouteList(data.cityRoutes, data.interRoutes);
    const payload = { ok: true, configured: true, routes, count: routes.length, errors, fetchedAt: formatTaipeiTime() };
    setCachedRoutes(payload);
    res.setHeader('Cache-Control', 's-maxage=21600, stale-while-revalidate=3600');
    return res.status(200).json({ ...payload, cached: false });
  } catch (err) {
    return res.status(502).json({ ok: false, configured: true, error: err.message });
  }
};
