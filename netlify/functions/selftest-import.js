// مؤقت — الدالة الحقيقية من خادم Netlify على روابط ثابتة (بدون تحقق الدخول). يُحذف فورًا بعد الفحص.
const realFetch = global.fetch; let asked = [];
global.fetch = (u, o) => { if (String(u).includes('/auth/v1/user')) return Promise.resolve(new Response('{}', { status: 200 })); asked.push(String(u).replace('https://', '').slice(0, 34)); return realFetch(u, o); };
const { handler } = require('./import-product.js');
const LINKS = ['https://ar.shein.com/x-p-20832643.html', 'https://onelink.shein.com/46/5xthhbcl3qyq?shc=2_RXb2l7srN21', 'https://ar.shein.com/x-p-453108758.html'];
exports.handler = async () => {
  const out = [];
  for (const u of LINKS) {
    asked = []; const t = Date.now();
    const b = JSON.parse((await handler({ httpMethod: 'GET', headers: { authorization: 'x' }, queryStringParameters: { url: u } })).body);
    out.push({ u, ms: Date.now() - t, ok: b.ok, partial: !!b.partial, notJo: !!b.notJo, url: b.url, price: b.price, currency: b.currency, patterns: b.patterns, title: (b.title || '').slice(0, 40),
      desc: (b.description || '').slice(0, 60), cats: (b.categories || []).map(c => c.name).join(' > '), skus: (b.skus || []).map(v => [v.color, v.size, v.price, v.inStock]), asked: asked.slice(0, 4) });
  }
  // للمقارنة: نفس القلادة بالدينار من شي إن الأردن
  try { const h = await (await realFetch('https://jo.shein.com/x-p-20832643.html', { headers: { 'User-Agent': 'Twitterbot/1.0', 'Accept-Language': 'ar', Accept: 'text/html' } })).text();
    out.push({ jod: { retail: (h.match(/"retailPrice":\{"amount":"([\d.]+)"/) || [])[1], sale: (h.match(/"salePrice":\{"amount":"([\d.]+)"/) || [])[1] } }); } catch (e) { out.push({ jod: e.message }); }
  return { statusCode: 200, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, body: JSON.stringify(out) };
};
