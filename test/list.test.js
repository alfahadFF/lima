// test/list.test.js — node test/list.test.js
// دالة «استيراد تصنيف» (shein-list): قائمة منتجات تصنيف/بحث من شي إن الأردن بحد أعلى للسعر — مع تعويض الشبكة.
const fs = require('fs');
const path = require('path');
const { handler, _t } = require('../netlify/functions/shein-list.js');

const fix = f => fs.readFileSync(path.join(__dirname, 'fixtures', f), 'utf8');
let pass = 0, fail = 0;
const eq = (n, g, w) => {
  if (JSON.stringify(g) === JSON.stringify(w)) { pass++; console.log('  ✓ ' + n); }
  else { fail++; console.log('  ✗ ' + n + '\n      got:  ' + JSON.stringify(g) + '\n      want: ' + JSON.stringify(w)); }
};
const ok = (n, c, x) => eq(n + (c ? '' : ' — ' + (x || '')), !!c, true);

const P1 = fix('shein-list.html');
const PX = 'https://jo-shein-com.translate.goog';
let asked = [], plan = {}, authOk = true;
global.fetch = async (url, opts) => {
  const u = String(url), hd = (opts || {}).headers || {};
  if (u.includes('/auth/v1/user')) return new Response('{}', { status: authOk ? 200 : 401 });
  asked.push({ u, ua: hd['User-Agent'], cookie: hd.Cookie, lang: hd['Accept-Language'] });
  const f = Object.keys(plan).find(k => u.startsWith(k));
  if (!f) return new Response('<html><body>generic</body></html>', { status: 200 });
  const out = plan[f](u);
  if (out instanceof Error) throw out;
  const res = new Response(typeof out === 'string' ? out : out.html, { status: (out && out.status) || 200, headers: { 'content-type': 'text/html' } });
  if (out && out.url) Object.defineProperty(res, 'url', { value: out.url });
  return res;
};
const call = (qs, headers = { authorization: 'Bearer tok' }) =>
  handler({ httpMethod: 'GET', headers, queryStringParameters: qs }).then(r => ({ status: r.statusCode, body: JSON.parse(r.body) }));

(async () => {
  console.log('\n[1] الدخول مطلوب');
  authOk = false;
  let r = await call({ q: 'كفرات جوال', max: '2.5' });
  eq('بلا جلسة أدمن ← 401', [r.status, r.body.ok], [401, false]);
  r = await call({ q: 'كفرات جوال', max: '2.5' }, {});
  eq('بلا توكن ← 401', r.status, 401);
  authOk = true;

  console.log('\n[2] كلمة بحث ← صفحة بحث شي إن الأردن عبر بروكسي غوغل (Twitterbot + الدينار)');
  asked = []; plan = { [PX + '/pdsearch/']: () => P1 };
  r = await call({ q: '  كفرات   جوال ', max: '2.5' });
  eq('ok', r.body.ok, true);
  eq('طلب واحد عبر البروكسي', asked.length, 1);
  eq('الرابط: بحث + الأكثر مبيعًا + max_price + 20 بالصفحة + page + بارامترات الترجمة', asked[0].u, PX + '/pdsearch/%D9%83%D9%81%D8%B1%D8%A7%D8%AA%20%D8%AC%D9%88%D8%A7%D9%84/?sort=8&max_price=2.5&limit=20&page=1&_x_tr_sl=ar&_x_tr_tl=en&_x_tr_hl=ar');
  eq('Twitterbot + عربي + كوكي الدينار', [asked[0].ua, asked[0].lang, asked[0].cookie], ['Twitterbot/1.0', 'ar,en;q=0.5', 'currency=JOD']);
  eq('المجموع والصفحات (20 بالصفحة، شي إن بيوصل لـ 4800 ← 240 صفحة)', [r.body.total, r.body.maxPage, r.body.currency, r.body.max], [11448, 240, 'JOD', 2.5]);
  // 21 بالصفحة: واحد حقيقي سعر بيعه 2.43 بس سعره الأصلي 2.60 + واحد نافد (للاختبار)
  eq('19 منتج (منشيل اللي سعره الأصلي فوق الحد + النافد)', [r.body.items.length, r.body.skipped], [19, { overPrice: 1, soldOut: 1 }]);
  ok('اللي سعر بيعه تحت الحد بس الأصلي فوقه ← مش موجود', !r.body.items.some(x => x.id === '323145779'), '');
  const a = r.body.items[0];
  eq('أول منتج: الرقم والمجموعة والسعر (البيع والأصلي بالدينار) والتصنيف والرابط', [a.id, a.spu, a.sale, a.retail, a.cat, a.url], ['412453793', 'w24101442704', 2.1, 2.1, '1925', 'https://jo.shein.com/x-p-412453793.html']);
  ok('الاسم بالعربي والصورة https', /^بطانية هاتف فاخر بطبعة نمر/.test(a.title) && /^https:\/\/img\.ltwebstatic\.com\//.test(a.image), a.title);
  ok('كل المنتجات سعرها الأصلي ≤ 2.5', r.body.items.every(x => x.retail <= 2.5), '');
  ok('ما في النافد', !r.body.items.some(x => x.id === '500000001'), '');
  r = await call({ q: 'phone case', max: '2.5', page: '3' });
  eq('صفحة 3', asked[asked.length - 1].u, PX + '/pdsearch/phone%20case/?sort=8&max_price=2.5&limit=20&page=3&_x_tr_sl=ar&_x_tr_tl=en&_x_tr_hl=ar');
  r = await call({ q: 'phone case', max: '1.5' });
  eq('حد 1.5 ← بس اللي سعرهم الأصلي ≤ 1.5 (8)', [r.body.items.length, r.body.items.every(x => x.retail <= 1.5)], [8, true]);

  console.log('\n[3] روابط شي إن (أي موقع) ← نفس التصنيف بشي إن الأردن، والفلاتر بتضل');
  const T = q => { const t = _t.target(q); return t.error || t.share || (t.path + '?' + t.params); };
  eq('تصنيف من m.shein (بلا page/max_price القدام)', T('https://m.shein.com/jo/ar/Phone-Cases-c-1925.html?attr_ids=1_2&page=3&max_price=9'), '/x-c-1925.html?attr_ids=1_2');
  eq('تصنيف من ar.shein', T('شوف https://ar.shein.com/Cell-Phone-Cases-c-1925.html'), '/x-c-1925.html?');
  eq('صفحة مختارة sc', T('https://jo.shein.com/Super-Deals-sc-00200436.html?ici=x'), '/x-sc-00200436.html?ici=x');
  eq('رابط بحث', T('https://jo.shein.com/pdsearch/phone%20case/?sort=7'), '/pdsearch/phone%20case/?sort=7');
  eq('رابط منتج واحد ← رسالة', T('https://jo.shein.com/x-p-472825972.html'), 'هاد رابط منتج واحد — للمنتج الواحد استعمل «منتج جديد». هون رابط تصنيف أو كلمة بحث');
  eq('مش شي إن ← رسالة', T('https://www.temu.com/x-o3-2642.html'), 'الرابط لازم يكون من شي إن — أو اكتب كلمة بحث');
  eq('فاضي ← رسالة', T('  '), 'اكتب كلمة بحث أو الصق رابط تصنيف من شي إن');
  asked = []; plan = { [PX + '/x-c-1925.html']: () => P1 };
  r = await call({ q: 'https://m.shein.com/jo/ar/Phone-Cases-c-1925.html?attr_ids=1_2', max: '2.5' });
  eq('رابط التصنيف ← البروكسي بنفس الفلتر', [r.body.ok, asked[0].u], [true, PX + '/x-c-1925.html?attr_ids=1_2&sort=8&max_price=2.5&limit=20&page=1&_x_tr_sl=ar&_x_tr_tl=en&_x_tr_hl=ar']);
  asked = []; plan = { [PX + '/pdsearch/']: () => P1 };
  r = await call({ q: 'https://jo.shein.com/pdsearch/phone%20case/?sort=9&limit=120', max: '2.5' });
  eq('رابط فيه ترتيب (الأحدث) ← بيضل، و20 بالصفحة', asked[0].u, PX + '/pdsearch/phone%20case/?sort=9&max_price=2.5&limit=20&page=1&_x_tr_sl=ar&_x_tr_tl=en&_x_tr_hl=ar');

  console.log('\n[4] رابط مشاركة من التطبيق ← التصنيف من الرابط اللي بيحوّل عليه');
  asked = []; plan = {
    'https://onelink.shein.com/': () => '<html><input type="hidden" id="deeplink" value="sheinlink://applink/category?data=%7B%22cat_id%22%3A%221925%22%7D"></html>',
    [PX + '/x-c-1925.html']: () => P1 };
  r = await call({ q: 'https://onelink.shein.com/64/abc123', max: '2.5' });
  eq('onelink ← cat_id ← التصنيف', [r.body.ok, asked.map(x => x.u.split('?')[0])], [true, ['https://onelink.shein.com/64/abc123', PX + '/x-c-1925.html']]);
  asked = []; plan = { 'https://onelink.shein.com/': () => '<html><input id="deeplink" value="sheinlink://applink/goods?data=123"></html>' };
  r = await call({ q: 'https://onelink.shein.com/64/zzz', max: '2.5' });
  eq('onelink بلا تصنيف ← رسالة', [r.body.ok, r.body.error], [false, 'رابط التطبيق ما فيه تصنيف — افتح التصنيف بموقع شي إن وانسخ رابطه، أو اكتب كلمة بحث']);

  console.log('\n[5] أخطاء واضحة (بلا انهيار)');
  r = await call({ q: 'كفرات', max: '0' });
  eq('سعر غلط ← 400', [r.status, r.body.error], [400, 'اكتب أعلى سعر بالدينار (مثلاً 2.5)']);
  asked = []; plan = { [PX + '/pdsearch/']: () => ({ html: '<html>challenge</html>', url: 'https://jo.shein.com/risk/challenge?captcha_type=909' }) };
  r = await call({ q: 'كفرات', max: '2.5' });
  eq('تحقق بشري ← رسالة', [r.body.ok, r.body.error], [false, 'شي إن طلب تحقق حالياً — جرّب بعد شوي']);
  asked = []; plan = { [PX + '/pdsearch/']: () => ({ html: 'Google Translate error', status: 502 }) };
  r = await call({ q: 'كفرات', max: '2.5' });
  eq('البروكسي ما رد ← محاولتين بعدين رسالة', [r.body.ok, asked.length, r.body.error], [false, 2, 'ما وصلت قائمة المنتجات من شي إن — جرّب مرة تانية']);
  asked = []; plan = { [PX + '/pdsearch/']: (() => { let n = 0; return () => (n++ ? P1 : { html: 'busy', status: 502 }); })() };
  r = await call({ q: 'كفرات', max: '2.5' });
  eq('أول محاولة فشلت ← التانية نجحت', [r.body.ok, asked.length, r.body.items.length], [true, 2, 19]);
  asked = []; plan = { [PX + '/pdsearch/']: () => new Error('network down') };
  r = await call({ q: 'كفرات', max: '2.5' });
  eq('الشبكة واقعة ← رسالة', [r.body.ok, r.body.error], [false, 'ما وصلنا لشي إن (خطأ بالشبكة) — جرّب مرة تانية']);
  asked = []; plan = { [PX + '/pdsearch/']: () => P1.replace(/JOD/g, 'SAR') };
  r = await call({ q: 'كفرات', max: '2.5' });
  eq('مش بالدينار ← رسالة', [r.body.ok, r.body.error], [false, 'الأسعار وصلت مش بالدينار — جرّب مرة تانية']);
  asked = []; plan = { [PX + '/pdsearch/']: () => P1.replace(/"products":\[[\s\S]*?\]\}\}\}/, '"products":[]}}}') };
  r = await call({ q: 'شي مش موجود', max: '2.5' });
  eq('ولا منتج ← ok مع قائمة فاضية', [r.body.ok, r.body.items.length], [true, 0]);

  console.log('\n' + (fail ? '❌ فشل ' + fail + ' / نجح ' + pass : '✅ كل الاختبارات ناجحة (' + pass + ')'));
  process.exit(fail ? 1 : 0);
})();
