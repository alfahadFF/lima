// netlify/functions/fx-rate.js
// سعر الدولار بالليرة السورية الجديدة — سعر الشارع (السوق الموازية، سعر المبيع)، مش سعر المصرف المركزي.
// تلقائي، مجاني وبدون مفاتيح:
//   ① LiraScope API — marketRates (السوق السوداء)   https://lirascope.syria-cloud.sy/api/v1/rates/latest?currencies=USD
//   ② موقع «الليرة اليوم» sp-today.com — صفحة الدولار (شراء / بيع بالليرة الجديدة)، احتياطي
// الرد ينخزّن على شبكة Netlify نصف ساعة ← المصادر ما بتنطلب مع كل زيارة.
//
// هامش 2.5% (زيادة أمان + ثبات) حتى ما تتغير الأسعار كل شوي وما نبيع تحت سعر الشارع:
//   سعر المتجر = سعر الشارع وقت آخر تثبيت × 1.025، ويضل ثابت لحد ما:
//     • الشارع يطلع فوق سعر المتجر (يعني تحرك أكتر من 2.5% لفوق)   ← تثبيت جديد
//     • أو ينزل أكتر من 2.5% تحت سعر التثبيت                       ← تثبيت جديد
//   التثبيت محفوظ بـ Netlify Blobs (مجاني) حتى كل الزبائن يشوفوا نفس السعر.
// المتجر: /.netlify/functions/fx-rate  →  { ok, rate (سعر المتجر), street (سعر الشارع، مبيع), anchor, since, up, down, … }

const UA = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const LIRASCOPE = 'https://lirascope.syria-cloud.sy/api/v1/rates/latest?currencies=USD&lang=ar';
const SPTODAY = 'https://sp-today.com/currency/us-dollar';
const MIN = 20, MAX = 5000;                 // حدود منطقية لليرة الجديدة (ديسمبر 2026 ≈ 159)
const FRESH_MS = 48 * 3600e3;               // سعر أقدم من يومين = قديم ← نجرّب المصدر الثاني
const MARGIN = 0.025;                       // الهامش: 2.5%
const valid = v => typeof v === 'number' && isFinite(v) && v >= MIN && v <= MAX;
const num = s => parseFloat(String(s).replace(/,/g, ''));
const r2 = v => Math.round(+(v * 100).toFixed(6)) / 100;   // 154.775 ← 154.78 (بدون خطأ الفاصلة العائمة)

// بدون كسور: سعر المتجر عدد صحيح لفوق (162.72 ← 163، حتى الهامش ما ينقص عن 2.5%)،
// وحد النزول عدد صحيح لتحت (154.78 ← 154، حتى ما يتغير السعر بأقل من 2.5%)
const rateOf = (anchor, m) => Math.ceil(r2(anchor * (1 + m)));
const downOf = (anchor, m) => Math.floor(r2(anchor * (1 - m)));

// قرار الهامش: state = { anchor (سعر الشارع وقت التثبيت), rate (سعر المتجر), margin, since }
function decide(state, street, m = MARGIN, now = new Date()) {
  const fresh = why => ({ state: { anchor: street, rate: rateOf(street, m), margin: m, since: now.toISOString() }, changed: true, why });
  if (!state || !valid(state.anchor) || !valid(state.rate)) return fresh('أول تثبيت');
  let changed = false, why = '';
  const want = rateOf(state.anchor, m);
  if (state.margin !== m || state.rate !== want) {          // نفس التثبيت: الهامش تغيّر، أو سعر محفوظ بكسور (162.72 ← 163)
    state = { ...state, margin: m, rate: want }; changed = true; why = 'نفس التثبيت بسعر صحيح';
  }
  if (street > state.rate) return fresh('الشارع طلع فوق سعر المتجر');
  if (street < downOf(state.anchor, m)) return fresh('الشارع نزل أكتر من الهامش');
  return { state, changed, why };
}
const bounds = st => ({ up: st.rate, down: downOf(st.anchor, st.margin ?? MARGIN) });

// ذاكرة التثبيت: Netlify Blobs (متجر عام للموقع، بيضل بين النشرات)
exports.makeStore = (event) => {
  const { getStore, connectLambda } = require('@netlify/blobs');
  if (event && event.blobs) connectLambda(event);
  const store = getStore('fx');
  return { get: () => store.get('state', { type: 'json' }), set: v => store.setJSON('state', v) };
};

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

// سعر الشارع: المصدر الأول ثم الاحتياطي؛ سعر قديم (أكتر من يومين) أحسن من ولا شي
async function streetRate(errors) {
  let stale = null;
  for (const src of [fromLiraScope, fromSpToday]) {
    try {
      const r = await src();
      const age = r.at ? Date.now() - Date.parse(r.at) : 0;
      if (age > FRESH_MS) { stale = stale || { ...r, stale: true }; errors.push(r.source + ': قديم'); continue; }
      return r;
    } catch (e) { errors.push(src.name + ': ' + (e.name === 'AbortError' ? 'انتهى الوقت' : e.message)); }
  }
  return stale;
}

exports.handler = async (event) => {
  const errors = [];
  let store = null;
  const loadState = (async () => {            // بالتوازي مع جلب سعر الشارع
    try { store = exports.makeStore(event); return await store.get(); }
    catch (e) { store = null; errors.push('blobs: ' + e.message); return null; }
  })();
  const [street, state] = await Promise.all([streetRate(errors), loadState]);
  const fixed = !!(state && valid(state.rate) && valid(state.anchor));

  // المصادر واقفة، أو سعرها قديم ← السعر المثبّت نفسه (سعر قديم ما بيغيّر التثبيت)
  if (fixed && (!street || street.stale)) {
    const st = { ...state, rate: rateOf(state.anchor, state.margin ?? MARGIN) };   // حتى لو محفوظ بكسور
    return reply(200, { ok: true, rate: st.rate, street: street ? street.rate : null, anchor: st.anchor, margin: st.margin,
      since: st.since, ...bounds(st), warn: errors.join(' | ') }, true);
  }
  if (!street) return reply(502, { ok: false, error: errors.join(' | ') }, false);

  const d = decide(state, street.rate);
  if (d.changed && store) {
    try { await store.set(d.state); } catch (e) { errors.push('blobs-set: ' + e.message); }
  }
  const body = { ok: true, rate: d.state.rate, street: street.rate, buy: street.buy, anchor: d.state.anchor, margin: d.state.margin,
    since: d.state.since, ...bounds(d.state), source: street.source, at: street.at };
  if (street.stale) body.stale = true;
  if (!store) body.stateless = true;                       // بلا ذاكرة: الشارع + الهامش (بدون ثبات)
  if (errors.length) body.warn = errors.join(' | ');
  return reply(200, body, true);
};
exports.parseSpToday = parseSpToday;
exports.decide = decide;
exports.MARGIN = MARGIN;
