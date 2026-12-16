// مؤقت — فحص السعر الأصلي من خادم Netlify نفسه (روابط ثابتة فقط). يُحذف فورًا بعد الفحص.
const realFetch = global.fetch;
global.fetch = (u, o) => String(u).includes('/auth/v1/user') ? Promise.resolve(new Response('{}', { status: 200 })) : realFetch(u, o);
const { handler } = require('./import-product.js');
const H = { 'User-Agent': 'Twitterbot/1.0', 'Accept': 'text/html,application/xhtml+xml,*/*;q=0.8', 'Accept-Language': 'en-US,en;q=0.9,ar;q=0.8', Cookie: 'currency=USD' };
exports.handler = async () => {
  const out = {};
  try {
    const r = await realFetch('https://ar.shein.com/x-p-20832643.html', { headers: H });
    const h = await r.text();
    out.raw = { status: r.status, url: r.url, len: h.length, skuList: (h.match(/"sku_list"/g) || []).length,
      sale: [...new Set((h.match(/"salePrice":\{"amount":"[\d.]+"/g) || []).map(x => x.replace(/\D*([\d.]+)"$/, '$1')))],
      retail: [...new Set((h.match(/"retailPrice":\{"amount":"[\d.]+"/g) || []).map(x => x.replace(/\D*([\d.]+)"$/, '$1')))],
      ld: (h.match(/"offers":\{[^}]*"price":"([\d.]+)"/) || [])[1] };
  } catch (e) { out.raw = { error: e.message }; }
  const t = Date.now();
  const b = JSON.parse((await handler({ httpMethod: 'GET', headers: { authorization: 'x' }, queryStringParameters: { url: 'https://ar.shein.com/x-p-20832643.html' } })).body);
  out.fn = { ms: Date.now() - t, ok: b.ok, price: b.price, currency: b.currency, patterns: b.patterns, skus: (b.skus || []).map(v => [v.color, v.price]) };
  return { statusCode: 200, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, body: JSON.stringify(out) };
};
