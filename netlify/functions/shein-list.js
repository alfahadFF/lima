// netlify/functions/shein-list.js
// قائمة منتجات من شي إن الأردن (تصنيف أو بحث) بحد أعلى للسعر — لتبويب «استيراد تصنيف» بلوحة الإدارة.
// ملف منفصل: ما بيلمس استيراد المنتج الواحد (import-product.js) — اللوحة بتستورد كل منتج من القائمة عن طريقه متل اللصق.
//
// صفحات التصنيف والبحث بشي إن بتطلب تحقق بشري (captcha 909) لأي طلب من سيرفر ←
// منطلبها عبر بروكسي ترجمة غوغل (الطلب بيوصل شي إن من عناوين غوغل) ببصمة معاينة الروابط (Twitterbot):
// الصفحة كاملة مع gbRawData ← results.bffProductsInfo.products. منطلب 20 بالصفحة (limit=20): صفحة 1 = 1–20، صفحة 2 = 21–40 …
// (بدون limit الصفحة الأولى بتجيب 20 بس والتانية بتبلّش من 121 ← بيضيع 100 منتج).
// الترتيب: الأكثر مبيعًا (sort=8) — إلا إذا رابط التصنيف فيه ترتيب تاني (7 الأعلى تقييمًا، 9 الأحدث، 10/11 السعر).
// الأسعار بالدينار (شي إن الأردن). فلتر شي إن «max_price» على سعر البيع ← منفلتر كمان على السعر الأصلي (بدون العروض).

const SB_URL = process.env.SUPABASE_URL || 'https://gvbogfyfmkohepmukqmw.supabase.co';
const SB_KEY = process.env.SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imd2Ym9nZnlmbWtvaGVwbXVrcW13Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTIxODU3NDksImV4cCI6MjEwNzc2MTc0OX0.A-84w91IS7XZbNlWRRBdXCpoMJFgcfGP8LKYdJqSNV0';

const UA_PREVIEW = 'Twitterbot/1.0';
const PROXY = 'https://jo-shein-com.translate.goog';
const TR = '_x_tr_sl=ar&_x_tr_tl=en&_x_tr_hl=ar';
const PER_PAGE = 20, SORT_TOP = '8', BUDGET_MS = 9000;

const reply = (code, obj) => ({
  statusCode: code,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  body: JSON.stringify(obj)
});

async function isSignedIn(authHeader) {
  if (!authHeader || !SB_KEY) return false;
  try {
    const r = await fetch(SB_URL + '/auth/v1/user', { headers: { apikey: SB_KEY, Authorization: authHeader } });
    return r.ok;
  } catch (e) { return false; }
}

async function timedFetch(url, opts = {}, ms = 8000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try { return await fetch(url, { ...opts, signal: ctl.signal, redirect: 'follow' }); }
  finally { clearTimeout(t); }
}

const isShein = host => /(^|\.)shein\.(com|top)$/i.test(host);
const isShare = host => /^(onelink\.shein\.com|([a-z0-9-]+\.)*shein\.top|api-shein\.shein\.com)$/i.test(host);

// المسار بشي إن من رابط تصنيف/بحث (أي موقع شي إن: jo / ar / m / us …) — باقي الفلاتر من الرابط بتضل
function pathOf(u) {
  const p = decodeURIComponent(u.pathname || '');
  let m;
  if ((m = p.match(/-c-(\d+)\.html/i))) return '/x-c-' + m[1] + '.html';
  if ((m = p.match(/-sc-([0-9a-z]+)\.html/i))) return '/x-sc-' + m[1] + '.html';
  if ((m = p.match(/\/pdsearch\/([^/]+)/i))) return '/pdsearch/' + encodeURIComponent(m[1].trim()) + '/';
  return '';
}
// رابط مشاركة من التطبيق ← التصنيف من الرابط اللي بيحوّل عليه (إذا فيه)
function pathInText(s) {
  s = String(s || '').replace(/&amp;/g, '&').replace(/\\\//g, '/');
  try { s = decodeURIComponent(s); } catch (e) {}
  let m;
  if ((m = s.match(/-c-(\d+)\.html/i)) || (m = s.match(/["'{,&?\s](?:cat_id|category_id|cate_id)["']?\s*[:=]\s*["']?(\d{2,})/i))) return '/x-c-' + m[1] + '.html';
  if ((m = s.match(/-sc-([0-9a-z]+)\.html/i)) || (m = s.match(/["'{,&?\s](?:select_id|sc_id)["']?\s*[:=]\s*["']?([0-9a-z]{4,})/i))) return '/x-sc-' + m[1] + '.html';
  if ((m = s.match(/\/pdsearch\/([^/"'?&]+)/i))) return '/pdsearch/' + encodeURIComponent(m[1].trim()) + '/';
  return '';
}

// كلمة بحث أو رابط ← { path, params } أو { error } أو { share } (رابط تطبيق لازم يتحوّل)
function target(q) {
  const s = String(q || '').trim();
  if (!s) return { error: 'اكتب كلمة بحث أو الصق رابط تصنيف من شي إن' };
  const link = (s.match(/https?:\/\/[^\s"'<>]+/) || [])[0];
  if (!link) {
    const word = s.replace(/\s+/g, ' ').slice(0, 80);
    return { path: '/pdsearch/' + encodeURIComponent(word) + '/', params: new URLSearchParams() };
  }
  let u;
  try { u = new URL(link); } catch (e) { return { error: 'الرابط مش مفهوم' }; }
  if (!isShein(u.hostname)) return { error: 'الرابط لازم يكون من شي إن — أو اكتب كلمة بحث' };
  if (/-p-\d+\.html/i.test(u.pathname)) return { error: 'هاد رابط منتج واحد — للمنتج الواحد استعمل «منتج جديد». هون رابط تصنيف أو كلمة بحث' };
  const path = pathOf(u);
  if (path) {
    const params = new URLSearchParams(u.search);
    ['page', 'max_price', 'limit'].forEach(k => params.delete(k));
    [...params.keys()].filter(k => /^_x_tr_/.test(k)).forEach(k => params.delete(k));
    return { path, params };
  }
  if (isShare(u.hostname)) return { share: u.href };
  return { error: 'هالرابط مش رابط تصنيف أو بحث من شي إن — افتح التصنيف بموقع شي إن وانسخ رابطه، أو اكتب كلمة بحث' };
}

// كائن JSON كامل بيبلّش عند i
function jsonAt(s, i) {
  while (i < s.length && /\s/.test(s[i])) i++;
  let depth = 0, inStr = false, esc = false;
  for (let k = i; k < s.length; k++) {
    const c = s[k];
    if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === '{' || c === '[') depth++;
    else if ((c === '}' || c === ']') && --depth === 0) return JSON.parse(s.slice(i, k + 1));
  }
  return null;
}

// صفحة القائمة ← المنتجات (الرقم، الاسم، سعر البيع والأصلي بالدينار، الصورة، التصنيف، المخزون)
function parseList(html) {
  const s = String(html || ''), key = 'var gbRawData = ', i = s.indexOf(key);
  if (i < 0) return null;
  let raw;
  try { raw = jsonAt(s, i + key.length); } catch (e) { return null; }
  const r = (raw && raw.results) || {}, list = ((r.bffProductsInfo || {}).products) || [];
  const ci = r.cat_info || {};
  const amt = p => { const n = parseFloat(p && p.amount); return n > 0 ? n : null; };
  const cur = p => (String((p && p.amountWithSymbol) || '').match(/[A-Z]{3}/) || [''])[0];
  const items = list.filter(p => p && /^\d{4,}$/.test(String(p.goods_id || ''))).map(p => ({
    id: String(p.goods_id),
    title: String(p.goods_name || '').replace(/\s+/g, ' ').trim(),
    sale: amt(p.salePrice),
    retail: amt(p.retailPrice) || amt(p.salePrice),
    currency: cur(p.retailPrice) || cur(p.salePrice),
    image: p.goods_img ? (String(p.goods_img).startsWith('//') ? 'https:' + p.goods_img : String(p.goods_img)) : '',
    cat: String(p.cat_id || ''),
    spu: String(p.spu || p.productRelationID || ''),
    inStock: p.soldOutStatus !== true && String(p.stock) !== '0' && Number(p.is_on_sale) !== 0
  }));
  const limit = Number(ci.limit) || PER_PAGE, sum = Number(r.sum) || 0, reach = Number(r.sumForPage) || sum;
  return { items, total: sum, page: Number(ci.page) || 1, maxPage: Math.max(1, Math.ceil(Math.min(sum || reach, reach || sum) / limit)), type: ci.type || '' };
}

async function resolveShare(url) {
  try {
    const r = await timedFetch(url, { headers: { 'User-Agent': UA_PREVIEW, 'Accept-Language': 'ar,en;q=0.5' } }, 5000);
    const html = await r.text();
    const deeplink = (html.match(/id=["']deeplink["'][^>]*value=["']([^"']+)["']/i) || html.match(/value=["']([^"']+)["'][^>]*id=["']deeplink["']/i) || [])[1] || '';
    return pathInText(r.url) || pathInText(deeplink) || pathInText(html);
  } catch (e) { return ''; }
}

exports.handler = async (event) => {
  try {
    if (event.httpMethod !== 'GET') return reply(405, { ok: false, error: 'method not allowed' });
    const h = event.headers || {};
    if (!(await isSignedIn(h.authorization || h.Authorization))) return reply(401, { ok: false, error: 'سجّل الدخول أولاً' });

    const q = event.queryStringParameters || {};
    const max = Math.round(parseFloat(q.max) * 100) / 100;
    if (!(max > 0 && max <= 1000)) return reply(400, { ok: false, error: 'اكتب أعلى سعر بالدينار (مثلاً 2.5)' });
    const page = Math.max(1, Math.min(50, parseInt(q.page, 10) || 1));

    let t = target(q.q);
    if (t.share) {
      const path = await resolveShare(t.share);
      if (!path) return reply(200, { ok: false, error: 'رابط التطبيق ما فيه تصنيف — افتح التصنيف بموقع شي إن وانسخ رابطه، أو اكتب كلمة بحث' });
      t = { path, params: new URLSearchParams() };
    }
    if (t.error) return reply(200, { ok: false, error: t.error });

    const params = new URLSearchParams(t.params);
    if (!params.get('sort')) params.set('sort', SORT_TOP);
    params.set('max_price', String(max));
    params.set('limit', String(PER_PAGE));
    params.set('page', String(page));
    const url = PROXY + t.path + '?' + params.toString() + '&' + TR;

    // محاولتين ضمن وقت الدالة (Netlify بيقطعها بعد 10 ثواني)
    const t0 = Date.now(), left = () => BUDGET_MS - (Date.now() - t0);
    let html = '', netErr = null;
    for (let n = 0; n < 2 && !html && left() > 2500; n++) {
      try {
        const res = await timedFetch(url, { headers: { 'User-Agent': UA_PREVIEW, 'Accept': 'text/html,*/*;q=0.8', 'Accept-Language': 'ar,en;q=0.5', 'Cookie': 'currency=JOD' } }, Math.min(6500, left() - 300));
        const body = await res.text();
        if (res.ok && body.includes('var gbRawData')) html = body;
        else if (/\/risk\/challenge|captcha_type/i.test(body.slice(0, 20000)) || /\/risk\/challenge/.test(res.url || '')) return reply(200, { ok: false, error: 'شي إن طلب تحقق حالياً — جرّب بعد شوي' });
        netErr = null;
      } catch (e) { netErr = e; }
    }
    if (!html && netErr) return reply(200, { ok: false, error: 'ما وصلنا لشي إن (' + (netErr.name === 'AbortError' ? 'تأخر الرد' : 'خطأ بالشبكة') + ') — جرّب مرة تانية' });
    const L = html ? parseList(html) : null;
    if (!L) return reply(200, { ok: false, error: 'ما وصلت قائمة المنتجات من شي إن — جرّب مرة تانية' });
    if (L.items.length && L.items.some(x => x.currency && x.currency !== 'JOD')) return reply(200, { ok: false, error: 'الأسعار وصلت مش بالدينار — جرّب مرة تانية' });

    const over = L.items.filter(x => !(x.retail > 0 && x.retail <= max + 1e-9)).length;
    const soldOut = L.items.filter(x => x.retail > 0 && x.retail <= max + 1e-9 && !x.inStock).length;
    const items = L.items.filter(x => x.retail > 0 && x.retail <= max + 1e-9 && x.inStock)
      .map(x => ({ id: x.id, spu: x.spu, title: x.title, sale: x.sale, retail: x.retail, image: x.image, cat: x.cat, url: 'https://jo.shein.com/x-p-' + x.id + '.html' }));
    return reply(200, { ok: true, page, total: L.total, maxPage: L.maxPage, type: L.type, currency: 'JOD', max, items, skipped: { overPrice: over, soldOut } });
  } catch (e) {
    return reply(200, { ok: false, error: 'خطأ غير متوقع: ' + (e && e.message || e) });
  }
};

// للاختبارات
exports._t = { target, pathOf, pathInText, parseList, jsonAt };
