// مؤقت — هل سعر شي إن الأردن ثابت من خادم Netlify؟ (روابط ثابتة فقط) يُحذف فورًا بعد الفحص.
const H = { 'User-Agent': 'Twitterbot/1.0', 'Accept': 'text/html,application/xhtml+xml,*/*;q=0.8', 'Accept-Language': 'ar' };
const pick = (h, k) => [...new Set((h.match(new RegExp('"' + k + '":\\{"amount":"[\\d.]+"', 'g')) || []).map(x => x.replace(/^.*"([\d.]+)"$/, '$1')))].slice(0, 4);
exports.handler = async () => {
  const out = {};
  const jobs = [['jo-usd', 'https://jo.shein.com/x-p-20832643.html', 'currency=USD'], ['jo-jod', 'https://jo.shein.com/x-p-20832643.html', ''],
    ['jo-usd-sun', 'https://jo.shein.com/x-p-453108758.html', 'currency=USD'], ['ar-usd', 'https://ar.shein.com/x-p-20832643.html', 'currency=USD'], ['fake', 'https://jo.shein.com/x-p-99999999991.html', 'currency=USD']];
  await Promise.all(jobs.map(async ([k, u, c]) => {
    try {
      const r = await fetch(u, { headers: Object.assign({}, H, c ? { Cookie: c } : {}) }); const h = await r.text();
      out[k] = { status: r.status, url: r.url, len: h.length, retail: pick(h, 'retailPrice'), sale: pick(h, 'salePrice'), title: ((h.match(/"@type":"ProductGroup","name":"([^"]{0,40})/) || [])[1] || null) };
    } catch (e) { out[k] = { error: e.message }; }
  }));
  return { statusCode: 200, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, body: JSON.stringify(out) };
};
