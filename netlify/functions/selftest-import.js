// مؤقت: فحص جلب تيمو الحقيقي على نتلايف (روابط ثابتة، بلا مدخلات) — بينحذف فوراً
const { handler } = require('./import-product.js');
exports.handler = async () => {
  const real = global.fetch;
  global.fetch = (u, o) => String(u).includes('/auth/v1/user') ? Promise.resolve(new Response('{}', { status: 200 })) : real(u, o);
  try {
    const out = [];
    for (const url of ['https://www.temu.com/plus-size-womens-short-sleeve-t-shirts-g-605945207871639.html?_x_ads=1', 'https://www.temu.com/phone-case-for-iphone-18-pro-g-606650823977589.html']) {
      const t = Date.now();
      const r = await handler({ httpMethod: 'GET', headers: { authorization: 'Bearer selftest' }, queryStringParameters: { url } });
      const j = JSON.parse(r.body || '{}');
      out.push({ ms: Date.now() - t, status: r.statusCode, ok: j.ok, source: j.source, url: j.url, title: (j.title || '').slice(0, 50), price: j.price, currency: j.currency, images: (j.images || []).length,
        cats: (j.categories || []).map(n => n.name).join(' › '), desc: j.description, stock: (j.skus || []).map(v => v.inStock), partial: !!j.partial, notJo: !!j.notJo, error: j.error });
    }
    return { statusCode: 200, headers: { 'content-type': 'application/json; charset=utf-8' }, body: JSON.stringify(out) };
  } finally { global.fetch = real; }
};
