/* alfa-bulk.js — تبويب «استيراد تصنيف» بلوحة الإدارة (منفصل عن باقي اللوحة).
   ① «عرض المنتجات»: منتجات تصنيف/بحث من شي إن الأردن بحد أعلى للسعر (دالة shein-list — الأكثر مبيعًا أول) كمصغرات:
      الصورة + السعر الأصلي بالدينار + الاسم. الموجود بالمتجر معلّم وما بينختار.
   ② بتختار لحد 50 (ضغطة على الصورة، أو «تحديد أول 50») ← «استيراد ونشر» / «استيراد كمسودة».
   ③ كل منتج مختار بينضاف كامل متل اللصق والحفظ بالضبط: نفس دالة الاستيراد (import-product) ونفس حساب اللوحة —
      الاسم، الصور (صور كل لون)، الألوان والمقاسات ونوع الموديلات، سعر كل خيار، سعر شي إن + الزيادة، والفئة.
   السرعة: ورا بعض بدون استراحة (متل اللصق). إذا شي إن بلّش يعطي أسعار غلط (من كترة الجلب) ← بيستنى وبيكمّل أبطأ،
   وما بينحفظ ولا منتج بسعر غلط.
   ما بيغيّر شي بالكود الموجود: بيستعمل دوال اللوحة متل ما هي
   (fetchImport، tagImages، importVariants، withColorTitles، ensureCatPath، percentFor، usdOfJod، jodOfUsd، joinSize، loadCats، loadProducts). */
(function () {
  const btn = document.querySelector('[data-tab="bulk"]'), sec = document.getElementById('t-bulk');
  if (!btn || !sec) return;
  const T = Object.assign({ gap: 0, slow: 2500, retry: 3000, page: 300, pause: [60000, 120000] }, window.BULK_TIMING || {});
  const MAX = 50, LOAD = 3, PAGES = 100;   // لحد 50 بالمرة؛ كل «عرض» = 3 صفحات (60 منتج)؛ أقصى 100 صفحة
  const el = id => document.getElementById(id);
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  /* ---- التبويب: tab() الموجود بيخبّي باقي التبويبات لما ينضغط زرنا (data-tab) ← منظهّر تبويبنا،
     ومنخبّيه لحاله أول ما يبيّن أي تبويب تاني — بدون ما نغيّر tab() ---- */
  const show = on => { sec.hidden = !on; btn.setAttribute('aria-pressed', String(on)); };
  btn.addEventListener('click', () => show(true));
  const others = ['t-products', 't-form', 't-cats'].map(el).filter(Boolean);
  const mo = new MutationObserver(() => { if (others.some(x => !x.hidden)) show(false); });
  others.forEach(x => mo.observe(x, { attributes: true, attributeFilter: ['hidden'] }));

  const q = el('b-q'), max = el('b-max'), showBtn = el('b-show'), msg = el('b-msg'), grid = el('b-grid');
  const moreBox = el('b-more-box'), more = el('b-more'), bar = el('b-bar'), cnt = el('b-count');
  const selAll = el('b-all'), selNone = el('b-none'), goPub = el('b-go'), goDraft = el('b-go-draft'), stop = el('b-stop'), prog = el('b-prog');
  const lockable = [q, max, showBtn, more, selAll, selNone, goPub, goDraft];
  let S = null;                 // القائمة المعروضة: { text, mx, page, maxPage, total, items: Map(رقم ← منتج), order, spus, keys }
  const picked = new Set();     // أرقام المنتجات المختارة
  let busy = false, running = false, stopAsked = false, wake = null;

  const digits = s => String(s ?? '').replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[٫,]/g, '.').trim();
  const norm = t => String(t || '').replace(/\s+/g, ' ').trim().toLowerCase();
  const idOf = u => (String(u || '').match(/-p-(\d{5,})/) || [])[1] || '';
  // مصغّرة خفيفة من سيرفر صور شي إن (270×360 webp ≈ 5KB بدل 300KB)، وإذا ما اشتغلت ← الصورة الأصلية
  const thumb = u => /ltwebstatic\.com\//.test(String(u || '')) ? String(u).replace(/(_thumbnail_\d+x\d*)?\.(jpe?g|png|webp)$/i, '_thumbnail_270x360.webp') : String(u || '');

  const say = t => { msg.textContent = t; prog.textContent = t; prog.hidden = !t; };
  // all: وقت الاستيراد كل شي مقفول؛ وقت جلب الصور بس الخانات والأزرار (الاختيار بيضل شغّال)
  function lock(on, all) {
    (on && !all ? [q, max, showBtn, more, goPub, goDraft] : lockable).forEach(x => { x.disabled = on; });
    grid.classList.toggle('locked', on && !!all);
    if (!on) counter();
  }
  function counter() { cnt.textContent = picked.size; }
  function sync() {
    grid.querySelectorAll('.bk-card').forEach(c => c.setAttribute('aria-pressed', String(picked.has(c.dataset.id))));
    counter();
  }
  const card = it => `<button type="button" class="bk-card" data-id="${esc(it.id)}" data-state="${it.state}" aria-pressed="false"${it.state === 'have' ? ' disabled' : ''}>
      <img src="${esc(thumb(it.image))}" data-full="${esc(it.image)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src=this.dataset.full">
      <span class="bk-price"><bdi>${esc(Number(it.retail).toFixed(2))} د.أ</bdi></span>
      <span class="bk-title">${esc(it.title)}</span>
      <span class="bk-tag">${it.state === 'have' ? 'موجود بالمتجر' : ''}</span></button>`;
  function mark(id, state, text) {
    const it = S.items.get(id); if (it) it.state = state;
    const c = grid.querySelector(`.bk-card[data-id="${id}"]`); if (!c) return;
    c.dataset.state = state;
    const tag = c.querySelector('.bk-tag');
    tag.textContent = text || '';
    tag.className = 'bk-tag' + (state === 'done' ? ' ok' : state === 'fail' ? ' bad' : '');
    if (state === 'done' || state === 'have' || state === 'fail') picked.delete(id);
    c.disabled = state === 'done' || state === 'have';
    c.setAttribute('aria-pressed', String(picked.has(id)));
    counter();
  }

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
  const haveIt = (it, keys) => keys.ids.has(it.id) || keys.titles.has(norm(it.title));

  /* ---------- ① عرض المنتجات كمصغرات ---------- */
  async function load(n) {
    busy = true; lock(true, false);
    try {
      for (let k = 0; k < n && S.page < S.maxPage; k++) {
        msg.textContent = 'جاري جلب المنتجات من شي إن…';
        let L = await listPage(S.text, S.mx, S.page + 1);
        if (!L.ok && !L.stop) { await sleep(T.retry); L = await listPage(S.text, S.mx, S.page + 1); }
        if (!L.ok) { S.err = L.error || 'ما وصلت قائمة المنتجات من شي إن — جرّب مرة تانية'; break; }
        S.err = ''; S.page++;
        if (S.total == null) { S.total = L.total || 0; S.maxPage = Math.min(L.maxPage || 1, PAGES); }
        const add = [];
        for (const x of L.items || []) {
          const key = x.spu || x.id;
          if (S.items.has(x.id) || S.spus.has(key)) continue;   // نفس المنتج بلون تاني
          S.spus.add(key);
          x.state = haveIt(x, S.keys) ? 'have' : 'new';
          S.items.set(x.id, x); S.order.push(x.id); add.push(x);
        }
        grid.insertAdjacentHTML('beforeend', add.map(card).join(''));
        if (S.page === 1 && add.length) msg.scrollIntoView({ block: 'start', behavior: 'smooth' });
        if (k < n - 1 && S.page < S.maxPage) await sleep(T.page);
      }
    } finally { busy = false; lock(false); }
    const have = S.order.filter(id => S.items.get(id).state === 'have').length;
    msg.textContent = S.err && !S.order.length ? S.err
      : !S.order.length ? 'ما في منتجات بشي إن الأردن بهالسعر'
      : 'بشي إن ' + S.total + ' منتج بهالسعر — معروض ' + S.order.length + (have ? ' (منهم ' + have + ' موجودين بالمتجر)' : '')
        + '. اضغط على الصور لتختار (لحد ' + MAX + ')' + (S.err ? ' — ' + S.err : '');
    moreBox.hidden = !(S.page < S.maxPage);
    bar.hidden = !S.order.length;
  }
  showBtn.addEventListener('click', async () => {
    if (running || busy) return;
    const text = q.value.trim(), mx = Math.round(parseFloat(digits(max.value)) * 100) / 100;
    if (!text) { msg.textContent = 'اكتب كلمة بحث أو الصق رابط تصنيف من شي إن'; q.focus(); return; }
    if (!(mx > 0 && mx <= 1000)) { msg.textContent = 'اكتب أعلى سعر بالدينار (مثلاً 2.5)'; max.focus(); return; }
    grid.innerHTML = ''; picked.clear(); counter(); bar.hidden = true; moreBox.hidden = true; S = null; prog.hidden = true;
    busy = true; lock(true, false); msg.textContent = 'جاري التحضير…';
    let keys;
    try { keys = await storeKeys(); } catch (e) { msg.textContent = e.message; return; } finally { busy = false; lock(false); }
    S = { text, mx, page: 0, maxPage: 1, total: null, items: new Map(), order: [], spus: new Set(), keys, err: '' };
    await load(LOAD);
  });
  [q, max].forEach(x => x.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); showBtn.click(); } }));
  more.addEventListener('click', () => { if (!running && !busy && S) load(LOAD); });

  /* ---------- ② الاختيار ---------- */
  grid.addEventListener('click', e => {
    const c = e.target.closest('.bk-card');
    if (!c || c.disabled || running) return;
    const id = c.dataset.id;
    if (picked.has(id)) picked.delete(id);
    else if (picked.size >= MAX) { toast('الحد ' + MAX + ' منتج بالمرة'); return; }
    else picked.add(id);
    c.setAttribute('aria-pressed', String(picked.has(id)));
    counter();
  });
  selAll.addEventListener('click', () => {
    if (running || !S) return;
    for (const id of S.order) { if (picked.size >= MAX) break; if (S.items.get(id).state === 'new') picked.add(id); }
    sync();
    if (picked.size < MAX && S.page < S.maxPage) toast('اخترنا ' + picked.size + ' — اضغط «عرض المزيد» لتختار أكتر');
  });
  selNone.addEventListener('click', () => { if (!running) { picked.clear(); sync(); } });

  /* ---------- ③ الاستيراد ---------- */
  async function wait(ms, text) {
    const end = Date.now() + ms;
    while (Date.now() < end && !stopAsked) { say(text(Math.ceil((end - Date.now()) / 1000))); await sleep(Math.min(1000, end - Date.now())); }
  }
  // خيارات المنتج متل اللصق والحفظ: كل خيار من شي إن بسعره ومخزونه، وإلا الألوان × المقاسات × نوع الموديلات
  function variantsOf(j, base) {
    if ((j.skus || []).length) return importVariants(j, base, MARKUP);
    const L = a => (a || []).length ? a : [null], out = new Set(j.soldOut || []);
    return L(j.colors).flatMap(c => L(j.sizes).flatMap(s => L(j.models).map(m =>
      ({ color: c || null, size: joinSize(s || null, m, j.modelName), in_stock: !(s && out.has(s)), price_override: null }))));
  }
  // منتج واحد: نفس استيراد اللصق ← حفظ بنفس حساب «حفظ ونشر». بيرجّع الكود، أو بيرمي سبب التخطي
  async function importOne(it, mx, st, keys, onBad) {
    const partial = x => x.patterns && x.patterns.priced < x.patterns.total;
    let j = await fetchImport(it.url);
    if (!j.ok || partial(j)) { await sleep(T.retry); if (!stopAsked) j = await fetchImport(it.url); }
    // شي إن عم يعطي أسعار غلط (من كترة الجلب) ← منبطّئ، منستنى ومنعيد، وإذا لسا ← منوقف (ولا منتج بسعر غلط)
    if (j.ok && j.badPrice) onBad();
    for (let k = 0; j.ok && j.badPrice && k < T.pause.length && !stopAsked; k++) {
      await wait(T.pause[k], s => 'شي إن عم يعطي أسعار غلط حالياً (من كترة الجلب) — منستنى ' + s + ' ثانية ومنكمّل أبطأ…');
      if (!stopAsked) j = await fetchImport(it.url);
    }
    if (j.ok && j.badPrice) throw Object.assign(new Error('شي إن عم يعطي أسعار غلط حالياً'), { stop: true, bad: true });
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
    if (running || busy || !S) return;
    const list = S.order.filter(id => picked.has(id)).map(id => S.items.get(id));
    if (!list.length) { msg.textContent = 'اختار منتجات أول (اضغط على الصور)'; return; }
    const refresh = el('refresh');
    if (refresh && refresh.disabled) { msg.textContent = 'استنى «تحديث المنتجات من شي إن» يخلص أول'; return; }
    running = true; stopAsked = false; lock(true, true); goPub.hidden = goDraft.hidden = true; stop.hidden = false; stop.disabled = false;
    if (refresh) refresh.disabled = true;   // ما في جلب تاني من شي إن بنفس الوقت (الجلب الكتير بيخرب الأسعار)
    lockScreen();
    // منتجات المتجر من جديد (يمكن انضاف شي باللصق من وقت ما انعرضت القائمة)
    try { S.keys = await storeKeys(); } catch (e) { say(e.message); }
    let added = 0, failed = 0, dup = 0, gap = T.gap, end = '';
    for (const [i, it] of list.entries()) {
      if (stopAsked) break;
      say('جاري الاستيراد ' + (i + 1) + ' من ' + list.length + (added ? ' — انضاف ' + added : '') + '…');
      if (haveIt(it, S.keys)) { dup++; mark(it.id, 'have', 'موجود بالمتجر'); continue; }
      mark(it.id, 'busy', 'جاري…');
      try {
        const r = await importOne(it, S.mx, st, S.keys, () => { gap = Math.max(gap, T.slow); });
        added++; mark(it.id, 'done', '✓ ' + r.code);
      } catch (e) {
        if (stopAsked) { mark(it.id, 'new', ''); break; }   // وقّفته وهو عم يستنى ← بيضل مختار
        if (e.dup) { dup++; mark(it.id, 'have', 'موجود بالمتجر'); continue; }
        failed++; mark(it.id, 'fail', '✗ ' + (e.message || 'فشل'));
        if (e.stop) {
          end = e.bad ? 'شي إن عم يعطي أسعار غلط حالياً (من كترة الجلب) — وقفنا. الباقي لسا مختار — اضغط استيراد بعد شوي وبيكمّل' : e.message;
          break;
        }
      }
      if (gap && i < list.length - 1 && !stopAsked) await sleep(gap);
    }
    running = false; stop.hidden = true; goPub.hidden = goDraft.hidden = false; lock(false);
    if (refresh) refresh.disabled = false;
    unlockScreen();
    const sum = 'انضاف ' + added + ' منتج' + (added && st === 'draft' ? ' (مسودة)' : '') + (failed ? ' — ما انضاف ' + failed : '') + (dup ? ' — ' + dup + ' موجودين بالمتجر' : '');
    say(end ? sum + '. ' + end
      : stopAsked ? 'وقّفته — ' + sum + (picked.size ? '. الباقي لسا مختار — اضغط استيراد لتكمّل' : '')
      : sum + ' ✓');
    toast(msg.textContent);
    try { await loadCats(); await loadProducts(); } catch (e) {}
  }
  goPub.addEventListener('click', () => run('published'));
  goDraft.addEventListener('click', () => run('draft'));
  stop.addEventListener('click', () => { if (!running) return; stopAsked = true; stop.disabled = true; say('منوقّف بعد المنتج الحالي…'); });
})();
