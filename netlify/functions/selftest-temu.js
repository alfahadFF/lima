// مؤقت: تيمو الأردن (عربي) + منتجات فيها ألوان/مقاسات — شو بيعطي للزاحف؟ (روابط ثابتة، بلا مدخلات) — بينحذف فوراً
const UAS = ['Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.6778.204 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
  'Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)', 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)'];
const URLS = ['https://www.temu.com/jo/phone-case-for-iphone-18-pro-18-pro-phone-case-3-layer-structure-with-dustproof-port-cover-heavy-duty-mobile-phone-protective-case-anti-slip-property-case-phone-g-606650823977589.html',
  'https://www.temu.com/jo/x-g-606650823977589.html', 'https://www.temu.com/jo/x-g-605945207871639.html', 'https://www.temu.com/jo/x-g-601100550168275.html', 'https://www.temu.com/x-g-605945207871639.html'];
exports.handler = async () => {
  const out = [];
  for (const U of URLS) {
    let res = { u: U.replace('https://www.temu.com', '').slice(0, 40) };
    for (let k = 0; k < UAS.length; k++) {
      try {
        const ac = new AbortController(); const tm = setTimeout(() => ac.abort(), 2500);
        const r = await fetch(U, { headers: { 'User-Agent': UAS[k], 'Accept-Language': 'ar,en;q=0.5', Accept: 'text/html' }, redirect: 'follow', signal: ac.signal });
        const h = await r.text(); clearTimeout(tm);
        const lds = [...h.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/g)].map(m => { try { return JSON.parse(m[1]); } catch (e) { return null; } }).filter(Boolean);
        const ld = lds.find(d => d['@type'] === 'Product' || d['@type'] === 'ProductGroup');
        res = Object.assign(res, { ua: k, status: r.status, final: r.url.replace('https://www.temu.com', '').slice(0, 50), len: h.length, types: lds.map(d => d['@type']).join(',') });
        if (!ld) continue;
        const o = ld.offers || {};
        res = Object.assign(res, { type: ld['@type'], name: String(ld.name || '').slice(0, 70), price: o.price || o.lowPrice, high: o.highPrice, cur: o.priceCurrency, otype: o['@type'], noffers: Array.isArray(o.offers) ? o.offers.length : (Array.isArray(o) ? o.length : 0),
          imgs: (ld.image || []).length, variants: (ld.hasVariant || []).length, variesBy: ld.variesBy, v0: ld.hasVariant && JSON.stringify(ld.hasVariant[0]).slice(0, 400), keys: Object.keys(ld).join(',') });
        break;
      } catch (e) { res.err = String(e.message || e).slice(0, 50); }
    }
    out.push(res);
  }
  return { statusCode: 200, headers: { 'content-type': 'application/json; charset=utf-8' }, body: JSON.stringify(out) };
};
