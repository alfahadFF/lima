// مؤقت: فحص جلب تيمو عبر بروكسي ترجمة غوغل من نتلايف (تركيبات ثابتة فقط، ?i=رقم) — بينحذف فوراً
const UA = {
  bingm: 'Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)',
  adsm: 'Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.6778.204 Mobile Safari/537.36 (compatible; AdsBot-Google-Mobile; +http://www.google.com/mobile/adsbot.html)',
  bing: 'Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)'
};
const TR = (path) => 'https://www-temu-com.translate.goog' + path + '?_x_tr_sl=ar&_x_tr_tl=en&_x_tr_hl=ar&_x_tr_pto=wapp';
const CASES = [
  ['bingm', '/jo/x-g-605945207871639.html'], ['bingm', '/jo/x-g-606650823977589.html'], ['adsm', '/jo/x-g-605838756392724.html'],
  ['bing', '/jo/x-g-606324171616265.html'], ['bingm', '/jo/x-g-601100550168275.html'], ['bingm', '/x-g-601100550168275.html'],
  ['bingm', '/jo/x-g-606206781446386.html'], ['bingm', '/jo/x-g-606083988992317.html']
];
exports.handler = async (event) => {
  const i = Math.max(0, Math.min(CASES.length - 1, parseInt((event.queryStringParameters || {}).i, 10) || 0));
  const [ua, path] = CASES[i], t = Date.now();
  try {
    const r = await fetch(TR(path), { headers: { 'User-Agent': UA[ua], 'Accept': 'text/html,application/xhtml+xml,*/*;q=0.8', 'Accept-Language': 'ar,en;q=0.5' }, signal: AbortSignal.timeout(8000) });
    const h = await r.text();
    const ld = /"@type"\s*:\s*"Product"/.test(h), raw = h.includes('window.rawData=');
    const price = ((h.match(/"offers"\s*:\s*\{[^}]*?"price"\s*:\s*"?([\d.]+)/) || [])[1]) || null;
    return { statusCode: 200, headers: { 'content-type': 'application/json; charset=utf-8' }, body: JSON.stringify({ i, ua, path, ms: Date.now() - t, status: r.status, kb: Math.round(h.length / 1024), ld, raw, skus: (h.match(/"skuId"/g) || []).length, price, title: ((h.match(/<title[^>]*>([^<]{0,60})/) || [])[1] || '') }) };
  } catch (e) { return { statusCode: 200, body: JSON.stringify({ i, ua, path, ms: Date.now() - t, err: String(e) }) }; }
};
