// فحص مؤقت (بينحذف): الدالة الحقيقية من سيرفر نتلايفي لرابط شي إن
const real = global.fetch;
exports.handler = async (event) => {
  const url = (event.queryStringParameters || {}).url || '';
  if (!/^https:\/\/((ar|jo)\.shein\.com\/x-p-\d{5,}\.html|onelink\.shein\.com\/\d+\/[a-z0-9]+\?shc=[\w-]+)$/i.test(url)) return { statusCode: 400, body: 'bad url' };
  global.fetch = (u, o) => String(u).includes('/auth/v1/user') ? Promise.resolve(new Response('{"id":"t"}', { status: 200 })) : real(u, o);
  try {
    const { handler } = require('./import-product.js');
    const t0 = Date.now();
    const r = await handler({ httpMethod: 'GET', headers: { authorization: 'Bearer t' }, queryStringParameters: { url } });
    const j = JSON.parse(r.body);
    return { statusCode: 200, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' }, body: JSON.stringify({
      ms: Date.now() - t0, ok: j.ok, url: j.url, title: j.title, cur: j.currency, price: j.price, badPrice: j.badPrice, notJo: j.notJo, partial: j.partial, patterns: j.patterns,
      images: (j.images || []).length, colors: j.colors, sizes: j.sizes, cats: (j.categories || []).map(c => c.name), skus: (j.skus || []).map(v => [v.color, v.size, v.price, v.inStock]), err: j.error }) };
  } finally { global.fetch = real; }
};
