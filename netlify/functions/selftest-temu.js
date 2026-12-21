// مؤقت: هل تيمو بيعطي صفحة المنتج كاملة لنتلايف؟ (رابط ثابت، بلا مدخلات) — بينحذف فوراً
exports.handler = async () => {
  const U = 'https://www.temu.com/phone-case-for-iphone-18-pro-18-pro-phone-case-3-layer-structure-with-dustproof-port-cover-heavy-duty-mobile-phone-protective-case-anti-slip-property-case-phone-g-606650823977589.html';
  const UAS = { gb: 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
    gbm: 'Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.6778.204 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
    bing: 'Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)' };
  const out = [];
  for (const [k, ua] of Object.entries(UAS)) for (let i = 0; i < 2; i++) {
    const t = Date.now();
    try {
      const ac = new AbortController(); const tm = setTimeout(() => ac.abort(), 2500);
      const r = await fetch(U, { headers: { 'User-Agent': ua, 'Accept-Language': 'en-US,en;q=0.9', Accept: 'text/html' }, redirect: 'follow', signal: ac.signal });
      const h = await r.text(); clearTimeout(tm);
      const ld = [...h.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/g)].map(m => { try { return JSON.parse(m[1]); } catch (e) { return null; } }).find(d => d && d['@type'] === 'Product');
      out.push({ k, i, ms: Date.now() - t, status: r.status, len: h.length, title: ((h.match(/<title>([^<]*)/) || [])[1] || '').slice(0, 40), product: !!ld, price: ld && ld.offers && ld.offers.price, cur: ld && ld.offers && ld.offers.priceCurrency, imgs: ld ? (ld.image || []).length : 0 });
    } catch (e) { out.push({ k, i, ms: Date.now() - t, err: String(e.message || e).slice(0, 60) }); }
  }
  return { statusCode: 200, headers: { 'content-type': 'application/json; charset=utf-8' }, body: JSON.stringify(out) };
};
