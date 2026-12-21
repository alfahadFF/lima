// مؤقت: فحص جلب تيمو من شبكة نتلايف الطرفية (Deno) — أرقام منتجات ثابتة فقط — بينحذف فوراً
const IDS = ['605838756392724', '606083988992317', '606324171616265', '605945207871639', '606650823977589', '606206781446386'];
const UAS = {
  gbm: 'Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.6778.204 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
  bing: 'Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)'
};
export default async (req) => {
  const q = new URL(req.url).searchParams;
  const i = Math.max(0, Math.min(IDS.length - 1, parseInt(q.get('i'), 10) || 0));
  const ua = q.get('ua') === 'bing' ? 'bing' : 'gbm';
  let ip = '';
  try { ip = await (await fetch('https://api.ipify.org')).text(); } catch (e) { ip = 'err ' + e.message; }
  const t = Date.now();
  try {
    const r = await fetch('https://www.temu.com/jo/x-g-' + IDS[i] + '.html', { headers: { 'User-Agent': UAS[ua], 'Accept': 'text/html,application/xhtml+xml,*/*;q=0.8', 'Accept-Language': 'ar,en;q=0.5' } });
    const html = await r.text();
    const lds = html.match(/<script[^>]*application\/ld\+json[^>]*>[\s\S]*?<\/script>/g) || [];
    const prod = lds.find(s => /"@type"\s*:\s*"Product"/.test(s)) || '';
    const price = (prod.match(/"price"\s*:\s*"?([\d.]+)/) || [])[1] || null;
    const title = ((html.match(/<title[^>]*>([^<]{0,60})/) || [])[1] || '');
    return Response.json({ id: IDS[i], ua, ip, ms: Date.now() - t, status: r.status, kb: Math.round(html.length / 1024), product: !!prod, price, title });
  } catch (e) { return Response.json({ id: IDS[i], ua, ip, err: String(e) }); }
};
export const config = { path: '/api/temu-probe' };
