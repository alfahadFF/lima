// مؤقت: فحص حي لدالة قائمة التصنيف (shein-list) — مدخلات ثابتة فقط (?i=رقم) — بينحذف فوراً. ما بيكتب شي بقاعدة البيانات.
const CASES = [
  { q: 'كفرات جوال', max: '2.5', page: '1' },
  { q: 'https://m.shein.com/jo/ar/Phone-Cases-c-1925.html', max: '2.5', page: '1' },
  { q: 'https://m.shein.com/jo/ar/Phone-Cases-c-1925.html', max: '2.5', page: '2' },
  { q: 'https://m.shein.com/jo/ar/Phone-Cases-c-1925.html', max: '2.5', page: '1', imp: true }
];
const list = require('./shein-list.js');
const imp = require('./import-product.js');
exports.handler = async (event) => {
  const qs = event.queryStringParameters || {};
  const i = Math.max(0, Math.min(CASES.length - 1, parseInt(qs.i, 10) || 0)), k = Math.max(0, Math.min(5, parseInt(qs.k, 10) || 0));
  const C = CASES[i], real = global.fetch, log = [];
  global.fetch = async (url, opts) => {
    const u = String(url);
    if (u.includes('/auth/v1/user')) return new Response('{}', { status: 200 });
    const t = Date.now();
    try { const r = await real(url, opts); log.push({ u: u.slice(0, 110), ms: Date.now() - t, st: r.status }); return r; }
    catch (e) { log.push({ u: u.slice(0, 110), ms: Date.now() - t, err: String(e).slice(0, 60) }); throw e; }
  };
  const t0 = Date.now();
  try {
    const r = await list.handler({ httpMethod: 'GET', headers: { authorization: 'Bearer selftest' }, queryStringParameters: { q: C.q, max: C.max, page: C.page } });
    const j = JSON.parse(r.body), items = j.items || [];
    const out = { i, case: C, list_ms: Date.now() - t0, ok: j.ok, error: j.error, total: j.total, maxPage: j.maxPage, n: items.length, skipped: j.skipped,
      allRetailOk: items.every(x => x.retail <= Number(C.max)), retail: items.map(x => x.retail), first: items.slice(0, 3).map(x => [x.id, x.spu, x.sale, x.retail, x.cat, x.title.slice(0, 40)]) };
    if (C.imp && items[k]) {
      const t1 = Date.now(), it = items[k];
      const r2 = await imp.handler({ httpMethod: 'GET', headers: { authorization: 'Bearer selftest' }, queryStringParameters: { url: it.url } });
      const p = JSON.parse(r2.body);
      out.imp = { ms: Date.now() - t1, item: [it.id, it.retail, it.title.slice(0, 40)], ok: p.ok, price: p.price, currency: p.currency, badPrice: p.badPrice, notJo: p.notJo, partial: p.partial,
        error: p.error, title: (p.title || '').slice(0, 40), sameTitle: (p.title || '').trim() === it.title, url: p.url, images: (p.images || []).length, skus: (p.skus || []).length,
        colors: (p.colors || []).length, sizes: (p.sizes || []).length, optPrices: [...new Set((p.skus || []).map(v => v.price))].slice(0, 8),
        inStock: (p.skus || []).filter(v => v.inStock !== false).length, patterns: p.patterns, cats: (p.categories || []).map(c => c.name).join(' › ') };
    }
    out.total_ms = Date.now() - t0; out.log = log;
    return { statusCode: 200, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }, body: JSON.stringify(out) };
  } catch (e) { return { statusCode: 200, body: JSON.stringify({ i, err: String(e && e.stack || e).slice(0, 400), log }) }; }
  finally { global.fetch = real; }
};
