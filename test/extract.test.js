// test/extract.test.js — node test/extract.test.js
const fs = require('fs');
const path = require('path');
const { fromHtml, fromText, fromShare, cleanUrl, route } = require('../extract.js');

let pass = 0, fail = 0;
function eq(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + '\n      got:  ' + JSON.stringify(got) + '\n      want: ' + JSON.stringify(want)); }
}
const ok = (name, cond, extra) => eq(name + (cond ? '' : ' — ' + (extra || '')), !!cond, true);
const fix = f => fs.readFileSync(path.join(__dirname, 'fixtures', f), 'utf8');

console.log('\n[1] شي إن — JSON-LD + حالة مدمجة');
{
  const r = fromHtml(fix('shein-jsonld.html'), 'https://www.shein.com/Floral-Print-Midi-Dress-p-12345678.html');
  eq('المصدر', r.source, 'shein');
  eq('العنوان من JSON-LD', r.title, 'SHEIN Frenchy Floral Print Midi Dress');
  eq('السعر', r.price, 18.5);
  eq('العملة', r.currency, 'USD');
  ok('ثلاث صور على الأقل', r.images.length >= 3, 'عدد=' + r.images.length);
  eq('إزالة لاحقة المصغّرة', r.images[0], 'https://img.ltwebstatic.com/images3_pi/2023/05/12/1a2b3c4d.jpg');
  ok('لا تكرار للصور', new Set(r.images).size === r.images.length);
  ok('الألوان', r.colors.includes('Pink') && r.colors.includes('Green'), JSON.stringify(r.colors));
  ok('المقاسات', r.sizes.includes('S') && r.sizes.includes('M'), JSON.stringify(r.sizes));
  ok('ثقة عالية', r.confidence === 'high', r.confidence);
  ok('وصف موجود', r.description.length > 5, r.description);
  ok('ok=true', r.ok === true);
}

console.log('\n[2] تيمو — window.rawData بلا JSON-LD');
{
  const r = fromHtml(fix('temu-rawdata.html'), 'https://www.temu.com/womens-sweatshirt-g-601099512345678.html');
  eq('المصدر', r.source, 'temu');
  ok('العنوان يحتوي Sweatshirt', /Sweatshirt/.test(r.title), r.title);
  eq('السعر الأصلي (marketPrice) بدل سعر العرض salePrice', r.price, 19.99);
  eq('العملة', r.currency, 'USD');
  ok('صورتان', r.images.length >= 2, 'عدد=' + r.images.length);
  eq('الوصف من meta', r.description, "Women's casual crew neck sweatshirt, soft fleece inside.");
  ok('ok=true', r.ok === true);
}

console.log('\n[3] وسوم meta فقط');
{
  const r = fromHtml(fix('meta-only.html'), 'https://www.shein.com/pants-p-999.html');
  eq('العنوان مع تنظيف | SHEIN', r.title, 'Linen Blend Wide Leg Pants');
  eq('السعر من meta', r.price, 12);
  eq('صورة واحدة', r.images.length, 1);
  ok('ثقة متوسطة أو أعلى', r.confidence === 'medium' || r.confidence === 'high', r.confidence);
}

console.log('\n[4] صفحة حجب / فارغة');
{
  const r = fromHtml('<html><body>Access Denied Reference #18.abc</body></html>', 'https://www.shein.com/x-p-1.html');
  eq('ok=false', r.ok, false);
  ok('توجد ملاحظات', r.notes.length > 0);
}

console.log('\n[5] تنظيف الروابط');
{
  eq('إزالة utm', cleanUrl('https://www.shein.com/dress-p-123.html?utm_source=app&utm_medium=share').url, 'https://www.shein.com/dress-p-123.html');
  eq('فك redirection', cleanUrl('https://www.shein.com/verify?redirection=' + encodeURIComponent('https://www.shein.com/dress-p-55.html')).url, 'https://www.shein.com/dress-p-55.html');
  eq('رابط غير صالح', cleanUrl('مرحبا'), null);
  eq('المصدر temu', cleanUrl('https://www.temu.com/x-g-1.html').source, 'temu');
}

console.log('\n[6] مدخلات غريبة لا تُسقط المحرّك');
{
  for (const html of ['', '<html>', '{"a":1}', '<script>var x = {bad json</script>']) {
    const r = fromHtml(html, 'https://www.shein.com/a-p-1.html');
    ok('لا يرمي استثناء', typeof r === 'object' && typeof r.ok === 'boolean');
  }
}


console.log('\n[7] الوضع النصي — نص منسوخ من متصفح الهاتف (إنجليزي)');
{
  const txt = [
    'SHEIN',
    "Women's Floral Print Midi Dress",
    'US$18.50',
    'US$29.00',
    '-36%',
    '4.8 (2341 reviews)',
    'Color: Pink',
    'Size: S M L XL',
    'Add to bag',
    'Floral print midi dress with tie waist and short sleeves, made of soft breathable fabric.',
    'Free shipping on orders over $29'
  ].join('\n');
  const r = fromText(txt, 'https://us.shein.com/x-p-123.html');
  eq('الوضع', r.mode, 'text');
  eq('العنوان', r.title, "Women's Floral Print Midi Dress");
  eq('السعر الأصلي قبل الخصم (مش سعر العرض)', r.price, 29);
  eq('العملة', r.currency, 'USD');
  eq('المقاسات كاملة', r.sizes, ['S', 'M', 'L', 'XL']);
  eq('لون واحد', r.colors, ['وردي']);
  ok('وصف', r.description.length > 40, r.description);
  ok('تنبيه بغياب الصور', r.notes.join(' ').includes('الصور'));
  eq('ok', r.ok, true);
}

console.log('\n[8] الوضع النصي — عربي بعملة ر.س');
{
  const txt = 'شي إن\nفستان صيفي طويل بالورود\nالسعر 45.00 ر.س\nمقاس: M L XL\nألوان: أسود، بيج\nفستان طويل بأكمام قصيرة وقماش قطني مريح مناسب للصيف.';
  const r = fromText(txt, 'https://ar.shein.com/x-p-9.html');
  eq('العنوان', r.title, 'فستان صيفي طويل بالورود');
  eq('السعر', r.price, 45);
  eq('العملة', r.currency, 'SAR');
  eq('المقاسات', r.sizes, ['M', 'L', 'XL']);
  eq('الألوان', r.colors, ['أسود', 'بيج']);
}

console.log('\n[9] الوضع النصي — مدخلات سيئة');
{
  eq('نص فارغ', fromText('', 'https://a.com').ok, false);
  const r = fromText('SHEIN\nتوصيل مجاني\n$0.00', 'https://a.com');
  eq('لا يرمي استثناء ويعطي ok=false', r.ok, false);
  eq('السعر صفر مرفوض', r.price, null);
  ok('يوجد تنبيهات', r.notes.length > 0);
}


console.log('\n[10] توجيه المدخلات (الخانة الواحدة)');
{
  eq('JSON', route('{"title":"x"}').kind, 'json');
  eq('رابط فقط', route('https://us.shein.com/a-p-1.html').kind, 'url');
  eq('رابط شي إن', route('https://us.shein.com/a-p-1.html').source, 'shein');
  eq('نص فقط', route('فستان صيفي جميل جدًا').kind, 'text');
  const pasted = 'SHEIN Women Dress\nUS$19.00\nSize: S M L\n' + 'وصف طويل '.repeat(40) + '\nhttps://us.shein.com/a-p-9.html';
  const r = route(pasted);
  eq('صفحة منسوخة كاملة', r.kind, 'url+text');
  eq('استخرج الرابط منها', r.url, 'https://us.shein.com/a-p-9.html');
  // والنتيجة النهائية: استخراج ناجح من النص نفسه
  const j = fromText(r.text, r.url);
  eq('عنوان من النص', j.title, 'SHEIN Women Dress');
  eq('سعر من النص', j.price, 19);
  eq('مقاسات', j.sizes, ['S', 'M', 'L']);
}


console.log('\n[11] لصق الرابط → رابط + اسم (بلا شبكة)');
{
  let r = fromShare('https://us.shein.com/Floral-Print-Midi-Dress-p-12345678.html?utm_source=app');
  eq('الرابط نظيف', r.url, 'https://us.shein.com/Floral-Print-Midi-Dress-p-12345678.html');
  eq('الاسم من الرابط', r.title, 'Floral Print Midi Dress');
  eq('المعرّف', r.id, '12345678');
  eq('المصدر', r.source, 'shein');

  r = fromShare('فستان ميدي بطبعات الزهور https://us.shein.com/Floral-Midi-Dress-p-12345678.html');
  eq('الاسم من نص المشاركة', r.title, 'فستان ميدي بطبعات الزهور');

  r = fromShare('https://www.shein.com/risk/challenge?redirection=' + encodeURIComponent('https://us.shein.com/Linen-Wide-Leg-Pants-p-99887766.html'));
  eq('يستخرج الرابط الأصلي من صفحة التحقق', r.url, 'https://us.shein.com/Linen-Wide-Leg-Pants-p-99887766.html');
  eq('اسمه', r.title, 'Linen Wide Leg Pants');

  r = fromShare('https://www.temu.com/g-607200982472092.html');
  eq('تيمو: رابط', r.url, 'https://www.temu.com/g-607200982472092.html');
  eq('تيمو: لا اسم وهمي', r.title, '');
  eq('تيمو: المعرّف', r.id, '607200982472092');

  eq('نص بلا رابط', fromShare('مرحبا'), null);
  ok('تنبيه أن الباقي يدوي', fromShare('https://us.shein.com/a-b-p-1.html') !== null);
}


console.log('\n[شي إن 2026] ProductGroup حقيقي (مأخوذ من صفحة us.shein.com فعلية)');
{
  const r = fromHtml(fix('shein-productgroup.html'), 'https://us.shein.com/SHEIN-Essnce-Women-s-Round-Neck-Short-Sleeve-Sweater-p-28052129.html');
  eq('الاسم بلا «- Size XL»', r.title, "Chiquease Women's Round Neck Short Sleeve Sweater");
  eq('السعر', r.price, 63.08);
  eq('المقاسات', r.sizes.slice().sort(), ['L', 'M', 'S', 'XL']);
  eq('اللون', r.colors, ['Khaki']);
  const keys = r.images.map(u => u.replace(/_thumbnail_[^.\/]*/, '').replace(/\.(jpe?g|webp|png|avif)$/, ''));
  eq('لا تكرار لنفس الصورة بصيغ مختلفة', new Set(keys).size, r.images.length);
  ok('5 صور على الأقل', r.images.length >= 5, r.images.length);
}


console.log('\n[شي إن] منتج محذوف (قالب [goods_name])');
{
  const r = fromHtml('<html><head><title>[goods_name] | SHEIN USA</title><meta property="og:image" content="https://img.ltwebstatic.com/x.jpg"><meta name="description" content="Free Returns ✓. [goods_name]- [cat_name] at SHEIN."></head><body>' + 'x'.repeat(600) + '</body></html>', 'https://us.shein.com/x-p-13804802.html');
  eq('لا يُعبّأ اسم وهمي', r.title, '');
  eq('ok=false', r.ok, false);
}


console.log('\n[توجيه] رسالة مشاركة من التطبيق تروح للخادم مهما طالت');
{
  const en = 'Rom&nd JUICY Long-Lasting Lip Glaze 12 Cherry Bomb, Breathable Hydrating Film Fusion, Lightweight Jelly Texture Fits Like A Second Skin, Iridescent Gradient Color, Frosty Mint Oxygen Glow, Holiday Limited Edition, Korean Makeup, 5.5g/0.19oz I discovered amazing products on SHEIN.com, come check them out! https://onelink.shein.com/58/66o0szw7pv1q?shc=2_RsXvL2FkE4k';
  eq('onelink طويل → url', route(en).kind, 'url');
  eq('الرابط النظيف', route(en).url, 'https://onelink.shein.com/58/66o0szw7pv1q?shc=2_RsXvL2FkE4k');
  eq('appjump طويل → url', route('ن '.repeat(200) + ' http://api-shein.shein.com/h5/sharejump/appjump?link=a_8&localcountry=SA').kind, 'url');
  eq('صفحة منسوخة كاملة ما زالت url+text', route('x '.repeat(200) + ' https://us.shein.com/a-p-123456.html').kind, 'url+text');
}


console.log('\n[صور] خلفية التحميل الرمادية من شي إن لا تُحفظ كصورة منتج');
{
  const r = fromHtml('<html><head><title>Necklace - SHEIN</title><meta property="og:title" content="Gold Necklace"><meta property="og:image" content="https://sc.ltwebstatic.com/she_dist/images/bg-grey-ba96515e9b.png"><script type="application/ld+json">{"@type":"Product","name":"Gold Necklace","image":["https://img.ltwebstatic.com/images3_spmp/2024/10/16/88/a_thumbnail_900x.webp","https://sc.ltwebstatic.com/she_dist/images/bg-grey-ba96515e9b.png"],"offers":{"price":"5.2","priceCurrency":"USD"}}</script></head><body>' + 'x'.repeat(600) + '</body></html>', 'https://ar.shein.com/x-p-1234567.html');
  ok('بلا bg-grey', !r.images.some(u => /bg-grey|she_dist/.test(u)), JSON.stringify(r.images));
  eq('صورة المنتج فقط', r.images.length, 1);
}


console.log('\n[وصف] نص شي إن الجاهز (فيه سعر شي إن) لا يُحفظ كوصف');
{
  const r = fromHtml('<html><head><meta property="og:title" content="قلادة ذهبية"><meta property="og:description" content="قلادة ذهبية بتصميم عتيق. $13.72. Free shipping &amp; returns | SHEIN"><meta property="og:image" content="https://img.ltwebstatic.com/images3_spmp/2024/a.jpg"><script type="application/ld+json">{"@type":"Product","name":"قلادة ذهبية","offers":{"price":"14.66","priceCurrency":"USD"}}</script></head><body>' + 'x'.repeat(600) + '</body></html>', 'https://ar.shein.com/x-p-1234567.html');
  eq('الوصف فارغ', r.description, '');
  ok('المنتج نفسه سليم', r.ok && r.price === 14.66, JSON.stringify([r.ok, r.price]));
  const g = fromHtml(fix('shein-productgroup.html'), 'https://us.shein.com/x-p-28052129.html');
  ok('ولا «at SHEIN» من ProductGroup', !/SHEIN/i.test(g.description), g.description);
}


console.log('\n[وصف المتجر] شي إن ← ليمار ستور');
{
  const { storeDesc } = require('../extract.js');
  eq('وصف شي إن العربي: «في ليمار ستور» بدون سياسات شي إن',
    storeDesc('اكتشفوا أحدث قلادة ذهبية في شي إن، وتسوقوا إكسسوارات نسائية مع أكثر صيحات الموضة روعة. خدمة طلبات الدفع عند الاستلام لدول مجلس التعاون الخليج.  شحن مجاني للطلبات SAR199+ للسعودية.'),
    'اكتشفوا أحدث قلادة ذهبية في ليمار ستور، وتسوقوا إكسسوارات نسائية مع أكثر صيحات الموضة روعة.');
  eq('جملة المشاركة', storeDesc('I discovered amazing products on SHEIN.com, come check them out!'), 'اكتشفت منتجات رائعة في ليمار ستور، تعال وتحقق منها!');
  eq('جملة المشاركة بالعربي', storeDesc('لقد اكتشفت منتجات رائعة على SHEIN.com، تعال وتحقق منها!'), 'لقد اكتشفت منتجات رائعة في ليمار ستور، تعال وتحقق منها!');
  eq('وصف فيه سعر شي إن ← فارغ', storeDesc('قلادة. $13.72. Free shipping & returns | SHEIN'), '');
  eq('اسم المتجر لا يُلمس', storeDesc('من شي ان ليمار ستور'), 'من شي ان ليمار ستور');
  eq('وصف عادي كما هو', storeDesc('قطن 100%، مريح.'), 'قطن 100%، مريح.');
  const a = fromHtml(fix('shein-ar-pattern-a.html'), 'https://ar.shein.com/x-p-453530243.html');
  ok('صفحة عربية حقيقية: الوصف فيه «في ليمار ستور»', /في ليمار ستور/.test(a.description) && !/شي إن|SHEIN|الدفع عند الاستلام|SAR/.test(a.description), a.description);
}

console.log('\n[خيارات] كل خيار بسعره ومخزونه (JSON-LD)');
{
  const g = fromHtml(fix('shein-productgroup.html'), 'https://us.shein.com/x-p-28052129.html');
  eq('مقاسات كخيارات', g.skus.map(v => v.size), ['XL', 'L', 'M', 'S']);
  ok('كل خيار بسعره', g.skus.every(v => v.price === 63.08));
  eq('لون المجموعة', g.groupColor, 'Khaki');
  const b = fromHtml(fix('shein-ar-pattern-b.html'), 'https://ar.shein.com/x-p-453108758.html');
  eq('خيارات «لون العدسات» بأسعار مختلفة', b.skus.map(v => [v.color, v.price, v.inStock]),
    [['قطعتين (رمادي ذهبي + شاي ذهبي)', 15.17, true], ['أوراق الشاي بإطار ذهبي', 10.11, false], ['إطار فضي قطعة رمادية', 10.11, true]]);
}


console.log('\n[تصنيف] سلسلة تصنيف شي إن الحقيقية (رئيسي ← فرعي ← …)');
{
  const a = fromHtml(fix('shein-ar-pattern-a.html'), 'https://ar.shein.com/x-p-453530243.html');
  eq('الأسماء بالترتيب', a.categories.map(n => n.name), ['ملابس واكسسوارات', 'اكسسوارات نسائية', 'نظارات نسائية وإكسسوارات نظارات', 'نظارات شمسية نسائية']);
  eq('المسار لكل قسم', a.categories.map(n => n.path.join('.')), ['3631', '3631.1765', '3631.1765.2841', '3631.1765.2841.3927']);
  const { categoryPath } = require('../extract.js');
  const ci = '<script>x={"cateInfos":{"1734":{"category_name":"سويترات نسائية","parent_ids":["4436","2030","2216","1734"],"is_leaf":"1"},"2030":{"category_name":"ملابس نسائية","parent_ids":["4436"],"is_leaf":"0"},"2216":{"category_name":"ملابسة منسوجة نسائية","parent_ids":["4436","2030"],"is_leaf":"0"},"4436":{"category_name":"ملابس نسائية","parent_ids":[],"is_leaf":"0"}}}</script>';
  const sw = categoryPath(ci, [], 'x', 'https://ar.shein.com/x-p-28052129.html');
  eq('نفس الاسم مرتين متتاليتين ← مرة واحدة', sw.map(n => n.name), ['ملابس نسائية', 'ملابسة منسوجة نسائية', 'سويترات نسائية']);
  eq('…والمسار يبقى كامل', sw[2].path, ['4436', '2030', '2216', '1734']);
  const g = fromHtml(fix('shein-productgroup.html'), 'https://us.shein.com/x-p-28052129.html');
  eq('شي إن بلا cateInfos ← بلا تصنيف (BreadcrumbList عندهم مخربط)', g.categories, []);
  const bc = '<html><head><title>Blue Mug</title><script type="application/ld+json">{"@type":"BreadcrumbList","itemListElement":[{"position":1,"name":"Home","item":"https://x.com/"},{"position":2,"name":"Kitchen","item":"https://x.com/k"},{"position":3,"name":"Mugs","item":"https://x.com/k/m"},{"position":4,"name":"Blue Mug","item":"https://x.com/p/1"}]}</script></head><body>' + 'x'.repeat(500) + '</body></html>';
  eq('موقع آخر: BreadcrumbList بدون «Home» واسم المنتج', fromHtml(bc, 'https://x.com/p/1').categories.map(n => n.name), ['Kitchen', 'Mugs']);
}

console.log('\n[J] وصف الموقع العام (صفحات شي إن الأردن) مش وصف منتج');
{
  const { storeDesc } = require('../extract.js');
  eq('عربي', storeDesc('من الأحذية إلى الملابس، ومن المعدات الرياضية إلى الإكسسوارات. يمكن العثور على جميع إلهام الموضة وأحدث الموديلات على موقع شي إن'), '');
  eq('إنجليزي', storeDesc('From shoes to clothing, from sports equipment to accessories. All fashion inspiration & the latest trends can be found at SHEIN'), '');
  ok('وصف منتج عادي ما بيتأثر', /^اكتشفوا أحدث قلادة/.test(storeDesc('اكتشفوا أحدث قلادة سوداء في شي إن، وتسوقوا قلادات نسائية.')));
}

console.log('\n[R] السعر الأصلي بدون عروض ولا تنزيلات');
{
  const r = fromHtml(fix('shein-retail.html'), 'https://ar.shein.com/x-p-453108758.html');
  eq('شي إن: السعر الأساسي = الأصلي (retailPrice) مش سعر العرض', r.price, 10.59);
  eq('شي إن: سعر كل خيار = الأصلي', r.skus.map(v => v.price), [10.59, 7.07, 7.07, 5]);
  eq('شي إن: الخيارات بأسمائها', r.skus.map(v => v.color), ['قطعتين', 'أوراق الشاي', 'إطار فضي', 'بدون خصم']);
  eq('شي إن: المخزون ما تغيّر', r.skus.map(v => v.inStock), [true, true, false, true]);

  // صفحة شي إن بدون sku_list ← نفس سعر JSON-LD (ما في شي نبدّله)
  const plain = fix('shein-retail.html').replace(/<body>[\s\S]*<\/body>/, '<body></body>');
  eq('بدون بيانات أصلية ← نفس السعر', fromHtml(plain, 'https://ar.shein.com/x-p-453108758.html').price, 9.83);

  // مواقع تانية: السعر المشطوب بـ JSON-LD (StrikethroughPrice / ListPrice)
  const ld = (spec) => '<script type="application/ld+json">' + JSON.stringify({ '@context': 'https://schema.org', '@type': 'Product', name: 'Wireless Earbuds Pro Max Bluetooth', image: 'https://img.example.com/e1.jpg',
    offers: { '@type': 'Offer', price: '19.99', priceCurrency: 'USD', priceSpecification: spec } }) + '</script>';
  eq('JSON-LD: StrikethroughPrice', fromHtml(ld([{ '@type': 'UnitPriceSpecification', priceType: 'https://schema.org/StrikethroughPrice', price: '39.99', priceCurrency: 'USD' }]), 'https://shop.example.com/p/1').price, 39.99);
  eq('JSON-LD: ListPrice', fromHtml(ld({ '@type': 'UnitPriceSpecification', priceType: 'ListPrice', price: 25 }), 'https://shop.example.com/p/1').price, 25);
  eq('JSON-LD: بدون سعر مشطوب ← نفس السعر', fromHtml(ld([{ '@type': 'UnitPriceSpecification', price: '19.99' }]), 'https://shop.example.com/p/1').price, 19.99);

  // الحالة المدمجة: originalPrice/listPrice قبل salePrice
  const st = (o) => '<script>window.__NEXT_DATA__ = ' + JSON.stringify({ props: { product: Object.assign({ productName: 'Soft Knit Cardigan Sweater' }, o) } }) + '</script>';
  eq('مدمجة: originalPrice', fromHtml(st({ salePrice: 8.5, originalPrice: '12.00' }), 'https://shop.example.com/p/2').price, 12);
  eq('مدمجة: list_price', fromHtml(st({ sale_price: 8.5, list_price: 11 }), 'https://shop.example.com/p/2').price, 11);
  eq('مدمجة: بدون أصلي ← salePrice', fromHtml(st({ salePrice: 8.5, price: 30 }), 'https://shop.example.com/p/2').price, 8.5);

  // النص الملصوق
  eq('نص: الأصلي بعد سعر العرض (‎-%)', fromText('فستان صيفي طويل بالورود\nUS$4.87\nUS$4.96\n-2%', '').price, 4.96);
  eq('نص: «خصم 36%»', fromText('فستان صيفي طويل بالورود\nUS$18.50 US$29.00 خصم 36%', '').price, 29);
  eq('نص: «36% off»', fromText('Floral Print Midi Dress Women\n$18.50 $29.00 36% OFF', '').price, 29);
  eq('نص: الأصلي أولًا', fromText('Floral Print Midi Dress Women\nUS$29.00 US$18.50 -36%', '').price, 29);
  eq('نص: سعرين بلا خصم ← الأول', fromText('Floral Print Midi Dress Women\nUS$18.50\nUS$3.00 شحن', '').price, 18.5);
  eq('نص: «الرقم ثم الرمز» الأصلي أولًا', fromText('فستان صيفي طويل بالورود\n4.96$ 4.87$ خصم 2%', '').price, 4.96);
  eq('نص: «الرقم ثم الرمز» العرض أولًا', fromText('فستان صيفي طويل بالورود\n4.87$ 4.96$ -2%', '').price, 4.96);
  eq('نص: الخصم قبل السعرين', fromText('Floral Print Midi Dress Women\n-36% US$18.50 US$29.00', '').price, 29);
  eq('نص: «2 $18.50» ← 18.5', fromText('Floral Print Midi Dress Women Pack of 2 $18.50', '').price, 18.5);
  eq('نص: ر.س', fromText('فستان صيفي طويل بالورود\nر.س 18.33 ر.س 18.66 -2%', '').price, 18.66);
  const jt = fromText('فستان صيفي طويل بالورود\nJOD3.66 JOD3.72 -2%', 'https://jo.shein.com/x-p-1.html');
  eq('نص: دينار أردني (JOD) ← الأصلي', [jt.price, jt.currency], [3.72, 'JOD']);
  eq('نص: «د.أ»', fromText('فستان صيفي طويل بالورود\n3.72 د.أ', '').currency, 'JOD');
  eq('نص: «د.إ» إماراتي مش أردني', fromText('فستان صيفي طويل بالورود\n13.72 د.إ', '').currency, 'AED');
  eq('نص: «بدأ 2024» مش سعر', fromText('فستان صيفي طويل بالورود بدأ 2024\nUS$5.10', '').price, 5.1);
  ok('دينار بدون ملاحظة «حوّله للدولار»', !jt.notes.some(n => /حوّله/.test(n)), JSON.stringify(jt.notes));
}

console.log('\n[X] الخيار التالت (مثل «نوع الموديلات») — موجود بـ sku_list بس، مش بـ JSON-LD');
{
  const html = fix('shein-extra-attr.html');
  const r = fromHtml(html, 'https://jo.shein.com/x-p-45249236.html');
  eq('7 خيارات (مش خيار واحد «مقاس واحد»)', r.skus.length, 7);
  eq('الخيار التالت لكل خيار بترتيب شي إن', r.skus.map(v => v.model), ['#1', '#2', '#3', '#5', '#6', 'حافة سنبلة القمح على شكل ماسة', 'حافة سنبلة القمح المستديرة المزدوجة']);
  eq('اسمه من شي إن', r.modelName, 'نوع الموديلات');
  eq('قائمة نوع الموديلات', r.models, r.skus.map(v => v.model));
  eq('اللون والمقاس متل ما هم (مش مخلوطين بالخيار التالت)', [...new Set(r.skus.map(v => (v.color || '') + '|' + v.size))], ['|مقاس واحد']);
  eq('كل خيار بسعره الأصلي (بدون عروض) ومخزونه', r.skus.map(v => [v.price, v.inStock]), [[1.8, true], [1.8, true], [1.8, true], [1.9, true], [2, false], [1.7, true], [1.9, true]]);
  eq('السعر الأساسي والعملة', [r.price, r.currency], [1.8, 'JOD']);
  // قيمة وحدة للخيار التالت (ما بتفرّق) ← بلا خيار تالت
  const one = html.replace(/"attr_value_name": "(#\d|حافة[^"]*)"/g, '"attr_value_name": "#1"').replace(/"attr_value_name":"(#\d|حافة[^"]*)"/g, '"attr_value_name":"#1"');
  const r1 = fromHtml(one, 'https://jo.shein.com/x-p-45249236.html');
  eq('قيمة وحدة ← بلا خيار تالت', [r1.models, r1.skus.some(v => v.model)], [[], false]);
  // نظارات «لون العدسات» (اللون بـ JSON-LD) ← ما تغيّرت
  const g = fromHtml(fix('shein-retail.html'), '');
  eq('خيارات JSON-LD الملونة ما تأثرت', [g.skus.map(v => v.color), g.models], [['قطعتين', 'أوراق الشاي', 'إطار فضي', 'بدون خصم'], []]);
}

console.log('\n[S] صورة كل خيار من شي إن (skuImages): الموديل/اللون المختار بيبيّن صورته');
{
  const r = fromHtml(fix('shein-extra-attr.html'), 'https://jo.shein.com/x-p-45249236.html');
  const tail = u => String(u || '').split('/').pop().slice(10, 22);
  eq('كل موديل بصورته (من صفحة شي إن الحقيقية)', r.skus.map(v => [v.model, tail(v.image)]), [
    ['#1', '1b6fff1a56ba'], ['#2', '2ab32ce363a4'], ['#3', '978dfc51a67c'], ['#5', '85b75d2a3a5d'], ['#6', 'aa18aa29e79f'],
    ['حافة سنبلة القمح على شكل ماسة', '3ccb599293de'], ['حافة سنبلة القمح المستديرة المزدوجة', 'defc553fbc0f']]);
  ok('الصور روابط كاملة https', r.skus.every(v => /^https:\/\/img\.ltwebstatic\.com\//.test(v.image)), JSON.stringify(r.skus.map(v => v.image)));
  ok('7 صور مختلفة', new Set(r.skus.map(v => v.image)).size === 7);
  // صفحة بلا skuImages ← الخيارات بدون صورة (ما منخترع)
  const b = fromHtml(fix('shein-ar-pattern-b.html'), '');
  ok('بلا skuImages ← بلا صورة خيار', b.skus.length > 0 && b.skus.every(v => !('image' in v)), JSON.stringify(b.skus));
  // ألوان داخل الصفحة (لون العدسات) إلها صورها بشي إن ← كل لون بصورته
  const html = fix('shein-retail.html').replace('</body>', '<script>var x = {"currentSkcImgInfo":{"skuImages":{"I0tea":"//img.ltwebstatic.com/v4/j/spmp/2026/04/20/a5/tea_thumbnail_900x.webp","I2silver":"//img.ltwebstatic.com/v4/j/spmp/2026/04/20/b6/silver_thumbnail_900x.webp"}}};</script></body>');
  const g = fromHtml(html, '');
  eq('صورة كل لون من skuImages (واللي ما إلو صورة بدونها)', g.skus.map(v => [v.color, v.image || null]), [
    ['قطعتين', null], ['أوراق الشاي', 'https://img.ltwebstatic.com/v4/j/spmp/2026/04/20/a5/tea_thumbnail_900x.webp'],
    ['إطار فضي', 'https://img.ltwebstatic.com/v4/j/spmp/2026/04/20/b6/silver_thumbnail_900x.webp'], ['بدون خصم', null]]);
  eq('الأسعار ما تأثرت', g.skus.map(v => v.price), fromHtml(fix('shein-retail.html'), '').skus.map(v => v.price));
}

console.log('\n[T] تيمو: صفحة زاحف محركات البحث (JSON-LD) + روابط المشاركة');
{
  const E = require('../extract.js');
  eq('temu.to = تيمو (رابط مشاركة التطبيق)', E.sourceOf('https://temu.to/k/eAbC123'), 'temu');
  eq('cleanUrl من نص المشاركة', cleanUrl('شوف هالمنتج https://temu.to/k/eAbC123 🔥'), { url: 'https://temu.to/k/eAbC123', source: 'temu' });
  const d = fromHtml(fix('temu-jo-shirt.html'), 'https://www.temu.com/jo/x-g-605945207871639.html');
  ok('تيمو الأردن: الاسم بالعربي', /^تي شيرتات نسائية بأكمام قصيرة/.test(d.title), d.title);
  eq('السعر بالدينار', [d.price, d.currency], [5.33, 'JOD']);
  eq('نافد ← الخيار الوحيد مش متوفر', d.skus.map(v => v.inStock), [false]);
  eq('التصنيف بلا «TEMU» (اسم الموقع)', d.categories.map(n => n.name), ['ملابس نسائية بمقاسات كبيرة', 'قمصان رياضية بمقاس كبير']);
  eq('مسار التصنيف من الرئيسي', d.categories[1].path, [d.categories[0].id, d.categories[1].id]);
  ok('12 صورة من تيمو', d.images.length === 12 && d.images.every(u => /^https:\/\/img\.kwcdn\.com\//.test(u)), d.images.length);
  const us = fromHtml(fix('temu-us-case.html'), 'https://www.temu.com/x-g-606650823977589.html');
  eq('الموقع العام: التصنيف بلا TEMU', us.categories.map(n => n.name), ['Cell Phones & Accessories', 'Cases, Holsters & Sleeves']);
  eq('الموقع العام: السعر بالدولار', [us.price, us.currency], [3.01, 'USD']);
}

console.log('\n' + (fail ? '❌ فشل ' + fail + ' / نجح ' + pass : '✅ كل الاختبارات ناجحة (' + pass + ')'));
process.exit(fail ? 1 : 0);
