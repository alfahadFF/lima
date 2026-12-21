// مؤقت: تشخيص الجلب الحقيقي على نتلايف (روابط ثابتة فقط، ?i=رقم) — بينحذف فوراً
const { handler } = require('./import-product.js');
const URLS = [
  'https://ar.shein.com/x-p-20832643.html',
  'https://onelink.shein.com/64/6bru4yeo4nl1?shc=2_RhmcwiISDiE',
  'https://www.temu.com/plus-size-womens-short-sleeve-t-shirts-g-605945207871639.html?_oak_mp_inf=x&refer_page_name=home&_x_sessn_id=abc',
  'https://www.temu.com/jo/x-g-606650823977589.html',
  'https://www.temu.com/goods.html?goods_id=606650823977589&_bg_fs=1',
  'https://share.temu.com/3wjJR28X3gC',
  'https://temu.to/k/pjo3bhpnmu5',
  'https://www.temu.com/jo/x-g-601100550168275.html'
];
exports.handler = async (event) => {
  const i = Math.max(0, Math.min(URLS.length - 1, parseInt((event.queryStringParameters || {}).i, 10) || 0));
  const real = global.fetch, log = [], t0 = Date.now();
  global.fetch = async (u, o) => {
    const s = String(u);
    if (s.includes('/auth/v1/user')) return new Response('{}', { status: 200 });
    const ua = ((o || {}).headers || {})['User-Agent'] || '', t = Date.now();
    const tag = /bingbot/.test(ua) ? 'bing' : /Nexus 5X/.test(ua) ? 'gbm' : /Googlebot/.test(ua) ? 'gb' : /Twitterbot/.test(ua) ? 'tw' : ua ? 'chrome' : '-';
    try {
      const r = await real(u, o);
      const body = await r.clone().text().catch(() => '');
      log.push({ at: t - t0, ms: Date.now() - t, ua: tag, url: s.slice(0, 120), status: r.status, final: String(r.url || '').slice(0, 140), kb: Math.round(body.length / 1024), ld: /"@type"\s*:\s*"Product"/.test(body), title: ((body.match(/<title[^>]*>([^<]{0,70})/) || [])[1] || '') });
      return r;
    } catch (e) { log.push({ at: t - t0, ms: Date.now() - t, ua: tag, url: s.slice(0, 120), err: e.name + ': ' + e.message }); throw e; }
  };
  try {
    const r = await handler({ httpMethod: 'GET', headers: { authorization: 'Bearer selftest' }, queryStringParameters: { url: URLS[i] } });
    const j = JSON.parse(r.body || '{}');
    return { statusCode: 200, headers: { 'content-type': 'application/json; charset=utf-8' }, body: JSON.stringify({ i, url: URLS[i], total_ms: Date.now() - t0,
      result: { status: r.statusCode, ok: j.ok, partial: !!j.partial, blocked: j.blocked, reason: j.reason, notJo: !!j.notJo, badPrice: !!j.badPrice, title: (j.title || '').slice(0, 60), price: j.price, currency: j.currency, images: (j.images || []).length, skus: (j.skus || []).length, url: j.url, error: j.error, reasons: j.reasons },
      fetches: log }) };
  } finally { global.fetch = real; }
};
