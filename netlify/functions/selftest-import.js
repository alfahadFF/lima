// مؤقت: فحص حي لاستيراد تيمو الجديد (روابط ثابتة فقط، ?i=رقم) — بينحذف فوراً
const URLS = [
  'https://www.temu.com/plus-size-womens-short-sleeve-t-shirts-g-605945207871639.html?_x_ads=1',
  'https://www.temu.com/jo/x-g-606650823977589.html',
  'https://www.temu.com/x-g-605838756392724.html',
  'https://www.temu.com/jo/x-g-601100550168275.html',
  'https://share.temu.com/SbXBCTSI4eC',
  'https://www.temu.com/jo/x-g-606324171616265.html',
  'https://ar.shein.com/x-p-20832643.html'
];
exports.handler = async (event) => {
  const i = Math.max(0, Math.min(URLS.length - 1, parseInt((event.queryStringParameters || {}).i, 10) || 0));
  const real = global.fetch, log = [];
  global.fetch = async (url, opts) => {
    const u = String(url);
    if (u.includes('/auth/v1/user')) return new Response('{}', { status: 200 });
    const t = Date.now(), ua = ((opts || {}).headers || {})['User-Agent'] || '';
    try { const r = await real(url, opts); log.push({ u: u.slice(0, 90), ua: ua.slice(-30), ms: Date.now() - t, st: r.status }); return r; }
    catch (e) { log.push({ u: u.slice(0, 90), ms: Date.now() - t, err: String(e).slice(0, 60) }); throw e; }
  };
  const t0 = Date.now();
  try {
    delete require.cache[require.resolve('./import-product.js')];
    const { handler } = require('./import-product.js');
    const r = await handler({ httpMethod: 'GET', headers: { authorization: 'Bearer selftest' }, queryStringParameters: { url: URLS[i] } });
    const j = JSON.parse(r.body);
    const sum = { ok: j.ok, partial: j.partial, notJo: j.notJo, price: j.price, currency: j.currency, title: (j.title || '').slice(0, 50), error: j.error, via: j.fetchedVia,
      images: (j.images || []).length, star: (j.images || []).filter(u => u.includes('*')).length, colors: (j.colors || []).length, sizes: (j.sizes || []).length, skus: (j.skus || []).length,
      optPrices: [...new Set((j.skus || []).map(v => v.price))].slice(0, 8), inStock: (j.skus || []).filter(v => v.inStock).length, colorGallery: Object.keys(j.colorGallery || {}).length,
      cats: (j.categories || []).map(c => c.name).join(' › '), desc: j.description, url: j.url, noOptions: j.noOptions };
    return { statusCode: 200, headers: { 'content-type': 'application/json; charset=utf-8' }, body: JSON.stringify({ i, src: URLS[i], total_ms: Date.now() - t0, sum, log }) };
  } catch (e) { return { statusCode: 200, body: JSON.stringify({ i, err: String(e && e.stack || e).slice(0, 400), log }) }; }
  finally { global.fetch = real; }
};
