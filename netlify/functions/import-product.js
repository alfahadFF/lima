// netlify/functions/import-product.js
// جلب صفحة منتج من شي إن / تيمو واستخراج بياناتها — بلا أي خدمة مدفوعة.
//
// شي إن (مُختبر فعليًا على us / ar / m.shein.com):
//   • طلب يدّعي أنه متصفح كروم   → يتحوّل غالبًا إلى /risk/challenge (تحقق بشري) — أحيانًا يمرّ أول مرة فقط.
//   • طلب ببصمة بوت معاينة الروابط (Twitterbot — نفس ما يرسله تويتر/تيليجرام لعرض معاينة الرابط)
//     → الصفحة كاملة: JSON-LD + gbRawData = الاسم والسعر والصور والمقاسات والألوان.
//   • روابط المشاركة من التطبيق صفحة وسيطة صغيرة (اسم + صورة واحدة) تحوّل المتصفح بالجافاسكربت:
//       onelink.shein.com/..     → رقم المنتج في  <input id="deeplink" value="sheinlink://applink/goods?data={goods_id}">
//       api-shein.shein.com/h5/sharejump/appjump → رقم المنتج في  shareInfo.id  (shareType = 8)
//     → نأخذ الرقم ونجلب صفحة المنتج.
//   • متجرنا بيشتري من شي إن الأردن ← أي رابط شي إن (مشاركة / ar / us / m …) ← رقم المنتج ← صفحته بـ jo.shein.com
//     (بالعربي وبالدينار — نفس اللي بيشوفه بالتطبيق، ولوحة الإدارة بتحوّله للدولار): منها السعر الأصلي وأسعار الخيارات والمخزون.
//     صفحة الأردن ما فيها وصف للمنتج ← الوصف من ar.shein.com.
//     المنتج مش موجود بشي إن الأردن ← بياناته من ar/us بدون سعر (notJo) — ما منحط سعر من غير متجر.
// تيمو: الصفحة تُرجع العنوان ووسوم meta، والسعر والألوان تُحمّل بالجافاسكربت → استخراج جزئي.

const { fromHtml, cleanUrl, sourceOf, tidyImage } = require('../../extract.js');

// مفتاح anon علني بطبيعته (نفسه الموجود في config.js) — يُستخدم فقط للتحقق من جلسة الأدمن.
const SB_URL = process.env.SUPABASE_URL || 'https://gvbogfyfmkohepmukqmw.supabase.co';
const SB_KEY = process.env.SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imd2Ym9nZnlmbWtvaGVwbXVrcW13Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTIxODU3NDksImV4cCI6MjEwNzc2MTc0OX0.A-84w91IS7XZbNlWRRBdXCpoMJFgcfGP8LKYdJqSNV0';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const UA_PREVIEW = 'Twitterbot/1.0';   // بوت معاينة الروابط — شي إن تعطيه الصفحة كاملة بلا تحقق
const BUDGET_MS = 9000;                // حد دوال Netlify 10 ثوانٍ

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

async function timedFetch(url, opts = {}, ms = 20000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    return await fetch(url, { ...opts, signal: ctl.signal, redirect: 'follow' });
  } finally { clearTimeout(t); }
}

async function fetchPage(target, ua = UA, ms = 20000, extra = {}) {
  const headers = Object.assign(ua === UA ? {
    'User-Agent': UA,
    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'Accept-Language': 'en-US,en;q=0.9,ar;q=0.8',
    'Cache-Control': 'no-cache',
    'Sec-Fetch-Dest': 'document',
    'Sec-Fetch-Mode': 'navigate',
    'Sec-Fetch-Site': 'none',
    'Sec-Fetch-User': '?1',
    'Upgrade-Insecure-Requests': '1',
    'sec-ch-ua': '"Chromium";v="131", "Not_A Brand";v="24"',
    'sec-ch-ua-mobile': '?0',
    'sec-ch-ua-platform': '"Windows"'
  } : {
    'User-Agent': ua,
    'Accept': 'text/html,application/xhtml+xml,*/*;q=0.8',
    'Accept-Language': 'en-US,en;q=0.9,ar;q=0.8'
  }, extra);
  const r = await timedFetch(target, { headers }, ms);
  return { status: r.status, html: await r.text(), finalUrl: r.url || target };
}

// رابط مشاركة من تطبيق شي إن؟ (onelink / appjump / shein.top)
function isShareLink(u) {
  let h = '', path = '';
  try { const x = new URL(u); h = x.hostname.toLowerCase(); path = x.pathname; } catch (e) { return false; }
  return h === 'onelink.shein.com' || /(^|\.)shein\.top$/.test(h) || (/(^|\.)api-shein\.shein\.com$/.test(h) && /\/sharejump\//i.test(path));
}

const unent = v => String(v).replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'");

// كائن JSON يبدأ بعد «name =» (بموازنة الأقواس)
function jsonAfter(html, name) {
  const i = html.indexOf(name);
  if (i < 0) return null;
  const j = html.indexOf('{', i);
  if (j < 0 || j - i > 40) return null;
  let depth = 0, inStr = false, esc = false;
  for (let k = j; k < Math.min(html.length, j + 300000); k++) {
    const c = html[k];
    if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) { try { return JSON.parse(html.slice(j, k + 1)); } catch (e) { return null; } }
  }
  return null;
}

// رقم المنتج من صفحة المشاركة الوسيطة
function shareGoodsId(html) {
  const s = String(html || '');
  // onelink: <input id="deeplink" value="sheinlink://applink/goods?data=%7B%22goods_id%22%3A%2277417590%22...">
  const dl = s.match(/id="deeplink"\s+value="([^"]+)"/i);
  if (dl) {
    const v = unent(dl[1]);
    const m = v.match(/[?&]data=([^&]+)/);
    if (m) { try { const d = JSON.parse(decodeURIComponent(m[1])); if (/^\d{5,}$/.test(String(d.goods_id || ''))) return String(d.goods_id); } catch (e) {} }
    let dec = v; try { dec = decodeURIComponent(v); } catch (e) {}
    const m2 = dec.match(/goods_id"?\s*[:=]\s*"?(\d{5,})/);
    if (m2) return m2[1];
  }
  // appjump: shareInfo = {..."shareType":8,..."id":"77417590",...}
  const info = jsonAfter(s, 'shareInfo');
  if (info) {
    if (/^\d{5,}$/.test(String(info.goodsId || ''))) return String(info.goodsId);
    if (Number(info.shareType) === 8 && /^\d{5,}$/.test(String(info.id || ''))) return String(info.id);
  }
  // رابط منتج صريح داخل الصفحة (input id="url")
  const u = s.match(/id="url"\s+value="([^"]+)"/i);
  if (u) { const m3 = unent(u[1]).match(/-p-(\d{5,})/); if (m3) return m3[1]; }
  return '';
}

// صفحة المنتج برقمه من شي إن الأردن (منها السعر والمخزون)، ومعها بالتوازي الموقع العربي للوصف (صفحة الأردن بلا وصف).
// المنتج مش بشي إن الأردن ← العربي ثم الأمريكي (jo: false ← بدون سعر)
const JO = 'https://jo.shein.com', AR = 'https://ar.shein.com', US = 'https://us.shein.com';
async function sheinById(id, extra, timeLeft) {
  const get = async (site) => {
    if (timeLeft() < 1500) return null;
    try {
      const p = await fetchPage(site + '/x-p-' + id + '.html', UA_PREVIEW, Math.min(timeLeft(), 6000), extra);
      if (p.status >= 400 || classify(p.html, p.finalUrl) !== 'ok') return null;   // 404 = المنتج مش بهالموقع
      const d = fromHtml(p.html, p.finalUrl);
      return d.ok && d.title && (d.price != null || d.skus.length) ? { page: p, data: d } : null;
    } catch (e) { return null; }
  };
  const joP = get(JO), arP = get(AR);
  const jo = await joP;
  if (jo) {
    if (!jo.data.description) {
      const ar = await arP;
      if (ar && ar.data.description) { jo.data.description = ar.data.description; jo.data.notes = jo.data.notes.filter(n => !/وصف/.test(n)); }
    }
    return Object.assign(jo, { jo: true });
  }
  const other = (await arP) || (await get(US));
  return other ? Object.assign(other, { jo: false }) : null;
}

/* ---------- تيمو: نفس مبدأ شي إن — تيمو الأردن (بالعربي والدينار) ----------
   صفحة المنتج الكاملة (JSON-LD: الاسم، السعر، الصور، المخزون، التصنيف) تيمو بيعطيها لزواحف محركات البحث بس،
   وبيحظر عنوان السيرفر بعد كم طلب (حتى صفحة المتصفح بتصير فاضية بلا اسم).
   ← منطلبها عبر بروكسي ترجمة غوغل (الطلب بيوصل تيمو من عناوين غوغل — ما بتنحظر)، وإذا ما زبط ← مباشرة من السيرفر.
   الخيارات (لون/مقاس/سعر ومخزون كل خيار/صور كل لون) من window.rawData لما تيمو يحطها بالصفحة (بعض المنتجات).
   المنتج مش بتيمو الأردن ← الموقع العام (اسم وصور بلا سعر، متل شي إن). */
const TEMU = 'https://www.temu.com';
const temuProxy = path => 'https://www-temu-com.translate.goog' + path + '?_x_tr_sl=ar&_x_tr_tl=en&_x_tr_hl=ar&_x_tr_pto=wapp';
const NEXUS = 'Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.6778.204 Mobile Safari/537.36';
const TEMU_BOT = {
  bingm: NEXUS + ' (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)',   // موبايل ← الصفحة كاملة مع الخيارات
  bing: 'Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)',
  gbm: NEXUS + ' (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',      // البروكسي بيرفض Googlebot ← مباشرة بس
  gb: 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
  view: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36'
};
// [عبر البروكسي؟, الزاحف] بالترتيب — منوقف عند أول صفحة فيها المنتج (عادةً أول طلب)
const TEMU_TRIES = { jo: [[1, 'bingm'], [1, 'bing'], [0, 'gbm'], [0, 'gb']], world: [[1, 'bingm'], [1, 'bing'], [0, 'gb']] };
const temuId = u => { const s = String(u || ''); return ((s.match(/(?:^|[\/-])g-(\d{6,})\.html/) || s.match(/[?&]goods_id=(\d{6,})/) || [])[1]) || ''; };
// JSON-LD Product (السعر فيه بالدينار نفسه) — صفحة بدونه مرفوضة (الأرقام المدمجة بالصفحة بالفلس: 5330 = 5.33)
function temuLd(html) {
  for (const m of String(html || '').matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/g)) {
    let d; try { d = JSON.parse(m[1]); } catch (e) { continue; }
    if (d && d['@type'] === 'Product') return d;
  }
  return null;
}
async function temuById(id, timeLeft) {
  const get = async (site) => {
    for (const [proxy, bot] of TEMU_TRIES[site ? 'jo' : 'world']) {
      if (timeLeft() < 1500) return null;
      const path = site + '/x-g-' + id + '.html', url = TEMU + path;
      try {
        const p = await fetchPage(proxy ? temuProxy(path) : url, TEMU_BOT[bot], Math.min(timeLeft() - 300, 3500), { 'Accept-Language': 'ar,en;q=0.5' });
        if (p.status >= 400 || !temuLd(p.html)) continue;   // صفحة عامة: حظر، أو المنتج مش بهالبلد
        const d = fromHtml(p.html, url);
        if (d.ok && d.title && d.price != null) return { page: Object.assign({}, p, { finalUrl: url }), data: d, via: (proxy ? 'proxy:' : '') + bot };
      } catch (e) {}
    }
    return null;
  };
  const jo = await get('/jo');
  if (jo) return Object.assign(jo, { jo: true });
  const other = await get('');
  return other ? Object.assign(other, { jo: false }) : null;
}
// تيمو ما عطى صفحة المنتج ← على الأقل اسمه بالعربي (عنوان صفحة تيمو الأردن، عبر البروكسي)، أو إنو المنتج موقوف
async function temuTitle(id, timeLeft) {
  if (timeLeft() < 1200) return {};
  try {
    const p = await fetchPage(temuProxy('/jo/x-g-' + id + '.html'), TEMU_BOT.view, Math.min(timeLeft() - 300, 3000), { 'Accept-Language': 'ar,en;q=0.5' });
    const t = unent(((p.html.match(/<title[^>]*>([^<]*)<\/title>/i) || [])[1] || '')).replace(/[\u200e\u200f\u061c]/g, '').replace(/\s*[-|]\s*Temu\s*$/i, '').replace(/\s+/g, ' ').trim();
    if (/تم إيقاف هذا المنتج|no longer available|discontinued/i.test(t)) return { gone: true };
    return /^temu\b/i.test(t) || t.length < 4 ? {} : { title: t };
  } catch (e) { return {}; }
}
// كائن JSON كامل بيبلّش عند i (window.rawData={...};)
function jsonAt(s, i) {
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
/* خيارات تيمو من window.rawData: كل خيار بلونه ومقاسه وسعره العادي (بدون العروض) ومخزونه، وصور كل لون.
   الأسعار هناك بأصغر وحدة (فلس) ← منقسم على 10^n اللي بيطابق السعر المكتوب جنبه «5.33 د.أ.»، وإذا ما تطابق ← الخيارات بلا أسعار. */
function temuOptions(html, data) {
  const s = String(html || ''), i = s.indexOf('window.rawData=');
  if (i < 0) return null;
  let st;
  try { st = ((jsonAt(s, i + 'window.rawData='.length) || {}).store) || {}; } catch (e) { return null; }
  const g = st.goods || {}, list = (Array.isArray(st.sku) ? st.sku : []).filter(k => k && Array.isArray(k.specs));
  if (!list.length) return null;
  if (String((st.localInfo || {}).currency || data.currency || '').toUpperCase() !== String(data.currency || '').toUpperCase()) return null;
  const clean = v => String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
  const num = t => { const m = String(t || '').replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/٫/g, '.').match(/\d+(?:\.\d+)?/); return m ? parseFloat(m[0]) : null; };
  const regular = k => Math.max(Number(k.normalPrice) || 0, Number(k.salePrice) || 0);   // السعر العادي، مش سعر العرض
  let div = null;
  for (const k of list) {
    const shown = num(k.normalPriceStr) || num((k.salePriceRich || []).map(x => x && x.text).join('')), raw = Number(k.normalPrice) || Number(k.salePrice);
    if (shown > 0 && raw > 0) { div = [1, 10, 100, 1000].find(x => Math.abs(raw / shown / x - 1) < 0.02) || null; break; }
  }
  const priceOf = k => div && regular(k) > 0 ? Math.round(regular(k) / div * 1000) / 1000 : null;
  const isColor = x => x.specKeyId === 1001 || /لون|colou?r/i.test(x.specKey || '');
  const isSize = x => x.specKeyId === 3001 || /مقاس|قياس|حجم|size/i.test(x.specKey || '');
  // أسماء الألوان من مجموعات الألوان (اسمها الكامل) — وبلا أقواس الزينة «【أسود】» إذا ما بتتكرر
  const skc = Array.isArray(g.skc) ? g.skc : [], skcName = new Map(skc.map(c => [c.specId, clean(c.specValue)]));
  const named = new Map();
  const nameOf = x => { const id = x.specValueId; const v = (isColor(x) && skcName.get(id)) || clean(x.specValue); if (!named.has(v)) named.set(v, v.replace(/^[\s【\[「『]+|[\s】\]」』]+$/g, '') || v); return v; };
  const rows = list.map(k => {
    const r = { color: null, size: null, model: null, key: null, price: priceOf(k), inStock: (k.stockQuantity == null ? true : Number(k.stockQuantity) > 0) && k.isOnsale !== 0 && g.isOnsale !== 0 };
    const extra = [];
    k.specs.forEach(x => {
      const v = nameOf(x);
      if (isColor(x) && r.color == null) r.color = v;
      else if (isSize(x) && r.size == null) r.size = v;
      else { extra.push(v); r.key = r.key || clean(x.specKey); }
    });
    if (extra.length) r.model = extra.join(' / ');
    return r;
  });
  // بلا أقواس الزينة إلا إذا صار اسمين متل بعض
  const counts = new Map(); [...named.values()].forEach(v => counts.set(v, (counts.get(v) || 0) + 1));
  const fix = v => v == null ? v : (counts.get(named.get(v)) === 1 ? named.get(v) : v);
  rows.forEach(r => { r.color = fix(r.color); r.size = fix(r.size); r.model = r.model && r.model.split(' / ').map(fix).join(' / '); });
  // المخزون: إذا صفحة المنتج (JSON-LD) بتقول متوفر وكل الخيارات «0» ← منصدّق الصفحة (ما منخلّي المنتج كلو نافد بالغلط)
  const ldIn = !((data.skus || [])[0] && data.skus[0].inStock === false);
  if (ldIn && rows.every(r => !r.inStock)) rows.forEach(r => { r.inStock = true; });
  const uniq = a => [...new Set(a.filter(v => v != null && v !== ''))];
  const prices = rows.map(r => r.price).filter(v => v != null);
  let base = prices.length ? Math.min(...prices) : null;
  // تأكيد: أرخص خيار لازم يطابق سعر الصفحة (أو أغلى منه إذا في عرض) — غير هيك ← بلا أسعار خيارات
  if (base == null || data.price == null || base < data.price * 0.98 || base > data.price * 3) { base = null; rows.forEach(r => { r.price = null; }); }
  const out = {
    colors: uniq(rows.map(r => r.color)), sizes: uniq(rows.map(r => r.size)), models: uniq(rows.map(r => r.model)),
    modelName: (rows.find(r => r.key) || {}).key || '',
    skus: rows.map(r => ({ color: r.color, size: r.size, model: r.model, price: r.price, inStock: r.inStock })),
    colorGallery: {}, colorImages: {}
  };
  if (out.models.length < 2) { out.models = []; out.modelName = ''; out.skus.forEach(v => { v.model = null; }); }
  if (base != null) out.price = base;
  // صور كل لون (مجموعة اللون بتيمو) ← بتنعلّم باللون والمتجر بيعرضها لما الزبون يختاره
  const imgs = a => uniq((Array.isArray(a) ? a : []).map(x => x && x.url).filter(u => /^https?:\/\//.test(u || '')));
  if (rows.some(r => r.color)) skc.forEach(c => {
    const col = fix(skcName.get(c.specId)), gal = imgs(c.gallery);
    if (col && gal.length && out.colors.includes(col)) { out.colorGallery[col] = gal; out.colorImages[col] = gal[0]; }
  });
  const main = imgs(g.gallery);
  if (main.length) out.images = main;
  return out;
}
// وصف المنتج: تفاصيله (الخامة/النقشة) — وصف تيمو نفسه هو الاسم + «بأقل سعر في Temu» (اسم الموقع ما بيظهر للزباين)
function temuDetails(html) {
  const d = temuLd(html);
  if (!d) return '';
  const lines = [];
  const add = (label, v) => { v = unent(Array.isArray(v) ? v.join('، ') : v || '').replace(/\s+/g, ' ').trim(); if (v && v.length <= 120 && !/temu|تيمو/i.test(v)) lines.push(label + ': ' + v); };
  add('الخامة', d.material); add('النقشة', d.pattern);
  return lines.join('\n');
}

// حماية من «الأسعار المضروبة»: لما شي إن يشك إن السيرفر بوت (جلب كتير ورا بعض) بيعطيه أسعار مضروبة ×2–4 بدل الحقيقية
// (صار بـ 12-19: نفس الصندل 3.80 د.أ ← 10.56). أسعار شي إن الأردن الحقيقية بالدينار دايمًا مضاعفات 0.1 (1.20، 3.80، 4.70…)
// والمضروبة لا (4.46، 10.56…) ← منفحص كل أسعار المنتج + منتج مرجعي (قلادة 20832643) بنفس اللحظة.
// أي سعر مش مضاعف 0.1 ← ما منعطي ولا سعر (badPrice) بدل ما ينحفظ سعر غلط.
const CANARY = '20832643';
const tenth = x => x != null && isFinite(x) && Math.abs(x * 10 - Math.round(x * 10)) < 1e-6;
async function canaryOk(extra, timeLeft) {
  try {
    if (timeLeft() < 2500) return null;
    const p = await fetchPage(JO + '/x-p-' + CANARY + '.html', UA_PREVIEW, Math.min(5000, timeLeft() - 500), extra);
    if (p.status >= 400 || classify(p.html, p.finalUrl) !== 'ok') return null;   // المرجع مش متاح ← ما منحكم فيه
    const d = fromHtml(p.html, p.finalUrl);
    if (!d.ok || d.price == null || String(d.currency || '').toUpperCase() !== 'JOD') return null;
    return tenth(d.price);
  } catch (e) { return null; }
}
const BAD_PRICE = 'شي إن عم يعطي أسعار غلط حالياً (من كترة الجلب ورا بعض) — استنى شوي وجرّب مرة تانية، أو اكتب السعر بالدينار من التطبيق';

// نقشات/ألوان شي إن: كل نقشة منتج مستقل (goods_id) بسعره — قائمتها في mainSaleAttribute.info بصفحة المنتج.
// نأخذ القائمة التي تحتوي المنتج الحالي فقط (الصفحة فيها قوائم أخرى لمنتجات مقترحة).
function sheinPatterns(html, curId) {
  const s = String(html || '');
  if (!curId) return [];
  let info = null;
  for (let from = 0, n = 0; n < 8; n++) {
    const i = s.indexOf('"mainSaleAttribute"', from);
    if (i < 0) break;
    from = i + 20;
    const m = jsonAfter(s.slice(i, i + 300000), '"mainSaleAttribute"');
    const list = m && Array.isArray(m.info) ? m.info : null;
    if (list && list.some(x => String(x && x.goods_id) === curId)) { info = list; break; }
  }
  const out = [], count = {};
  for (const x of info || []) {
    const id = String((x && x.goods_id) || ''), name = String((x && x.attr_value) || '').trim();
    if (!/^\d{5,}$/.test(id) || !name || out.some(p => p.id === id)) continue;
    count[name] = (count[name] || 0) + 1;                       // نقشتان بنفس الاسم ← «الاسم (2)» حتى يختار الزبون بينهما
    // صورة النقشة الرئيسية: هي اللي بتتبدّل لها الصورة لما الزبون يختار النقشة (مثل شي إن)
    out.push({ id, name: count[name] > 1 ? name + ' (' + count[name] + ')' : name, img: tidyImage(x.goods_image) || null });
  }
  return out;
}

// موقع الصفحة نفسها لجلب باقي النقشات بنفس اللغة: https://ar.shein.com أو https://m.shein.com/ar
function siteOf(u) {
  try {
    const x = new URL(u), seg = x.pathname.split('/')[1] || '';
    return x.origin + (/^m\./i.test(x.hostname) && /^[a-z]{2,3}$/i.test(seg) ? '/' + seg : '');
  } catch (e) { return 'https://ar.shein.com'; }
}

// كل خيارات المنتج بأسعارها ومخزونها:
//   • داخل الصفحة: كل خيار (مقاس، أو خيار باسم خاص مثل «لون العدسات») له سعره في JSON-LD
//   • النقشات الأخرى منتجات مستقلة ← نجلب صفحاتها بالتوازي (ضمن مهلة الدالة) ونضيف خياراتها
const MAX_PATTERNS = 16;
async function sheinOptions(page, data, extra, timeLeft) {
  const curId = (String(page.finalUrl || '').match(/-p-(\d{5,})/) || [])[1] || '';
  const pats = sheinPatterns(page.html, curId);
  const cur = pats.find(p => p.id === curId);
  const pages = [{ name: cur ? cur.name : '', d: data }];
  if (pats.length > 1) {
    const site = siteOf(page.finalUrl);
    const got = await Promise.all(pats.filter(p => p !== cur).slice(0, MAX_PATTERNS).map(async p => {
      if (timeLeft() < 2000) return null;
      try {
        const pg = await fetchPage(site + '/x-p-' + p.id + '.html', UA_PREVIEW, Math.min(5000, timeLeft() - 800), extra);
        if (classify(pg.html, pg.finalUrl) !== 'ok') return null;
        const d = fromHtml(pg.html, pg.finalUrl);
        return d.ok && d.price != null && d.currency === data.currency ? { name: p.name, d } : null;
      } catch (e) { return null; }   // نقشة ما وصلت ← ما نعرضها بسعر غلط
    }));
    got.forEach(g => { if (g) pages.push(g); });
  }
  // كل لون (نقشة) بصوره وعنوانه متل شي إن: المتجر بيبدّل الصور والعنوان والوصف حسب اللون المختار
  const skus = [], owner = new Map(), colorImages = {}, colorGallery = {}, colorTitles = {};
  const imgOf = {}; pats.forEach(p => { if (p.img) imgOf[p.name] = p.img; });
  for (const { name, d } of pages) {
    const pattern = name || d.groupColor || (d.colors || [])[0] || null;
    const pimg = imgOf[name] || (d.images || [])[0] || null;
    const list = (d.skus || []).length ? d.skus : [{ color: null, size: null, price: d.price, inStock: true }];
    for (const v of list) {
      // خيار باسم خاص داخل النقشة (مثل «لون العدسات») ← اسمه، وإلا اسم النقشة
      let color = v.color && v.color !== d.groupColor ? v.color : pattern;
      const model = v.model || null;   // الخيار التالت (نوع الموديلات)
      const k = () => (color || '') + '|' + (v.size || '') + '|' + (model || '');
      if (owner.has(k()) && owner.get(k()) !== pattern && pattern) color = (color || '') + ' (' + pattern + ')';   // نفس الاسم في نقشتين
      if (owner.has(k())) continue;
      owner.set(k(), pattern);
      skus.push({ color: color || null, size: v.size || null, model, price: v.price != null ? v.price : d.price, inStock: v.inStock !== false,
        ...(v.image ? { image: v.image } : {}) });   // صورة الخيار (موديل…)
      if (color && pimg && pats.length > 1) colorImages[color] = pimg;
      if (color && pats.length > 1) { colorGallery[color] = (d.images || []).slice(0, 12); if (d.title) colorTitles[color] = d.title; }
    }
  }
  return { skus, total: Math.max(1, pats.length), priced: pages.length, colorImages, colorGallery, colorTitles,
    modelName: pages.map(x => x.d.modelName).find(Boolean) || '' };
}

// تصنيف ما وصل إلينا: صفحة منتج حقيقية / تحقق بشري / حجب صريح
function classify(html, finalUrl) {
  const head = String(html || '').slice(0, 8000);
  if (/(\/risk\/challenge|captcha_type=)/i.test(finalUrl || '')) return 'challenge';
  if (/(captcha-delivery|_Incapsula_|px-captcha|cf-mitigated|Reference #\d|Access Denied|Please verify you are a human|Security verification|Just a moment)/i.test(head)) return 'challenge';
  if (!html || html.length < 500) return 'empty';
  return 'ok';
}

const HINTS = {
  challenge: 'الموقع طلب تحققًا بشريًا (شي إن يفعل هذا مع كل طلب من خادم). هذا ليس خطأً في متجرك — استخدم «زر السحب» أو «لصق نص الصفحة»، وكلاهما مجاني ويعمل من متصفحك.',
  empty: 'وصل رد فارغ من الموقع. جرّب مرة أخرى، أو استخدم «زر السحب».',
  partial: 'استخرجنا جزءًا من البيانات. السعر والألوان في تيمو تُحمّل بالجافاسكربت، فأكملها يدويًا أو استخدم «زر السحب».'
};

exports.handler = async (event) => {
  try {
    if (event.httpMethod !== 'GET') return reply(405, { error: 'method not allowed' });
    const h = event.headers || {};
    if (!(await isSignedIn(h.authorization || h.Authorization))) return reply(401, { error: 'سجّل الدخول أولاً' });

    const q = event.queryStringParameters || {};
    const cleaned = cleanUrl(q.url);
    if (!cleaned) return reply(400, { error: 'الرابط غير صالح. الصق رابط منتج كامل يبدأ بـ https://' });
    cleaned.url = cleaned.url.replace(/^http:\/\//i, 'https://');   // روابط مشاركة التطبيق تبدأ أحيانًا بـ http
    if (!/^https:/.test(cleaned.url)) return reply(400, { error: 'الرابط يجب أن يكون https' });

    const src = sourceOf(cleaned.url);
    const t0 = Date.now();
    const left = () => Math.max(1500, BUDGET_MS - (Date.now() - t0));

    // شي إن: بصمة معاينة الروابط أولًا (تعطي الصفحة كاملة)، ثم كروم كاحتياط
    const uas = src === 'shein' ? [UA_PREVIEW, UA] : [UA];
    // شي إن الأردن: السعر بالدينار (متل التطبيق بالضبط — لوحة الإدارة بتحوّله للدولار) وبالعربي (لغة الأسماء والفئات)
    const extra = src === 'shein' ? { Cookie: 'currency=JOD', 'Accept-Language': 'ar' } : {};
    const timeLeft = () => BUDGET_MS - (Date.now() - t0);
    let page = null, kind = 'empty', netErr = null, data = null, jo = null, tried = '';

    // شي إن: رابط فيه رقم المنتج ← صفحته بشي إن الأردن مباشرة
    const directId = src === 'shein' ? ((cleaned.url.match(/-p-(\d{5,})/) || [])[1] || '') : '';
    if (directId) {
      tried = directId;
      const got = await sheinById(directId, extra, timeLeft);
      if (got) { page = got.page; kind = 'ok'; data = got.data; jo = got.jo; }
    }

    // تيمو: رقم المنتج (من الرابط، أو رابط المشاركة بعد التحويل) ← صفحته بتيمو الأردن
    let tid = '', temuVia = '';
    if (src === 'temu') {
      tid = temuId(cleaned.url);
      if (!tid) {
        try {
          const p = await fetchPage(cleaned.url, UA, Math.min(timeLeft(), 5000));
          const tag = re => (String(p.html).match(re) || [])[1];
          tid = temuId(p.finalUrl) || temuId(tag(/<link[^>]+rel="canonical"[^>]+href="([^"]+)"/i)) || temuId(tag(/property="og:url"[^>]+content="([^"]+)"/i));
        } catch (e) {}
      }
      if (tid) {
        const got = await temuById(tid, timeLeft);
        if (got) { page = got.page; kind = 'ok'; data = got.data; jo = got.jo; temuVia = got.via; }
        else {
          // تيمو ما عطى صفحة المنتج حالياً ← الاسم بس (بلا سعر — ولا مرة سعر من غير صفحة المنتج)
          const { title, gone } = await temuTitle(tid, timeLeft);
          if (gone) return reply(200, { ok: false, reason: 'temu', gone: true, source: src, url: TEMU + '/jo/x-g-' + tid + '.html',
            error: 'هالمنتج موقوف بتيمو (ما عاد بينباع) — جرّب منتج تاني', reasons: ['المنتج موقوف بتيمو'], hint: HINTS.empty });
          if (!title) return reply(200, { ok: false, blocked: true, reason: 'temu', source: src, url: TEMU + '/jo/x-g-' + tid + '.html',
            error: 'تيمو ما رد حالياً — جرّب مرة تانية بعد دقيقة', reasons: ['ما وصلت صفحة المنتج من تيمو'], hint: HINTS.empty });
          return reply(200, { ok: true, partial: true, source: src, via: 'direct', url: TEMU + '/jo/x-g-' + tid + '.html', title, price: null, currency: null,
            images: [], colors: [], sizes: [], skus: [], categories: [], description: '', noOptions: true,
            error: 'تيمو ما عطى السعر والصور حالياً — جرّب مرة تانية بعد دقيقة' });
        }
      }
    }

    for (const ua of page ? [] : uas) {
      try {
        const p = await fetchPage(cleaned.url, ua, left(), extra);
        const k = classify(p.html, p.finalUrl);
        if (!page || k === 'ok') { page = p; kind = k; }
        if (k === 'ok') break;
      } catch (e) { netErr = netErr || e; }
      if (Date.now() - t0 > BUDGET_MS - 2000) break;
    }

    if (!page) {
      const e = netErr || new Error('no response');
      return reply(200, {
        ok: false, blocked: true, reason: 'network', source: src, url: cleaned.url,
        error: 'تعذّر الوصول إلى الموقع من الخادم',
        reasons: [e.name === 'AbortError' ? 'انتهت المهلة' : e.message],
        hint: HINTS.challenge
      });
    }

    // شي إن: رابط مشاركة، أو صفحة مش من شي إن الأردن → رقم المنتج → صفحته بشي إن الأردن
    if (!data && kind === 'ok') data = fromHtml(page.html, page.finalUrl);
    if (src === 'shein' && jo == null) {
      const id = (kind === 'ok' ? shareGoodsId(page.html) : '') || ((page.finalUrl || '').match(/-p-(\d{5,})/) || [])[1] || '';
      if (id && id !== tried) {
        const got = await sheinById(id, extra, timeLeft);
        if (got) { page = got.page; kind = 'ok'; data = got.data; jo = got.jo; }
      }
    }

    if (kind !== 'ok') {
      return reply(200, {
        ok: false,
        blocked: true,
        reason: kind,
        source: src,
        url: cleaned.url,
        error: kind === 'challenge' ? 'الموقع طلب تحققًا بشريًا' : 'لم نصل إلى صفحة المنتج',
        reasons: ['الاستجابة: ' + kind, 'الرابط النهائي: ' + page.finalUrl],
        hint: HINTS[kind] || HINTS.challenge
      });
    }

    data = data || fromHtml(page.html, page.finalUrl);
    data.via = 'direct';
    data.source = src;
    if (src === 'temu' && tid && jo != null) {
      data.url = TEMU + (jo ? '/jo' : '') + '/x-g-' + tid + '.html';
      data.description = temuDetails(page.html);
      data.fetchedVia = temuVia;
      // صور JSON-LD فيها روابط مصغّرات مكسورة («img.kwcdn.com/*/s/…» ← 404) ← بتنشال
      data.images = (data.images || []).filter(u => !String(u).includes('*'));
      // الخيارات من بيانات تيمو بس (القارئ العام بيلقط ألوان CSS «#000000» من الصفحة)
      data.colors = []; data.sizes = []; data.models = [];
      data.skus = (data.skus || []).filter(v => !v.color && !v.size).slice(0, 1);
      const op = jo ? temuOptions(page.html, data) : null;
      if (op) Object.assign(data, op); else data.noOptions = true;
      data.notes = (data.notes || []).filter(n => !/الخيارات/.test(n));
    }

    // السعر من شي إن الأردن فقط: صفحة من موقع تاني ← بدون سعر (ولا أسعار خيارات)، والأدمن بيكتبه أو بيعيد المحاولة
    if (((src === 'shein' && jo !== true) || (src === 'temu' && jo === false)) && data.ok) {
      data.price = null;
      data.skus = (data.skus || []).map(v => Object.assign({}, v, { price: null }));
      data.notJo = true;
    }

    // المنتج المرجعي بالتوازي مع جلب النقشات (للتأكد إن الأسعار مش مضروبة)
    const isJod = src === 'shein' && data.ok && jo === true && data.price != null && String(data.currency || '').toUpperCase() === 'JOD';
    const canaryP = isJod ? canaryOk(extra, timeLeft) : null;

    // شي إن: كل خيار/نقشة بسعره ومخزونه
    if (src === 'shein' && data.ok && data.price != null && (data.skus || []).length) {
      const op = await sheinOptions(page, data, extra, () => BUDGET_MS - (Date.now() - t0)).catch(() => null);
      if (op && op.skus.length) {
        const uniq = a => [...new Set(a.filter(Boolean))];
        data.skus = op.skus;
        data.colors = uniq(op.skus.map(v => v.color));
        data.sizes = uniq(op.skus.map(v => v.size));
        data.models = uniq(op.skus.map(v => v.model));
        data.modelName = data.models.length ? (op.modelName || data.modelName || '') : '';
        data.patterns = { total: op.total, priced: op.priced };
        if (new Set(Object.values(op.colorImages)).size > 1) data.colorImages = op.colorImages;
        if (Object.keys(op.colorGallery).length > 1) data.colorGallery = op.colorGallery;
        const titles = Object.entries(op.colorTitles).filter(([, t]) => t && t !== data.title);   // بس العناوين المختلفة
        if (titles.length) data.colorTitles = Object.fromEntries(titles);
      }
    }

    // أسعار مضروبة؟ ← بلا أسعار (الأدمن بيعيد المحاولة أو بيكتب السعر) بدل سعر غلط
    if (isJod && data.price != null) {
      let timer;
      const can = await Promise.race([canaryP, new Promise(r => { timer = setTimeout(() => r(null), Math.max(0, timeLeft() - 200)); })]);
      clearTimeout(timer);
      const all = [data.price, ...(data.skus || []).map(v => v.price)].filter(x => x != null);
      if (!all.every(tenth) || can === false) {
        data.price = null;
        data.skus = (data.skus || []).map(v => Object.assign({}, v, { price: null }));
        data.badPrice = true;
      }
    }

    if (!data.ok) {
      data.blocked = false;
      data.error = 'وصلت الصفحة لكن ما لقينا فيها بيانات منتج';
      data.hint = HINTS.partial;
      return reply(200, data);
    }

    // استخراج جزئي: بيانات ناقصة (شائع في تيمو)
    const missing = [];
    if (data.price == null) missing.push('السعر');
    if (!data.images.length) missing.push('الصور');
    if (!data.colors.length && !data.sizes.length && src !== 'temu') missing.push('الخيارات');   // تيمو ما بيعطي الخيارات أصلاً
    if (missing.length) {
      data.partial = true;
      data.error = data.badPrice ? BAD_PRICE : data.notJo ? 'ما لقينا المنتج ب' + (src === 'temu' ? 'تيمو' : 'شي إن') + ' الأردن — اكتب السعر يدويًا أو جرّب مرة تانية'
        : 'استخراج جزئي — ناقص: ' + missing.join('، ');
      data.hint = HINTS.partial;
    }
    return reply(200, data);
  } catch (e) {
    return reply(502, { error: e.message || 'خطأ غير متوقع' });
  }
};
