// test/function.test.js — node test/function.test.js
// يختبر دالة Netlify كاملة مع تعويض الشبكة (fetch) بدل الاتصال الحقيقي.
const fs = require('fs');
const path = require('path');
const { handler } = require('../netlify/functions/import-product.js');

const fix = f => fs.readFileSync(path.join(__dirname, 'fixtures', f), 'utf8');
let pass = 0, fail = 0;
const eq = (n, g, w) => {
  if (JSON.stringify(g) === JSON.stringify(w)) { pass++; console.log('  ✓ ' + n); }
  else { fail++; console.log('  ✗ ' + n + '\n      got:  ' + JSON.stringify(g) + '\n      want: ' + JSON.stringify(w)); }
};
const ok = (n, c, x) => eq(n + (c ? '' : ' — ' + (x || '')), !!c, true);

const realFetch = global.fetch;
let pageHtml = null;
global.fetch = async (url) => {
  const u = String(url);
  if (u.includes('/auth/v1/user')) return new Response('{"id":"u1"}', { status: 200, headers: { 'content-type': 'application/json' } });
  return new Response(pageHtml ?? '', { status: 200, headers: { 'content-type': 'text/html' } });
};

const call = (qs, headers = { authorization: 'Bearer tok' }) =>
  handler({ httpMethod: 'GET', headers, queryStringParameters: qs }).then(r => ({ status: r.statusCode, body: JSON.parse(r.body) }));

(async () => {
  console.log('\n[1] جلب ناجح من شي إن');
  pageHtml = fix('shein-jsonld.html');
  let r = await call({ url: 'https://www.shein.com/Floral-Print-Midi-Dress-p-12345678.html?utm_source=app' });
  eq('الحالة', r.status, 200);
  eq('ok', r.body.ok, true);
  eq('العنوان', r.body.title, 'SHEIN Frenchy Floral Print Midi Dress');
  eq('السعر', r.body.price, 18.5);
  eq('الطريقة', r.body.via, 'direct');
  ok('صور', r.body.images.length >= 3, r.body.images.length);
  eq('رابط شي إن ← صفحة المنتج بشي إن الأردن (بلا utm)', r.body.url, 'https://jo.shein.com/x-p-12345678.html');

  console.log('\n[2] تيمو');
  pageHtml = fix('temu-rawdata.html');
  r = await call({ url: 'https://www.temu.com/womens-sweatshirt-g-601099512345678.html' });
  eq('ok', r.body.ok, true);
  eq('السعر الأصلي (بدون عرض)', r.body.price, 19.99);

  console.log('\n[3] شي إن: صفحة تحقق بشري (الواقع المُختبر)');
  pageHtml = '<html><head><title>Security verification</title></head><body><div id="captcha"></div> please verify you are a human </body></html>';
  r = await call({ url: 'https://us.shein.com/x-p-1.html' });
  eq('الحالة', r.status, 200);
  eq('ok=false', r.body.ok, false);
  eq('blocked=true', r.body.blocked, true);
  eq('السبب', r.body.reason, 'challenge');
  ok('رسالة تشرح أنه ليس خطأه', /ليس خطأ/.test(r.body.hint || ''), r.body.hint);
  ok('توجيه لزر السحب', /زر السحب/.test(r.body.hint || ''));

  console.log('\n[3ب] تحويل إلى مسار risk/challenge');
  const realFetch2 = global.fetch;
  global.fetch = async (url) => {
    if (String(url).includes('/auth/v1/user')) return new Response('{}', { status: 200 });
    return new Response('<html><body>' + 'x'.repeat(900) + '</body></html>', { status: 200 });
  };
  const origClassifyUrl = 'https://us.shein.com/risk/challenge?captcha_type=909&redirection=x';
  global.fetch = async (url) => {
    if (String(url).includes('/auth/v1/user')) return new Response('{}', { status: 200 });
    return { ok: true, status: 200, url: origClassifyUrl, text: async () => '<html><body>' + 'x'.repeat(900) + '</body></html>' };
  };
  r = await call({ url: 'https://us.shein.com/x-p-1.html' });
  eq('يُصنّف تحققًا', r.body.reason, 'challenge');
  global.fetch = realFetch2;

  console.log('\n[3ج] تيمو: استخراج جزئي (بلا سعر)');
  pageHtml = '<html><head><title>headboard backrest cushion - Temu</title>'
    + '<meta property="og:title" content="Headboard Backrest Cushion"><meta name="description" content="Adjustable memory foam cushion for bed."></head><body>'
    + 'x'.repeat(600) + '</body></html>';
  r = await call({ url: 'https://www.temu.com/g-607200982472092.html' });
  eq('ok=true', r.body.ok, true);
  eq('جزئي', r.body.partial, true);
  ok('يذكر نقص السعر', /السعر/.test(r.body.error || ''), r.body.error);

  console.log('\n[4] حماية الواجهة');
  r = await call({ url: 'https://www.shein.com/x-p-1.html' }, {});
  eq('بدون توثيق → 401', r.status, 401);
  r = await call({ url: 'مرحبا' });
  eq('رابط غير صالح → 400', r.status, 400);
  r = await call({});
  eq('بلا رابط → 400', r.status, 400);
  const post = await handler({ httpMethod: 'POST', headers: { authorization: 'Bearer tok' }, queryStringParameters: {} });
  eq('POST → 405', post.statusCode, 405);

  console.log('\n[5] فشل الشبكة لا يُسقط الدالة');
  global.fetch = async (url) => {
    if (String(url).includes('/auth/v1/user')) return new Response('{}', { status: 200 });
    throw new Error('ENOTFOUND');
  };
  r = await call({ url: 'https://www.shein.com/x-p-1.html' });
  eq('يرجع 200 مع ok=false', [r.status, r.body.ok], [200, false]);
  ok('سبب الشبكة مذكور', (r.body.reasons || []).join(' ').includes('ENOTFOUND'), JSON.stringify(r.body.reasons));


  console.log('\n[6] شي إن: بصمة معاينة الروابط أولًا، ثم كروم كاحتياط');
  {
    const seen = [], urls = [];
    global.fetch = async (url, opts) => {
      if (String(url).includes('/auth/v1/user')) return new Response('{}', { status: 200 });
      seen.push(opts.headers['User-Agent']); seen.cookie = opts.headers.Cookie; seen.lang = opts.headers['Accept-Language']; urls.push(String(url));
      return new Response(fix('shein-productgroup.html'), { status: 200 });
    };
    r = await call({ url: 'https://ar.shein.com/x-p-28052129.html' });
    eq('يطلب السعر بالدينار (شي إن الأردن متل التطبيق)', seen.cookie, 'currency=JOD');
    eq('وبالعربي (شي إن الأردن بيعطي إنجليزي حسب اللغة)', seen.lang, 'ar');
    eq('أول طلب ببصمة المعاينة', seen[0], 'Twitterbot/1.0');
    eq('صفحة شي إن الأردن + العربي للوصف (بالتوازي)', urls, ['https://jo.shein.com/x-p-28052129.html', 'https://ar.shein.com/x-p-28052129.html']);
    eq('الطلبين ببصمة المعاينة', seen, ['Twitterbot/1.0', 'Twitterbot/1.0']);
    eq('من شي إن الأردن', r.body.notJo, undefined);
    eq('ok', r.body.ok, true);
    eq('ليس جزئيًا', r.body.partial, undefined);
    ok('مقاسات وألوان', r.body.sizes.length === 4 && r.body.colors.length === 1, JSON.stringify([r.body.sizes, r.body.colors]));

    seen.length = 0;
    global.fetch = async (url, opts) => {
      if (String(url).includes('/auth/v1/user')) return new Response('{}', { status: 200 });
      const ua = opts.headers['User-Agent']; seen.push(ua);
      if (ua === 'Twitterbot/1.0') return { ok: true, status: 200, url: 'https://us.shein.com/risk/challenge?captcha_type=909', text: async () => 'x'.repeat(900) };
      return new Response(fix('shein-jsonld.html'), { status: 200 });
    };
    r = await call({ url: 'https://us.shein.com/x-p-12345678.html' });
    eq('مواقع شي إن الثلاثة بالمعاينة ثم الرابط نفسه (معاينة ثم كروم)', seen.length, 5);
    eq('ok عبر كروم', r.body.ok, true);
    eq('…بس مش من شي إن الأردن ← بدون سعر', [r.body.price, r.body.notJo, r.body.partial], [null, true, true]);
    ok('رسالة شي إن الأردن', /الأردن/.test(r.body.error || ''), r.body.error);

    seen.length = 0;
    global.fetch = async (url, opts) => {
      if (String(url).includes('/auth/v1/user')) return new Response('{}', { status: 200 });
      seen.push(opts.headers['User-Agent']);
      return new Response(fix('temu-rawdata.html'), { status: 200 });
    };
    r = await call({ url: 'https://www.temu.com/womens-sweatshirt-g-601099512345678.html' });
    ok('تيمو بلا تغيير (كروم فقط)', seen.length === 1 && seen[0] !== 'Twitterbot/1.0', JSON.stringify(seen));
  }

  console.log('\n[7] روابط المشاركة من تطبيق شي إن (صفحات حقيقية محفوظة) → صفحة المنتج الكاملة');
  {
    const gone = '<html><head><title>[goods_name] | SHEIN USA</title></head><body>' + 'x'.repeat(900) + '</body></html>';
    let asked = [];
    const mock = (arHas = true, joHas = true) => async (url, opts) => {
      const u = String(url);
      if (u.includes('/auth/v1/user')) return new Response('{}', { status: 200 });
      asked.push(u);
      if (u.startsWith('https://onelink.shein.com/')) return new Response(fix('shein-onelink.html'), { status: 200 });
      if (u.includes('/h5/sharejump/appjump')) return new Response(fix('shein-appjump.html'), { status: 200 });
      if (u === 'https://jo.shein.com/x-p-77417590.html') return joHas ? new Response(fix('shein-productgroup.html'), { status: 200 }) : new Response('<html><head><title>ملابس نسائية ورجالية، تسوق الموضة على الموقع | شي إن</title></head><body>' + 'x'.repeat(900) + '</body></html>', { status: 404 });
      if (u === 'https://ar.shein.com/x-p-77417590.html') return new Response(arHas ? fix('shein-productgroup.html') : gone, { status: 200 });
      if (u === 'https://us.shein.com/x-p-77417590.html') return new Response(fix('shein-productgroup.html'), { status: 200 });
      return new Response(gone, { status: 200 });
    };

    // ① رسالة onelink كما ينسخها التطبيق (اسم طويل + جملة + رابط)
    global.fetch = mock(); asked = [];
    r = await call({ url: 'Rom&nd JUICY Long-Lasting Lip Glaze 12 Cherry Bomb, Breathable Hydrating Film Fusion I discovered amazing products on SHEIN.com, come check them out! https://onelink.shein.com/58/66o0szw7pv1q?shc=2_RsXvL2FkE4k' });
    eq('onelink: طلب الرابط ثم صفحة المنتج بالرقم من deeplink بشي إن الأردن (+العربي للوصف)', asked, ['https://onelink.shein.com/58/66o0szw7pv1q?shc=2_RsXvL2FkE4k', 'https://jo.shein.com/x-p-77417590.html', 'https://ar.shein.com/x-p-77417590.html']);
    eq('رابط المنتج المحفوظ = شي إن الأردن', r.body.url, 'https://jo.shein.com/x-p-77417590.html');
    eq('ok', r.body.ok, true);
    eq('ليس جزئيًا', r.body.partial, undefined);
    ok('صور كثيرة لا صورة واحدة', r.body.images.length >= 5, r.body.images.length);
    ok('السعر موجود', r.body.price != null, r.body.price);
    ok('مقاسات', r.body.sizes.length === 4, JSON.stringify(r.body.sizes));

    // ② رابط appjump القديم (http) → shareInfo.id (shareType 8)
    global.fetch = mock(); asked = [];
    r = await call({ url: 'http://api-shein.shein.com/h5/sharejump/appjump?link=RsXvL2FkE4k_8&localcountry=TW&url_from=GM74806974455' });
    ok('appjump بـ https', /^https:\/\/api-shein\.shein\.com\/h5\/sharejump\/appjump/.test(asked[0] || ''), asked[0]);
    eq('appjump: صفحة المنتج بالرقم من shareInfo.id بشي إن الأردن', asked[1], 'https://jo.shein.com/x-p-77417590.html');
    eq('ok كامل', [r.body.ok, r.body.partial], [true, undefined]);

    // ③ المنتج مش موجود بشي إن الأردن (404) → بياناته من العربي، بدون سعر
    global.fetch = mock(true, false); asked = [];
    r = await call({ url: 'https://onelink.shein.com/58/66o0szw7pv1q?shc=2_RsXvL2FkE4k' });
    eq('الأردن ثم العربي', asked.slice(1), ['https://jo.shein.com/x-p-77417590.html', 'https://ar.shein.com/x-p-77417590.html']);
    eq('ok بدون سعر (مش من شي إن الأردن)', [r.body.ok, r.body.price, r.body.notJo, r.body.partial], [true, null, true, true]);
    ok('ولا أسعار خيارات', (r.body.skus || []).length > 0 && r.body.skus.every(v => v.price === null), JSON.stringify(r.body.skus));
    ok('الرسالة: مش موجود بشي إن الأردن', /الأردن/.test(r.body.error || ''), r.body.error);
    ok('والباقي موجود (صور ومقاسات)', r.body.images.length >= 5 && r.body.sizes.length === 4, JSON.stringify([r.body.images.length, r.body.sizes]));

    // ③ب لا بالأردن ولا بالعربي → الأمريكي (بدون سعر برضو)
    global.fetch = mock(false, false); asked = [];
    r = await call({ url: 'https://onelink.shein.com/58/66o0szw7pv1q?shc=2_RsXvL2FkE4k' });
    eq('ثم us.shein.com', asked.slice(1), ['https://jo.shein.com/x-p-77417590.html', 'https://ar.shein.com/x-p-77417590.html', 'https://us.shein.com/x-p-77417590.html']);
    eq('ok بدون سعر', [r.body.ok, r.body.price, r.body.notJo], [true, null, true]);

    // ④ صفحة مشاركة بلا رقم منتج → ما فيها (جزئي) كما كان
    global.fetch = async (url) => {
      if (String(url).includes('/auth/v1/user')) return new Response('{}', { status: 200 });
      return new Response('<html><head><meta property="og:title" content="Heart Necklace Pendant"><meta property="og:image" content="https://img.ltwebstatic.com/images3_spmp/2024/10/16/b2/y.jpg"></head><body>' + 'x'.repeat(800) + '</body></html>', { status: 200 });
    };
    r = await call({ url: 'https://onelink.shein.com/1/zz' });
    eq('بلا رقم منتج → جزئي', [r.body.ok, r.body.partial], [true, true]);
  }


  console.log('\n[8] كل خيار بسعره: النقشات الأخرى (منتجات مستقلة) تُجلب ويُضاف سعر كل خيار');
  {
    let asked = [], failB = false;
    global.fetch = async (url, opts) => {
      const u = String(url);
      if (u.includes('/auth/v1/user')) return new Response('{}', { status: 200 });
      asked.push([u, opts.headers['User-Agent'], opts.headers.Cookie, opts.headers['Accept-Language']]);
      if (u === 'https://jo.shein.com/x-p-453530243.html') return new Response(fix('shein-ar-pattern-a.html'), { status: 200 });
      if (u === 'https://jo.shein.com/x-p-453108758.html') { if (failB) throw new Error('timeout'); return new Response(fix('shein-ar-pattern-b.html'), { status: 200 }); }
      return new Response('', { status: 404 });
    };
    r = await call({ url: 'https://ar.shein.com/x-p-453530243.html' });
    eq('جلب النقشة الثانية من شي إن الأردن', asked.map(a => a[0]), ['https://jo.shein.com/x-p-453530243.html', 'https://ar.shein.com/x-p-453530243.html', 'https://jo.shein.com/x-p-453108758.html']);
    eq('ببصمة المعاينة وبالدينار وبالعربي', asked[2].slice(1), ['Twitterbot/1.0', 'currency=JOD', 'ar']);
    eq('نقشتان وصلتا', r.body.patterns, { total: 2, priced: 2 });
    eq('4 خيارات بأسعارها ومخزونها', r.body.skus.map(v => [v.color, v.size, v.price, v.inStock]), [
      ['متعدد الألوان', null, 13.18, true], ['قطعتين (رمادي ذهبي + شاي ذهبي)', null, 15.17, true],
      ['أوراق الشاي بإطار ذهبي', null, 10.11, false], ['إطار فضي قطعة رمادية', null, 10.11, true]]);
    eq('الألوان = أسماء الخيارات', r.body.colors.length, 4);
    eq('صورة كل نقشة لخياراتها', Object.keys(r.body.colorImages), ['متعدد الألوان', 'قطعتين (رمادي ذهبي + شاي ذهبي)', 'أوراق الشاي بإطار ذهبي', 'إطار فضي قطعة رمادية']);
    ok('صورتان مختلفتان (نقشة لكل صورة)', new Set(Object.values(r.body.colorImages)).size === 2 && r.body.colorImages['أوراق الشاي بإطار ذهبي'] === r.body.colorImages['إطار فضي قطعة رمادية'], JSON.stringify(r.body.colorImages));
    ok('الصور بالحجم الكامل (بدون _thumbnail_405x552)', Object.values(r.body.colorImages).every(u => /^https:\/\/img\.ltwebstatic\.com\//.test(u) && !/thumbnail_405x552/.test(u)), JSON.stringify(r.body.colorImages));
    eq('التصنيف يوصل للوحة', r.body.categories.map(n => n.name), ['ملابس واكسسوارات', 'اكسسوارات نسائية', 'نظارات نسائية وإكسسوارات نظارات', 'نظارات شمسية نسائية']);
    eq('السعر الأساسي = النقشة المشارَكة', r.body.price, 13.18);
    // صور واسم كل نقشة (كل لون بيبيّن صوره واسمه بالمتجر)
    const E = require('../extract.js'), A = E.fromHtml(fix('shein-ar-pattern-a.html'), ''), B = E.fromHtml(fix('shein-ar-pattern-b.html'), '');
    // «متعدد الألوان» = خيار النقشة المشارَكة (A)، والتلاتة التانيين خيارات النقشة B
    eq('صور كل لون = صور صفحة نقشته', Object.entries(r.body.colorGallery).map(([c, l]) => [c, l.length, l[0] === (c === 'متعدد الألوان' ? A : B).images[0]]), [
      ['متعدد الألوان', 12, true], ['قطعتين (رمادي ذهبي + شاي ذهبي)', 12, true], ['أوراق الشاي بإطار ذهبي', 12, true], ['إطار فضي قطعة رمادية', 12, true]]);
    eq('صور النقشة المشارَكة = صور المنتج', r.body.colorGallery['متعدد الألوان'], r.body.images);
    eq('اسم كل لون من صفحة نقشته (بس المختلف عن اسم المنتج)', r.body.colorTitles, {
      'قطعتين (رمادي ذهبي + شاي ذهبي)': B.title, 'أوراق الشاي بإطار ذهبي': B.title, 'إطار فضي قطعة رمادية': B.title });
    ok('اسم المنتج = النقشة المشارَكة', r.body.title === A.title && A.title !== B.title, r.body.title);

    asked = []; failB = true;
    r = await call({ url: 'https://ar.shein.com/x-p-453530243.html' });
    eq('نقشة ما وصلت ← ما تنضاف بسعر غلط', [r.body.ok, r.body.patterns, r.body.skus.length], [true, { total: 2, priced: 1 }, 1]);
    eq('…ولا صورة ألوان لنقشة وحدة', r.body.colorImages, undefined);
    eq('…ولا صور/أسماء ألوان لنقشة وحدة', [r.body.colorGallery, r.body.colorTitles], [undefined, undefined]);

    asked = [];
    global.fetch = async (url) => {
      if (String(url).includes('/auth/v1/user')) return new Response('{}', { status: 200 });
      asked.push(String(url));
      return new Response(fix('shein-productgroup.html'), { status: 200 });
    };
    r = await call({ url: 'https://us.shein.com/x-p-28052129.html' });
    eq('نقشة واحدة ← بلا جلب إضافي (الأردن + العربي للوصف فقط)', asked, ['https://jo.shein.com/x-p-28052129.html', 'https://ar.shein.com/x-p-28052129.html']);
    eq('المقاسات بأسعارها', r.body.skus.map(v => [v.color, v.size, v.price]), [['Khaki', 'XL', 63.08], ['Khaki', 'L', 63.08], ['Khaki', 'M', 63.08], ['Khaki', 'S', 63.08]]);
  }


  console.log('\n[9] شي إن الأردن: السعر من الأردن، والوصف من الموقع العربي (صفحة الأردن بلا وصف)');
  {
    const arPage = fix('shein-ar-pattern-a.html');
    // صفحة الأردن الحقيقية: وصف JSON-LD فاضي + وصف الموقع العام + سعر مختلف
    const joPage = arPage.replace(/"description":"[^"]*"/g, '"description":""')
      .replace(/<meta name="description" content="[^"]*"/, '<meta name="description" content="من الأحذية إلى الملابس، ومن المعدات الرياضية إلى الإكسسوارات. يمكن العثور على جميع إلهام الموضة وأحدث الموديلات على موقع شي إن"')
      .replace(/"price":"13\.18"/g, '"price":"9.17"');
    const asked = [];
    global.fetch = async (url, opts) => {
      const u = String(url);
      if (u.includes('/auth/v1/user')) return new Response('{}', { status: 200 });
      asked.push(u);
      if (u === 'https://jo.shein.com/x-p-453530243.html') return new Response(joPage, { status: 200 });
      if (u === 'https://ar.shein.com/x-p-453530243.html') return new Response(arPage, { status: 200 });
      return new Response('', { status: 404 });
    };
    r = await call({ url: 'https://ar.shein.com/x-p-453530243.html' });
    eq('السعر من شي إن الأردن', r.body.price, 9.17);
    ok('الوصف من الموقع العربي (مش وصف الموقع العام)', /^اكتشفوا أحدث نظارات شمسية/.test(r.body.description) && !/الأحذية|شي إن/.test(r.body.description), r.body.description);
    ok('بدون ملاحظة «لا يوجد وصف»', !(r.body.notes || []).some(n => /وصف/.test(n)), JSON.stringify(r.body.notes));
    eq('ليس جزئيًا', [r.body.partial, r.body.notJo], [undefined, undefined]);

    // العربي ما وصل ← بلا وصف (ولا وصف الموقع العام)
    global.fetch = async (url) => {
      const u = String(url);
      if (u.includes('/auth/v1/user')) return new Response('{}', { status: 200 });
      if (u === 'https://jo.shein.com/x-p-453530243.html') return new Response(joPage, { status: 200 });
      throw new Error('timeout');
    };
    r = await call({ url: 'https://ar.shein.com/x-p-453530243.html' });
    eq('العربي ما وصل ← السعر من الأردن برضو', [r.body.ok, r.body.price], [true, 9.17]);
    eq('…والوصف فاضي (مش «من الأحذية…»)', r.body.description, '');
  }

  console.log('\n[10] أسعار مضروبة من شي إن (حماية من كترة الجلب): الحقيقية بالدينار مضاعفات 0.1 — غير هيك ← بلا سعر');
  {
    // صفحة شي إن الأردن بالدينار: الحقيقية (7.50/4.80/3.50) والمضروبة (10.59/7.07/4.96)
    const jod = (retail) => fix('shein-retail.html').replace(/"priceCurrency":"USD"/g, '"priceCurrency":"JOD"')
      .replace(/"amount":"10\.59"(,"usdAmount":"10\.59")?/g, '"amount":"' + retail[0] + '"').replace(/"amount":"7\.07"/g, '"amount":"' + retail[1] + '"')
      .replace(/"retailPrice":\{"amount":"5\.00"\}/g, '"retailPrice":{"amount":"' + retail[2] + '"}')
      .replace(/"price":"9\.83"/g, '"price":"' + retail[0] + '"').replace(/"price":"6\.63"/g, '"price":"' + retail[1] + '"').replace(/"price":"5\.00"/g, '"price":"' + retail[2] + '"')
      .replace(/"salePrice":\{"amount":"(9\.83|6\.63)"(,"usdAmount":"9\.83")?\}/g, '"salePrice":{"amount":"1.00"}').replace(/"salePrice":\{"amount":"5\.00"\}/g, '"salePrice":{"amount":"1.00"}');
    const GOOD = jod(['7.50', '4.80', '3.50']), BAD = jod(['10.59', '7.07', '4.96']);
    const canary = (price) => GOOD.replace(/"amount":"7\.50"/g, '"amount":"' + price + '"').replace(/"price":"7\.50"/g, '"price":"' + price + '"');
    let asked = [];
    const mock = (page, can) => async (url) => {
      const u = String(url);
      if (u.includes('/auth/v1/user')) return new Response('{}', { status: 200 });
      asked.push(u);
      if (u === 'https://jo.shein.com/x-p-453108758.html') return new Response(page, { status: 200 });
      if (u === 'https://jo.shein.com/x-p-20832643.html') return can == null ? new Response('', { status: 404 }) : new Response(canary(can), { status: 200 });
      return new Response('', { status: 404 });
    };
    global.fetch = mock(GOOD, '1.20'); asked = [];
    r = await call({ url: 'https://jo.shein.com/x-p-453108758.html' });
    eq('حقيقية: السعر بالدينار متل ما هو', [r.body.ok, r.body.currency, r.body.price, r.body.badPrice, r.body.partial], [true, 'JOD', 7.5, undefined, undefined]);
    eq('حقيقية: أسعار الخيارات', r.body.skus.map(v => v.price), [7.5, 4.8, 4.8, 3.5]);
    ok('فحص المنتج المرجعي بنفس اللحظة', asked.includes('https://jo.shein.com/x-p-20832643.html'), JSON.stringify(asked));

    global.fetch = mock(BAD, '1.20');
    r = await call({ url: 'https://jo.shein.com/x-p-453108758.html' });
    eq('مضروبة: بلا سعر ولا أسعار خيارات', [r.body.ok, r.body.price, r.body.badPrice, r.body.partial, r.body.skus.map(v => v.price)], [true, null, true, true, [null, null, null, null]]);
    ok('مضروبة: رسالة واضحة', /أسعار غلط/.test(r.body.error || ''), r.body.error);
    ok('…والباقي جاهز (الاسم والصور والخيارات والمخزون)', r.body.title && r.body.images.length && r.body.skus.length === 4 && r.body.skus.some(v => v.inStock === false), JSON.stringify(r.body).slice(0, 200));

    global.fetch = mock(GOOD, '4.46');
    r = await call({ url: 'https://jo.shein.com/x-p-453108758.html' });
    eq('أسعار المنتج مدوّرة بالصدفة بس المرجعي مضروب ← بلا سعر', [r.body.price, r.body.badPrice], [null, true]);

    global.fetch = mock(GOOD, null);
    r = await call({ url: 'https://jo.shein.com/x-p-453108758.html' });
    eq('المرجعي مش متاح ← منعتمد على أسعار المنتج', [r.body.price, r.body.badPrice], [7.5, undefined]);

    global.fetch = mock(fix('shein-retail.html'), '4.46'); asked = [];
    r = await call({ url: 'https://jo.shein.com/x-p-453108758.html' });
    eq('صفحة بالدولار ← بلا فحص ولا طلب إضافي', [r.body.price, r.body.badPrice, asked.includes('https://jo.shein.com/x-p-20832643.html')], [10.59, undefined, false]);
  }

  console.log('\n[11] رابط مشاركة لمنتج بخيار تالت (نوع الموديلات): كل الخيارات بأسعارها توصل للوحة');
  {
    const asked = [];
    global.fetch = async (url) => {
      const u = String(url);
      if (u.includes('/auth/v1/user')) return new Response('{}', { status: 200 });
      asked.push(u);
      if (u.startsWith('https://onelink.shein.com/')) return new Response(fix('shein-onelink.html').replace(/77417590/g, '45249236'), { status: 200 });
      if (u === 'https://jo.shein.com/x-p-45249236.html') return new Response(fix('shein-extra-attr.html'), { status: 200 });
      if (u === 'https://jo.shein.com/x-p-20832643.html') return new Response(fix('shein-extra-attr.html').replace(/"price": "1\.71"/g, '"price": "1.20"').replace(/"amount": "1\.80"/g, '"amount": "1.20"'), { status: 200 });
      return new Response('', { status: 404 });
    };
    r = await call({ url: 'https://onelink.shein.com/64/6bru4yeo4nl1?shc=2_RhmcwiISDiE' });
    eq('ok + بالدينار + بلا أسعار مضروبة', [r.body.ok, r.body.currency, r.body.price, r.body.badPrice, r.body.partial], [true, 'JOD', 1.8, undefined, undefined]);
    eq('7 خيارات: اللون + المقاس + نوع الموديلات، بأسعارها ومخزونها', r.body.skus.map(v => [v.color, v.size, v.model, v.price, v.inStock]), [
      ['متعدد الألوان', 'مقاس واحد', '#1', 1.8, true], ['متعدد الألوان', 'مقاس واحد', '#2', 1.8, true], ['متعدد الألوان', 'مقاس واحد', '#3', 1.8, true],
      ['متعدد الألوان', 'مقاس واحد', '#5', 1.9, true], ['متعدد الألوان', 'مقاس واحد', '#6', 2, false],
      ['متعدد الألوان', 'مقاس واحد', 'حافة سنبلة القمح على شكل ماسة', 1.7, true], ['متعدد الألوان', 'مقاس واحد', 'حافة سنبلة القمح المستديرة المزدوجة', 1.9, true]]);
    eq('للوحة: لون واحد، مقاس واحد، 7 نوع موديلات باسمها', [r.body.colors, r.body.sizes, r.body.models.length, r.body.modelName], [['متعدد الألوان'], ['مقاس واحد'], 7, 'نوع الموديلات']);
    ok('صفحة المنتج من شي إن الأردن', asked.includes('https://jo.shein.com/x-p-45249236.html'), JSON.stringify(asked));
    ok('كل موديل بصورته من شي إن (7 صور مختلفة)', r.body.skus.every(v => /^https:\/\/img\.ltwebstatic\.com\//.test(v.image)) && new Set(r.body.skus.map(v => v.image)).size === 7, JSON.stringify(r.body.skus.map(v => v.image)));
    eq('نقشة وحدة ← بلا صور/أسماء ألوان', [r.body.colorGallery, r.body.colorTitles], [undefined, undefined]);
  }

  console.log('\n[12] تيمو: نفس مبدأ شي إن — تيمو الأردن (زاحف محركات البحث)');
  {
    const JO_SHIRT = fix('temu-jo-shirt.html'), US_CASE = fix('temu-us-case.html');
    const GENERIC = '<!DOCTYPE html><html lang="ar"><head><title>Temu</title></head><body>' + 'x'.repeat(2000) + '</body></html>';
    const HEADBOARD = '<html><head><title>headboard backrest cushion - Temu</title><meta property="og:title" content="Headboard Backrest Cushion"><meta name="description" content="Adjustable memory foam cushion for bed."></head><body>' + 'x'.repeat(600) + '</body></html>';
    let asked = [], plan = {};
    global.fetch = async (url, opts) => {
      const u = String(url), ua = ((opts || {}).headers || {})['User-Agent'] || '';
      if (u.includes('/auth/v1/user')) return new Response('{}', { status: 200 });
      asked.push([u, /bingbot/.test(ua) ? 'bing' : /Nexus 5X/.test(ua) ? 'gbm' : /Googlebot/.test(ua) ? 'gb' : 'chrome']);
      const f = plan[u], out = f ? f(ua) : GENERIC;
      const res = new Response(typeof out === 'string' ? out : out.html, { status: 200, headers: { 'content-type': 'text/html' } });
      if (out && out.url) Object.defineProperty(res, 'url', { value: out.url });   // تحويل (رابط مشاركة)
      return res;
    };
    const JO = 'https://www.temu.com/jo/x-g-605945207871639.html';

    // أ) رابط تيمو عادي (أي بلد/اسم) ← تيمو الأردن؛ زاحف غوغل عطى صفحة عامة ← بينغ
    plan = { [JO]: ua => /Nexus 5X/.test(ua) ? GENERIC : JO_SHIRT };
    let r = await call({ url: 'https://www.temu.com/plus-size-womens-short-sleeve-t-shirts-g-605945207871639.html?_x_ads=1&refer_page_name=goods' });
    eq('ok', r.body.ok, true);
    eq('المصدر تيمو', r.body.source, 'temu');
    eq('صفحة المنتج بتيمو الأردن: زاحف غوغل ثم بينغ', asked.filter(a => a[0] === JO).map(a => a[1]), ['gbm', 'bing']);
    ok('الاسم بالعربي (من تيمو الأردن)', /^تي شيرتات نسائية/.test(r.body.title), r.body.title);
    eq('السعر بالدينار (اللوحة بتحوّله للدولار متل شي إن)', [r.body.price, r.body.currency], [5.33, 'JOD']);
    eq('الرابط المحفوظ: تيمو الأردن', r.body.url, JO);
    eq('الوصف: تفاصيل المنتج بدل «بأقل سعر في Temu»', r.body.description, 'الخامة: ألياف البوليستر (البوليستر)\nالنقشة: أنماط هندسية');
    eq('12 صورة', r.body.images.length, 12);
    eq('التصنيف (بلا TEMU)', r.body.categories.map(n => n.name), ['ملابس نسائية بمقاسات كبيرة', 'قمصان رياضية بمقاس كبير']);
    eq('نافد بتيمو ← مش متوفر', r.body.skus.map(v => v.inStock), [false]);
    eq('مش جزئي (الخيارات تيمو ما بيعطيها أصلاً)', [r.body.partial, r.body.error], [undefined, undefined]);

    // ب) رابط مشاركة من التطبيق (temu.to) ← التحويل لصفحة المنتج ← تيمو الأردن
    asked = []; plan = { 'https://temu.to/k/eAbC123': () => ({ html: GENERIC, url: 'https://www.temu.com/jo/goods.html?goods_id=605945207871639&_x_share=1' }), [JO]: () => JO_SHIRT };
    r = await call({ url: 'شوف هالمنتج https://temu.to/k/eAbC123' });
    eq('رابط المشاركة ← نفس المنتج', [r.body.ok, r.body.price, r.body.url], [true, 5.33, JO]);
    eq('أول طلب رابط المشاركة، بعدين تيمو الأردن', asked.map(a => a[0]).slice(0, 2), ['https://temu.to/k/eAbC123', JO]);

    // ج) المنتج مش بتيمو الأردن ← الموقع العام: اسم وصور بلا سعر + رسالة (متل شي إن)
    asked = []; plan = { 'https://www.temu.com/x-g-606650823977589.html': () => US_CASE };
    r = await call({ url: 'https://www.temu.com/phone-case-g-606650823977589.html' });
    eq('بلا سعر + notJo + جزئي', [r.body.ok, r.body.price, r.body.notJo, r.body.partial], [true, null, true, true]);
    eq('الرسالة', r.body.error, 'ما لقينا المنتج بتيمو الأردن — اكتب السعر يدويًا أو جرّب مرة تانية');
    ok('الاسم والصور من الموقع العام', /^Phone Case/.test(r.body.title) && r.body.images.length > 3, r.body.title);
    eq('جرّب الأردن بالزواحف التلاتة قبل', asked.filter(a => a[0].includes('/jo/x-g-606650823977589')).map(a => a[1]), ['gbm', 'bing', 'gb']);

    // د) تيمو ما عطى صفحة المنتج لولا زاحف ← متل قبل (الجلب العادي، جزئي)
    asked = []; plan = { 'https://www.temu.com/g-607200982472092.html': () => HEADBOARD };
    r = await call({ url: 'https://www.temu.com/g-607200982472092.html' });
    eq('جزئي بلا سعر', [r.body.ok, r.body.partial, r.body.price, r.body.notJo], [true, true, null, undefined]);
    ok('يذكر نقص السعر', /السعر/.test(r.body.error || ''), r.body.error);
    eq('جرّب تيمو الأردن والعام قبل الجلب العادي', asked.map(a => a[1]), ['gbm', 'bing', 'gb', 'gbm', 'bing', 'gb', 'chrome']);
  }

  global.fetch = realFetch;
  console.log('\n' + (fail ? '❌ فشل ' + fail + ' / نجح ' + pass : '✅ كل الاختبارات ناجحة (' + pass + ')'));
  process.exit(fail ? 1 : 0);
})();
