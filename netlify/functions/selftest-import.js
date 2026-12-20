// مؤقت: فحص الجلب من شي إن على نتلايف (رابط ثابت، بلا مدخلات) — بينحذف فوراً
const { handler } = require('./import-product.js');
exports.handler = async () => {
  const real = global.fetch;
  global.fetch = (u, o) => String(u).includes('/auth/v1/user') ? Promise.resolve(new Response('{}', { status: 200 })) : real(u, o);
  try {
    const t = Date.now(), url = 'https://onelink.shein.com/64/6bru4yeo4nl1?shc=2_RhmcwiISDiE';
    const r = await handler({ httpMethod: 'GET', headers: { authorization: 'Bearer selftest' }, queryStringParameters: { url } });
    const j = JSON.parse(r.body || '{}');
    const out = { ms: Date.now() - t, status: r.statusCode, ok: j.ok, title: (j.title || '').slice(0, 40), price: j.price, currency: j.currency, images: (j.images || []).length, skus: (j.skus || []).length, badPrice: !!j.badPrice, notJo: !!j.notJo, partial: !!j.partial, error: j.error };
    return { statusCode: 200, headers: { 'content-type': 'application/json; charset=utf-8' }, body: JSON.stringify(out) };
  } finally { global.fetch = real; }
};
