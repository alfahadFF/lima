// app.js - مشترك: اتصال Supabase، الفاتورة (السلة)، أدوات صغيرة
const sb = window.supabase.createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY);
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = n => CONFIG.CURRENCY + (Math.round(Number(n) * 100) / 100).toLocaleString('en-US', { maximumFractionDigits: 2 });
const empty = m => `<p class="empty">${esc(m)}</p>`;
const configReady = () => !/YOUR-/.test(CONFIG.SUPABASE_URL + CONFIG.SUPABASE_ANON_KEY);
/* ---------- العملة: الزبون يختار ليرة سورية أو دولار (الافتراضي ليرة) ----------
   أسعار المنتجات محفوظة بالدولار. سعر الدولار بالليرة الجديدة يتجاب تلقائيًا من دالة fx-rate:
   سعر الشارع (مبيع، مش المركزي) + هامش 2.5%، وثابت لحد ما الشارع يتحرك أكتر من الهامش (مش كل نص ساعة).
   السعر بالليرة يتقرّب لفوق لأقرب 10 ليرات جديدة. */
const FX_URL = '/.netlify/functions/fx-rate', FX_TTL = 15 * 60e3, SYP_STEP = 10;
let memCur = 'SYP';
const store = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} } };
const FX = {
  rate: parseFloat(store.get('sl_fx')) || CONFIG.USD_SYP || null,      // ليرة لكل دولار
  get cur() { return !this.rate ? 'USD' : (store.get('sl_cur') || memCur) === 'USD' ? 'USD' : 'SYP'; },
  set(c) {
    memCur = c === 'USD' ? 'USD' : 'SYP'; store.set('sl_cur', memCur);
    $$('[data-cur]').forEach(b => b.setAttribute('aria-pressed', b.dataset.cur === FX.cur));
    window.dispatchEvent(new Event('currency'));                        // كل صفحة تعيد رسم أسعارها
  },
  ready: null
};
FX.ready = (async () => {
  if (store.get('sl_fx') && Date.now() - (+store.get('sl_fx_at') || 0) < FX_TTL) return;   // سعر جديد محفوظ عند الزبون
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 3500);
  try {
    const j = await (await fetch(FX_URL, { signal: ctl.signal })).json();
    const v = Number(j && j.rate);
    if (j && j.ok && v > 0) { FX.rate = v; store.set('sl_fx', v); store.set('sl_fx_at', Date.now()); }
  } catch (e) {}                                   // ما وصل ← آخر سعر محفوظ أو CONFIG.USD_SYP
  finally { clearTimeout(t); }
})();
// بالليرة: لفوق لأقرب 10 ليرات جديدة (449.88 ← 450، 450.5 ← 460، 1630 تبقى 1630)
// (الـ -1e-9 بس لخطأ الفاصلة العشرية بالحساب: 110.00000000000001 ما تصير 120)
const sypOf = usd => { const v = Math.ceil(Number(usd) * FX.rate / SYP_STEP - 1e-9) * SYP_STEP; return usd > 0 ? Math.max(SYP_STEP, v) : 0; };
const fmtSyp = n => Math.round(Number(n)).toLocaleString('en-US', { maximumFractionDigits: 0 }) + ' ل.س';
// سعر للزبون بالعملة المختارة (السعر المحفوظ بالدولار)
const showPrice = usd => FX.cur === 'SYP' ? fmtSyp(sypOf(usd)) : money(usd);
// مبلغ سطر بالفاتورة: بالليرة = سعر القطعة المقرّب × الكمية (حتى يطابق سعر صفحة المنتج)
const lineTotal = (usd, qty) => FX.cur === 'SYP' ? sypOf(usd) * qty : Math.round(usd * qty * 100) / 100;
const showAmount = n => FX.cur === 'SYP' ? fmtSyp(n) : money(n);
const cartTotal = items => items.reduce((s, it) => s + lineTotal(it.price, it.qty), 0);
const curToggle = () => !FX.rate ? '' : `<div class="curt" role="group" aria-label="العملة">`
  + `<button type="button" data-cur="SYP" aria-pressed="${FX.cur === 'SYP'}" title="ليرة سورية">ل.س</button>`
  + `<button type="button" data-cur="USD" aria-pressed="${FX.cur === 'USD'}" title="دولار">$</button></div>`;
document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('[data-cur]'); if (b) FX.set(b.dataset.cur); });
// الصور: خلفية التحميل الرمادية من شي إن («SHEIN» على رمادي) ليست صورة منتج،
// وأي صورة ما تتحمل يظهر مكانها شعار واسم «ليمار ستور»
const isJunkImg = u => /\/she_dist\/images\/|\/bg-grey[-.]|placeholder/i.test(String(u || ''));
const NOIMG = '<span class="noimg-store" role="img" aria-label="ليمار ستور"><img src="icons/logo-mark.png" alt=""><b>ليمار ستور</b></span>';
function imgFail(el) { el.onerror = null; el.insertAdjacentHTML('afterend', NOIMG); el.remove(); }
const imgOf = list => (list || []).filter(i => i && !isJunkImg(i.url)).sort((a, b) => a.sort_order - b.sort_order)[0];
const img = (url, alt = '') => !url ? '' : isJunkImg(url) ? NOIMG
  : `<img loading="lazy" referrerpolicy="no-referrer" src="${esc(String(url).split('#')[0])}" alt="${esc(alt)}" onerror="imgFail(this)">`;
/* صور الخيارات (مثل شي إن): «رابط#c=لون|لون» من صور هالألوان، و«#v=1» صورة الخيار نفسه من شي إن
   (للّون «#c=» أو الموديل «#m=» أو المقاس «#s=») ← { u: الرابط، colors، sizes، models، sku }. العلامة بعد # ما بتنرسل لسيرفر الصور. */
const dec = x => { try { return decodeURIComponent(x); } catch (e) { return x; } };
const tagVal = v => String(v).replace(/[%|#]/g, encodeURIComponent);   // القيمة جوّا العلامة (‎#1 ← %231)
const imgTag = raw => {
  const [u, ...tags] = String(raw || '').split(/#(?=[csmv]=)/), o = { u, colors: [], sizes: [], models: [], sku: false };
  tags.forEach(t => { if (t[0] === 'v') o.sku = true; else o[{ c: 'colors', s: 'sizes', m: 'models' }[t[0]]] = t.slice(2).split('|').map(dec).filter(Boolean); });
  return o;
};
/* اسم كل لون من شي إن (كل لون/نقشة منتج مستقل باسمه): محفوظ بآخر الوصف كسطور «‖اللون‖الاسم»
   ← { text: الوصف بدونها، titles: اللون ← اسمه } */
const COLOR_LINE = /^\u2016([^\u2016\n]+)\u2016(.+)$/;
function splitDesc(d) {
  const titles = new Map(), text = [];
  String(d || '').split('\n').forEach(line => { const m = COLOR_LINE.exec(line.trim()); if (m) titles.set(m[1].trim(), m[2].trim()); else text.push(line); });
  return { text: text.join('\n').trim(), titles };
}

// وصف محفوظ من شي إن: بدون سعر شي إن وسياساتها، و«ليمار ستور» بدل شي إن (نفس منطق storeDesc في extract.js)
function storeDesc(d) {
  let s = splitDesc(d).text.replace(/[ \t]+/g, ' ').trim();
  if (!s) return '';
  if (/\|\s*SHEIN\b|Free\s+(shipping|returns)/i.test(s)) return '';
  s = s.replace(/I\s+(?:discovered|found)\s+(?:some\s+)?(?:amazing|great|awesome)\s+(?:products|items)\s+(?:on|at)\s+SHEIN(?:\.com)?\s*[,،]?\s*come\s+check\s+(?:them|it)\s+out\s*!?/gi,
    'اكتشفت منتجات رائعة في ليمار ستور، تعال وتحقق منها!');
  s = s.replace(/[^.!؟?\n]*(?:الدفع عند الاستلام|شحن مجاني|الشحن المجاني|إرجاع مجاني|الإرجاع المجاني)[^.!؟?\n]*[.!؟?]?/g, ' ');
  s = s.replace(/(^|[\s(])(?:في|على)\s+(?:SHEIN(?:\.com)?|شي\s?[إاأ]ن)(?!\s*ليمار)/gi, '$1في ليمار ستور')
    .replace(/(^|[\s(])من\s+(?:SHEIN(?:\.com)?|شي\s?[إاأ]ن)(?!\s*ليمار)/gi, '$1من ليمار ستور');
  return s.replace(/[ \t]{2,}/g, ' ').replace(/[ \t]+([،.!؟])/g, '$1').trim();
}

/* ---------- الخيار التالت (مثل «نوع الموديلات» من شي إن) ----------
   ما في عمود إله بقاعدة البيانات ← محفوظ مع المقاس بنفس الخانة: «المقاس‖القيمة» (أو «المقاس‖القيمة‖اسم الخيار» إذا اسمه غير «نوع الموديلات»).
   المنتجات القديمة (بلا ‖) متل ما هي. */
const OPT3 = '\u2016', OPT3_NAME = 'نوع الموديلات';
const splitSize = raw => {
  const [size, model, name] = String(raw ?? '').split(OPT3);
  return { size: size || null, model: model || null, modelName: model ? (name || OPT3_NAME) : null };
};
const joinSize = (size, model, name) => !model ? (size || null)
  : (size || '') + OPT3 + model + (name && name !== OPT3_NAME ? OPT3 + name : '');
// خيارات قطعة بالفاتورة: [«اللون»، قيمته]، [«المقاس»، …]، [«نوع الموديلات»، …]
const optsOf = it => [['اللون', it.color], ['المقاس', it.size], [it.modelName || OPT3_NAME, it.model]].filter(x => x[1]);

// الفاتورة = السلة (localStorage مع احتياط بالذاكرة إذا كان التخزين ممنوعاً)
let memCart = [];
const Cart = {
  get() { try { return JSON.parse(localStorage.getItem('sl_cart') || '[]'); } catch (e) { return memCart; } },
  set(a) { memCart = a; try { localStorage.setItem('sl_cart', JSON.stringify(a)); } catch (e) {} renderBadge(); },
  add(it) { const a = this.get(); const f = a.find(x => x.variant_id === it.variant_id); if (f) f.qty = Math.min(f.qty + it.qty, 20); else a.push(it); this.set(a); },
  setQty(i, q) { const a = this.get(); if (q < 1) a.splice(i, 1); else a[i].qty = Math.min(q, 20); this.set(a); },
  clear() { this.set([]); },
  count() { return this.get().reduce((n, x) => n + x.qty, 0); },
  total() { return this.get().reduce((n, x) => n + x.qty * x.price, 0); }
};

function renderHeader() {
  const h = $('#hdr'); if (!h) return;
  h.innerHTML = `<div class="wrap bar"><a class="brand" href="index.html"><img class="logo" src="icons/logo-mark.png" alt="" width="40" height="40"><span>${esc(CONFIG.STORE_NAME)}</span></a>
    <div class="hbtns">${curToggle()}<button class="cartlink icon" id="install" hidden aria-label="تثبيت التطبيق" title="تثبيت التطبيق"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12m0 0l-4-4m4 4l4-4M5 21h14"/></svg></button>
    <a class="cartlink" href="cart.html">الفاتورة <span class="badge" id="badge" hidden></span></a></div></div>`;
  renderBadge(); renderInstall();
}

// تسجيل إحصائيات الزيارات والتثبيتات للمدير
function reportStat(type) {
  try {
    let vid = store.get('sl_vid');
    if (!vid) {
      vid = 'v_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
      store.set('sl_vid', vid);
    }
    fetch('/.netlify/functions/stats', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type, vid }),
      keepalive: true
    }).catch(() => {});
  } catch (e) {}
}
// تسجيل الزيارة فور تحميل الصفحة (حصراً لصفحات المتجر وليس لوحة الإدارة أو الاستيراد)
const pName = location.pathname.toLowerCase();
const isAdminPage = pName.includes('alfa') || pName.includes('import') || pName.includes('admin') || localStorage.getItem('sb-gvbogfyfmkohepmukqmw-auth-token');
if (!isAdminPage) {
  setTimeout(() => reportStat('view'), 1200);
}

// تثبيت كتطبيق (أندرويد/كروم). على آيفون: مشاركة ثم "إضافة إلى الشاشة الرئيسية"
let deferredInstall = null;
function renderInstall() { const b = $('#install'); if (b) b.hidden = !deferredInstall; }
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredInstall = e; renderInstall(); });
window.addEventListener('appinstalled', () => {
  deferredInstall = null; renderInstall();
  reportStat('install');
});
document.addEventListener('click', async e => {
  if (e.target.id !== 'install' || !deferredInstall) return;
  deferredInstall.prompt();
  const choice = await deferredInstall.userChoice;
  if (choice && choice.outcome === 'accepted') reportStat('install');
  deferredInstall = null; renderInstall();
});
if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
function renderBadge() {
  const b = $('#badge'); if (!b) return;
  const n = Cart.count(); b.textContent = n; b.hidden = !n;
}
function toast(m) {
  let t = $('#toast');
  if (!t) { t = document.createElement('div'); t.id = 'toast'; t.className = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
  t.textContent = m; t.hidden = false; clearTimeout(t._t); t._t = setTimeout(() => { t.hidden = true; }, 3500);
}
