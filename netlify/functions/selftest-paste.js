// مؤقت: فحص حي للصق (?i=رقم) — بينحذف فوراً. بلا كتابة بقاعدة البيانات.
const URLS = [
  'https://jo.shein.com/x-p-553169156.html',
  'https://onelink.shein.com/64/6bru4yeo4nl1?shc=2_RhmcwiISDiE',
  'https://www.temu.com/jo/x-g-605945207871639.html',
  'https://ar.shein.com/x-p-20832643.html',
  'probe'
];
const { handler } = require('./import-product.js');
exports.handler = async (event) => {
  const i = Math.max(0, Math.min(URLS.length - 1, parseInt((event.queryStringParameters || {}).i, 10) || 0));
  const real = global.fetch, log = [];
  if (URLS[i] === 'probe') {
    const out = {};
    try { out.ip = (await (await real('https://api.ipify.org?format=json')).json()).ip; } catch (e) { out.ip = String(e).slice(0, 60); }
    const t = Date.now();
    try {
      const r = await real('https://jo.shein.com/x-p-20832643.html', { headers: { 'User-Agent': 'Twitterbot/1.0', 'Accept-Language': 'ar,en;q=0.5', Cookie: 'currency=JOD' }, redirect: 'follow' });
      const h = await r.text();
      out.canary = { st: r.status, ms: Date.now() - t, len: h.length, final: r.url.slice(0, 80), risk: /\/risk\/challenge|captcha_type/i.test(h.slice(0, 30000)) || /risk\/challenge/.test(r.url),
        retail: (h.match(/"retailPrice":\{"amount":"([\d.]+)"/) || [])[1], sale: (h.match(/"salePrice":\{"amount":"([\d.]+)"/) || [])[1] };
    } catch (e) { out.canary = { err: String(e).slice(0, 80), ms: Date.now() - t }; }
    return { statusCode: 200, headers: { 'content-type': 'application/json; charset=utf-8' }, body: JSON.stringify(out) };
  }
  global.fetch = async (url, opts) => {
    const u = String(url);
    if (u.includes('/auth/v1/user')) return new Response('{}', { status: 200 });
    const t = Date.now(), ua = ((opts || {}).headers || {})['User-Agent'] || '';
    try { const r = await real(url, opts); log.push({ u: u.slice(0, 80), ua: ua.slice(-14), ms: Date.now() - t, st: r.status }); return r; }
    catch (e) { log.push({ u: u.slice(0, 80), ms: Date.now() - t, err: String(e).slice(0, 60) }); throw e; }
  };
  const t0 = Date.now();
  try {
    const r = await handler({ httpMethod: 'GET', headers: { authorization: 'Bearer selftest' }, queryStringParameters: { url: URLS[i] } });
    const j = JSON.parse(r.body);
    const sum = { status: r.statusCode, ok: j.ok, partial: j.partial, badPrice: j.badPrice, notJo: j.notJo, reason: j.reason, price: j.price, currency: j.currency, title: (j.title || '').slice(0, 50), error: j.error,
      images: (j.images || []).length, sizes: (j.sizes || []).length, skus: (j.skus || []).length, patterns: j.patterns, url: j.url };
    return { statusCode: 200, headers: { 'content-type': 'application/json; charset=utf-8' }, body: JSON.stringify({ i, src: URLS[i], total_ms: Date.now() - t0, sum, log }) };
  } catch (e) { return { statusCode: 200, body: JSON.stringify({ i, err: String(e && e.stack || e).slice(0, 400), log }) }; }
  finally { global.fetch = real; }
};
