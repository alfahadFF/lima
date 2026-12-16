// netlify/functions/fx-rate.js
// سعر الدولار بالليرة السورية الجديدة — سعر الشارع (السوق الموازية، سعر المبيع)، مش سعر المصرف المركزي.
// تلقائي، مجاني وبدون مفاتيح:
//   ① LiraScope API — marketRates (السوق السوداء)   https://lirascope.syria-cloud.sy/api/v1/rates/latest?currencies=USD
//   ② موقع «الليرة اليوم» sp-today.com — صفحة الدولار (شراء / بيع بالليرة الجديدة)، احتياطي
// الرد ينخزّن على شبكة Netlify نصف ساعة ← المصادر ما بتنطلب مع كل زيارة.
// المتجر: /.netlify/functions/fx-rate  →  { ok, rate (مبيع), buy, source, at }

const UA = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const LIRASCOPE = 'https://lirascope.syria-cloud.sy/api/v1/rates/latest?currencies=USD&lang=ar';
const SPTODAY = 'https://sp-today.com/currency/us-dollar';
const MIN = 20, MAX = 5000;                 // حدود منطقية لليرة الجديدة (ديسمبر 2026 ≈ 159)
const FRESH_MS = 48 * 3600e3;               // سعر أقدم من يومين = قديم ← نجرّب المصدر الثاني
const valid = v => typeof v === 'number' && isFinite(v) && v >= MIN && v <= MAX;
const num = s => parseFloat(String(s).replace(/,/g, ''));

async function get(url, ms, json) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: json ? 'application/json' : 'text/html' }, signal: ctl.signal });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return json ? await r.json() : await r.text();
  } finally { clearTimeout(t); }
}

async function fromLiraScope() {
  const j = await get(LIRASCOPE, 4000, true);
  const m = (j && Array.isArray(j.marketRates) ? j.marketRates : []).find(x => String(x.currency).toUpperCase() === 'USD');
  const sell = m ? Number(m.sell) : NaN, buy = m ? Number(m.buy) : NaN;
  if (!valid(sell)) throw new Error('ما في سعر سوق للدولار');
  return { rate: sell, buy: valid(buy) ? buy : null, source: 'lirascope', at: (m && m.timestampUtc) || j.timestampUtc || null };
}

// صفحة الدولار: «شراء 158.25 ل.س جديدة 15,825 قديمة … بيع 158.75 ل.س جديدة 15,875 قديمة»
function parseSpToday(html) {
  const text = String(html || '')
    .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
  const m = text.match(/شراء\s+([\d.,]+)\s+ل\.س\s*جديدة[\s\S]{0,80}?بيع\s+([\d.,]+)\s+ل\.س\s*جديدة/);
  if (!m || !/دولار|USD/.test(text.slice(0, m.index))) return null;
  const buy = num(m[1]), sell = num(m[2]);
  if (!valid(buy) || !valid(sell) || sell < buy || sell > buy * 1.1) return null;
  return { rate: sell, buy };
}

async function fromSpToday() {
  const r = parseSpToday(await get(SPTODAY, 5000, false));
  if (!r) throw new Error('ما انقرى السعر من الصفحة');
  return { ...r, source: 'sp-today', at: new Date().toISOString() };
}

const reply = (code, obj, cache) => ({
  statusCode: code,
  headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, cache
    ? { 'Cache-Control': 'public, max-age=300', 'Netlify-CDN-Cache-Control': 'public, durable, s-maxage=1800, stale-while-revalidate=3600' }
    : { 'Cache-Control': 'no-store' }),
  body: JSON.stringify(obj)
});

exports.handler = async () => {
  const errors = [];
  let stale = null;
  for (const src of [fromLiraScope, fromSpToday]) {
    try {
      const r = await src();
      const age = r.at ? Date.now() - Date.parse(r.at) : 0;
      if (age > FRESH_MS) { stale = stale || r; errors.push(r.source + ': قديم'); continue; }
      return reply(200, { ok: true, ...r }, true);
    } catch (e) { errors.push(src.name + ': ' + (e.name === 'AbortError' ? 'انتهى الوقت' : e.message)); }
  }
  if (stale) return reply(200, { ok: true, stale: true, ...stale }, true);   // أحسن من ولا شي
  return reply(502, { ok: false, error: errors.join(' | ') }, false);
};
exports.parseSpToday = parseSpToday;
