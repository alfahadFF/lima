/* alfa-bulk.js — تبويب «استيراد تصنيف» بلوحة الإدارة (منفصل عن باقي اللوحة).
   بيجيب منتجات تصنيف/بحث من شي إن الأردن بحد أعلى للسعر (دالة shein-list — الأكثر مبيعًا أول)،
   وبيضيف كل منتج كامل متل اللصق والحفظ بالضبط: نفس دالة الاستيراد (import-product) ونفس حساب اللوحة —
   الاسم، الصور (صور كل لون)، الألوان والمقاسات ونوع الموديلات، سعر كل خيار، سعر شي إن + الزيادة، والفئة.
   ما بيغيّر شي بالكود الموجود: بيستعمل دوال اللوحة متل ما هي
   (fetchImport، tagImages، importVariants، withColorTitles، ensureCatPath، percentFor، usdOfJod، jodOfUsd، joinSize، loadCats، loadProducts). */
(function () {
  const btn = document.querySelector('[data-tab="bulk"]'), sec = document.getElementById('t-bulk');
  if (!btn || !sec) return;
  const T = Object.assign({ gap: 2500, retry: 3000, page: 1000, pause: [60000, 120000] }, window.BULK_TIMING || {});
  const PAGES = 100;   // أقصى عدد صفحات (20 منتج بالصفحة) منمرق عليها بكل مرة
  const el = id => document.getElementById(id);
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  /* ---- التبويب: tab() الموجود بيخبّي باقي التبويبات لما ينضغط زرنا (data-tab) ← منظهّر تبويبنا،
     ومنخبّيه لحاله أول ما يبيّن أي تبويب تاني — بدون ما نغيّر tab() ---- */
  const show = on => { sec.hidden = !on; btn.setAttribute('aria-pressed', String(on)); };
  btn.addEventListener('click', () => show(true));
  const others = ['t-products', 't-form', 't-cats'].map(el).filter(Boolean);
  const mo = new MutationObserver(() => { if (others.some(x => !x.hidden)) show(false); });
  others.forEach(x => mo.observe(x, { attributes: true, attributeFilter: ['hidden'] }));

  const q = el('b-q'), max = el('b-max'), count = el('b-count');
  const goPub = el('b-go'), goDraft = el('b-go-draft'), stop = el('b-stop'), msg = el('b-msg'), log = el('b-log');
  const inputs = [q, max, count, goPub, goDraft];
  let running = false, stopAsked = false, wake = null;

  const digits = s => String(s ?? '').replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[٫,]/g, '.').trim();
  const norm = t => String(t || '').replace(/\s+/g, ' ').trim().toLowerCase();
  const short = t => { t = String(t || '').replace(/\s+/g, ' ').trim(); return t.length > 70 ? t.slice(0, 70) + '…' : t; };
  const idOf = u => (String(u || '').match(/-p-(\d{5,})/) || [])[1] || '';
  const line = (good, html) => log.insertAdjacentHTML('beforeend',
    `<div class="b-row" style="display:flex;gap:8px;padding:7px 0;border-bottom:1px dashed var(--line);font-size:.92rem;overflow-wrap:anywhere;min-width:0">
      <b style="flex:none;color:${good ? '#1a7f37' : 'var(--bad)'}">${good ? '✓' : '✗'}</b><span style="min-width:0">${html}</span></div>`);

  async function token() {
    const { data: { session } } = await sb.auth.getSession();
    if (!session) throw Object.assign(new Error('سجّل الدخول أولاً'), { stop: true });
    return session.access_token;
  }
  async function listPage(text, mx, page) {
    let tok;
    try { tok = await token(); } catch (e) { return { ok: false, error: e.message, stop: true }; }
    try {
      const r = await fetch('/.netlify/functions/shein-list?q=' + encodeURIComponent(text) + '&max=' + encodeURIComponent(mx) + '&page=' + page,
        { headers: { Authorization: 'Bearer ' + tok } });
      return await r.json();
    } catch (e) { return { ok: false, error: 'ما وصل رد من السيرفر' }; }
  }
  // منتجات المتجر: أرقام شي إن (من رابط المصدر) والأسماء ← ما بتنضاف مرة تانية
  async function storeKeys() {
    const ids = new Set(), titles = new Set();
    for (let from = 0; from < 100000; from += 1000) {
      const { data, error } = await sb.from('products').select('source_url,title').range(from, from + 999);
      if (error) throw new Error('ما قدرنا نقرأ منتجات المتجر: ' + (error.message || ''));
      (data || []).forEach(p => { const id = idOf(p.source_url); if (id) ids.add(id); if (p.title) titles.add(norm(p.title)); });
      if (!data || data.length < 1000) break;
    }
    return { ids, titles };
  }
  async function wait(ms, text) {
    const end = Date.now() + ms;
    while (Date.now() < end && !stopAsked) { msg.textContent = text(Math.ceil((end - Date.now()) / 1000)); await sleep(Math.min(1000, end - Date.now())); }
  }
  // خيارات المنتج متل اللصق والحفظ: كل خيار من شي إن بسعره ومخزونه، وإلا الألوان × المقاسات × نوع الموديلات
  function variantsOf(j, base) {
    if ((j.skus || []).length) return importVariants(j, base, MARKUP);
    const L = a => (a || []).length ? a : [null], out = new Set(j.soldOut || []);
    return L(j.colors).flatMap(c => L(j.sizes).flatMap(s => L(j.models).map(m =>
      ({ color: c || null, size: joinSize(s || null, m, j.modelName), in_stock: !(s && out.has(s)), price_override: null }))));
  }

  // منتج واحد: نفس استيراد اللصق ← حفظ بنفس حساب «حفظ ونشر». بيرجّع الكود، أو بيرمي سبب التخطي
  async function importOne(it, mx, st, keys) {
    const partial = x => x.patterns && x.patterns.priced < x.patterns.total;
    let j = await fetchImport(it.url);
    if (!j.ok || partial(j)) { await sleep(T.retry); if (!stopAsked) j = await fetchImport(it.url); }
    // شي إن عم يعطي أسعار غلط (من كترة الجلب) ← منستنى ومنعيد، وإذا لسا ← منوقف (ولا منتج بسعر غلط)
    for (let k = 0; j.ok && j.badPrice && k < T.pause.length && !stopAsked; k++) {
      await wait(T.pause[k], s => 'شي إن عم يعطي أسعار غلط هلق (من كترة الجلب) — منستنى ' + s + ' ثانية ومنكمّل…');
      if (!stopAsked) j = await fetchImport(it.url);
    }
    if (j.ok && j.badPrice) throw Object.assign(new Error('شي إن عم يعطي أسعار غلط هلق'), { stop: true, bad: true });
    if (j.error === 'سجّل الدخول أولاً') throw Object.assign(new Error(j.error), { stop: true });
    if (j.ok && j.notJo) throw new Error('مش موجود بشي إن الأردن');
    if (!j.ok || j.price == null) throw new Error('ما انجلب');
    if (partial(j)) throw new Error('نقشات ناقصة');
    const cur = String(j.currency || 'USD').toUpperCase();
    const jod = cur === 'JOD' ? Number(j.price) : cur === 'USD' ? jodOfUsd(Number(j.price)) : null;
    if (jod == null) throw new Error('السعر مش بالدينار ولا بالدولار');
    if (jod > mx + 1e-9) throw new Error('سعره ' + jod.toFixed(2) + ' د.أ — فوق الحد');
    if ((j.skus || []).length && !j.skus.some(v => v.inStock !== false)) throw new Error('نافد');
    const title = String(j.title || '').trim();
    if (!title) throw new Error('بلا اسم');
    // موجود بالمتجر (نفس الرقم، أو نفس الاسم، أو اسم لون منه) ← ما منضيفه مرة تانية
    const url = String(j.url || j.source_url || it.url).trim();
    if ((idOf(url) && keys.ids.has(idOf(url))) || keys.titles.has(norm(title)) || Object.values(j.colorTitles || {}).some(t => keys.titles.has(norm(t))))
      throw Object.assign(new Error('موجود بالمتجر'), { dup: true });
    if (cur === 'JOD') j = Object.assign({}, j, { price: usdOfJod(j.price), skus: (j.skus || []).map(v => Object.assign({}, v, { price: v.price == null ? null : usdOfJod(v.price) })) });
    const imgs = tagImages(j).map(x => String(x).trim()).filter(Boolean);
    if (!imgs.length) throw new Error('بلا صور');
    const price = j.price, want = r2(price + MARKUP), vs = variantsOf(j, price);
    const row = {
      title, source_url: url || null, shein_price: price, margin_percent: percentFor(price, MARKUP),
      category_id: (j.categories || []).length ? await ensureCatPath(j.categories) : null,
      description: withColorTitles(j.description || '', j.colorTitles).replace(/\r\n?/g, '\n').trim() || null, status: st
    };
    const write = () => sb.from('products').insert(row).select('id,code,final_price').single();
    let { data, error } = await write();
    if (error && error.code === '22P02' && /integer/i.test(error.message || '')) { row.margin_percent = Math.round(row.margin_percent); ({ data, error } = await write()); }
    if (error) throw new Error('ما انحفظ: ' + (error.message || ''));
    try {
      // لو قاعدة البيانات قرّبت السعر لغير «سعر شي إن + الزيادة» ← نثبّت السعر الصحيح على الخيارات (متل «حفظ ونشر»)
      if (data.final_price != null && Math.abs(data.final_price - want) > 0.004) vs.forEach(v => { if (v.price_override == null) v.price_override = want; });
      let r = await sb.from('product_images').insert(imgs.map((u, i) => ({ product_id: data.id, url: u, sort_order: i }))); if (r.error) throw r.error;
      r = await sb.from('product_variants').insert(vs.map(v => ({ product_id: data.id, ...v }))); if (r.error) throw r.error;
    } catch (e) {
      // ما منخلّي منتج ناقص (بلا صور أو خيارات) بالمتجر
      try { await sb.from('product_images').delete().eq('product_id', data.id); await sb.from('product_variants').delete().eq('product_id', data.id); await sb.from('products').delete().eq('id', data.id); } catch (e2) {}
      throw new Error('ما انحفظ: ' + (e.message || ''));
    }
    keys.ids.add(idOf(url) || it.id); keys.titles.add(norm(title));
    return { code: data.code, jod, final: want, title };
  }

  async function lockScreen() { try { if (navigator.wakeLock && document.visibilityState === 'visible') wake = await navigator.wakeLock.request('screen'); } catch (e) { wake = null; } }
  function unlockScreen() { try { if (wake) wake.release(); } catch (e) {} wake = null; }
  document.addEventListener('visibilitychange', () => { if (running && document.visibilityState === 'visible') lockScreen(); });
  window.addEventListener('beforeunload', e => { if (running) { e.preventDefault(); e.returnValue = ''; } });

  async function run(st) {
    if (running) return;
    const text = q.value.trim(), mx = Math.round(parseFloat(digits(max.value)) * 100) / 100, n = parseInt(digits(count.value), 10);
    if (!text) { msg.textContent = 'اكتب كلمة بحث أو الصق رابط تصنيف من شي إن'; q.focus(); return; }
    if (!(mx > 0 && mx <= 1000)) { msg.textContent = 'اكتب أعلى سعر بالدينار (مثلاً 2.5)'; max.focus(); return; }
    if (!(n >= 1 && n <= 50)) { msg.textContent = 'العدد من 1 لـ 50'; count.focus(); return; }
    const refresh = el('refresh');
    if (refresh && refresh.disabled) { msg.textContent = 'استنى «تحديث المنتجات من شي إن» يخلص أول'; return; }

    running = true; stopAsked = false; stop.hidden = false; stop.disabled = false; log.innerHTML = '';
    inputs.forEach(x => { x.disabled = true; });
    if (refresh) refresh.disabled = true;   // ما في جلب تاني من شي إن بنفس الوقت (الجلب الكتير بيخرب الأسعار)
    lockScreen();
    let added = 0, skipped = 0, dup = 0, total = null, maxPage = 1, end = '';
    const seen = new Set();
    try {
      msg.textContent = 'جاري التحضير…';
      const keys = await storeKeys();
      outer:
      for (let page = 1; added < n && !stopAsked; page++) {
        if (page > Math.min(maxPage, PAGES)) break;
        msg.textContent = 'جاري جلب قائمة المنتجات من شي إن' + (page > 1 ? ' (صفحة ' + page + ')' : '') + '…';
        let L = await listPage(text, mx, page);
        if (!L.ok && !L.stop && !stopAsked) { await sleep(T.retry); L = await listPage(text, mx, page); }
        if (!L.ok) { end = L.error || 'ما وصلت قائمة المنتجات'; break; }
        if (total == null) { total = L.total || 0; maxPage = L.maxPage || 1; }
        for (const it of L.items || []) {
          if (added >= n || stopAsked) break outer;
          const k = it.spu || it.id;
          if (seen.has(k)) continue;
          seen.add(k);
          if (keys.ids.has(it.id) || keys.titles.has(norm(it.title))) { dup++; continue; }
          msg.textContent = 'انضاف ' + added + ' من ' + n + ' — هلق: ' + short(it.title);
          try {
            const r = await importOne(it, mx, st, keys);
            added++;
            line(true, `<bdi>${esc(r.code)}</bdi> — ${esc(short(r.title))} — <bdi>${esc(r.jod.toFixed(2))} د.أ</bdi> ← <bdi>$${esc(r.final.toFixed(2))}</bdi>`);
          } catch (e) {
            if (stopAsked) break outer;   // وقّفته وهو عم يستنى ← بدون سبب فشل
            if (e.dup) { dup++; continue; }
            line(false, esc(short(it.title)) + ' — ' + esc(e.message || 'فشل'));
            if (e.stop) {
              end = e.bad ? 'شي إن عم يعطي أسعار غلط هلق (من كترة الجلب) — وقفنا. اضغط الزر مرة تانية بعد شوي وبيكمّل (اللي انضافوا ما بينضافوا مرة تانية)' : e.message;
              break outer;
            }
            skipped++;
          }
          if (added < n && !stopAsked) await sleep(T.gap);
        }
        if (!(L.items || []).length && page >= (L.maxPage || 1)) break;
        if (added < n && !stopAsked) await sleep(T.page);
      }
    } catch (e) { end = e.message || 'صار خطأ'; }
    running = false; stop.hidden = true;
    inputs.forEach(x => { x.disabled = false; });
    if (refresh) refresh.disabled = false;
    unlockScreen();
    const sum = 'انضاف ' + added + ' منتج' + (added && st === 'draft' ? ' (مسودة)' : '') + (skipped ? ' — تخطّينا ' + skipped : '') + (dup ? ' — ' + dup + ' موجودين بالمتجر' : '');
    msg.textContent = end ? sum + '. ' + end
      : stopAsked ? 'وقّفته — ' + sum
      : added >= n ? sum + ' ✓'
      : sum + ' — خلصت منتجات شي إن بهالسعر';
    toast(msg.textContent);
    try { await loadCats(); await loadProducts(); } catch (e) {}
  }
  goPub.addEventListener('click', () => run('published'));
  goDraft.addEventListener('click', () => run('draft'));
  stop.addEventListener('click', () => { if (!running) return; stopAsked = true; stop.disabled = true; msg.textContent = 'منوقّف بعد المنتج الحالي…'; });
})();
