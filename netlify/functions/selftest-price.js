// فحص مؤقت (بينحذف): الدالة الحقيقية من سيرفر نتلايفي — هل الأسعار الحقيقية بتمرق وما في badPrice غلط
const real = global.fetch;
async function raw(id) {
  const r = await real('https://jo.shein.com/x-p-' + id + '.html', { headers: { 'User-Agent': 'Twitterbot/1.0', 'Accept-Language': 'ar', Cookie: 'currency=JOD' }, redirect: 'follow' });
  const s = await r.text();
  const all = k => [...new Set([...s.matchAll(new RegExp('"' + k + '"\\s*:\\s*\\{[^{}]*?"amount"\\s*:\\s*"([\\d.]+)"', 'g'))].map(m => m[1]))].slice(0, 12);
  return { id, st: r.status, retail: all('retailPrice'), sale: all('salePrice') };
}
exports.handler = async (event) => {
  const q = event.queryStringParameters || {};
  if (q.raw) {
    const [out, ip] = await Promise.all([Promise.all(q.raw.split(',').slice(0, 6).map(raw)), real('https://www.cloudflare.com/cdn-cgi/trace').then(r => r.text()).catch(() => '')]);
    return { statusCode: 200, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' }, body: JSON.stringify({ at: new Date().toISOString(), ip: (ip.match(/ip=([^\n]+)/) || [])[1], out }) };
  }
  const url = q.url || '';
  if (!/^https:\/\/(ar|jo)\.shein\.com\/x-p-\d{5,}\.html$/.test(url)) return { statusCode: 400, body: 'bad url' };
  const trace = [];
  global.fetch = async (u, o) => {
    if (String(u).includes('/auth/v1/user')) return new Response('{"id":"t"}', { status: 200 });
    const t0 = Date.now(), r = await real(u, o);
    try {
      const t = await r.clone().text();
      const am = k => [...new Set([...t.matchAll(new RegExp('"' + k + '"\\s*:\\s*\\{[^{}]*?"amount"\\s*:\\s*"([\\d.]+)"', 'g'))].map(m => m[1]))].slice(0, 6);
      trace.push([String(u).replace('https://', '').slice(0, 40), r.status, Date.now() - t0, (t.match(/"priceCurrency"\s*:\s*"([A-Z]{3})"/) || [])[1], am('retailPrice').join('/'), am('salePrice').join('/')]);
    } catch (e) { trace.push([String(u).slice(0, 40), 'ERR ' + e.message]); }
    return r;
  };
  try {
    const { handler } = require('./import-product.js');
    const t0 = Date.now();
    const r = await handler({ httpMethod: 'GET', headers: { authorization: 'Bearer t' }, queryStringParameters: { url } });
    const j = JSON.parse(r.body);
    return { statusCode: 200, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' }, body: JSON.stringify({
      url, ms: Date.now() - t0, ok: j.ok, cur: j.currency, price: j.price, badPrice: j.badPrice, notJo: j.notJo, patterns: j.patterns,
      skus: (j.skus || []).length, sp: [...new Set((j.skus || []).map(v => v.price))].slice(0, 10), err: j.error, trace }) };
  } finally { global.fetch = real; }
};
