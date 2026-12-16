// test/fx.test.js — node test/fx.test.js
// دالة سعر الدولار: سعر الشارع بالليرة الجديدة + هامش 2.5% (زيادة أمان + ثبات)،
// مع تعويض الشبكة (fetch) وذاكرة Netlify Blobs بدل الاتصال الحقيقي.
const fs = require('fs');
const path = require('path');
const fx = require('../netlify/functions/fx-rate.js');
const { handler, parseSpToday, decide } = fx;

const page = fs.readFileSync(path.join(__dirname, 'fixtures', 'sptoday-usd.html'), 'utf8');
let pass = 0, fail = 0;
const eq = (n, g, w) => {
  if (JSON.stringify(g) === JSON.stringify(w)) { pass++; console.log('  ✓ ' + n); }
  else { fail++; console.log('  ✗ ' + n + '\n      got:  ' + JSON.stringify(g) + '\n      want: ' + JSON.stringify(w)); }
};

// ذاكرة وهمية (بدل Netlify Blobs)
let mem = null, writes = 0, storeBroken = false;
fx.makeStore = () => {
  if (storeBroken) throw new Error('The environment has not been configured to use Netlify Blobs');
  return { get: async () => (mem ? JSON.parse(JSON.stringify(mem)) : null), set: async v => { writes++; mem = JSON.parse(JSON.stringify(v)); } };
};
const reset = () => { mem = null; writes = 0; storeBroken = false; };

const now = () => new Date().toISOString();
const lira = (market, cbs = { currency: 'USD', buy: 134, sell: 135 }) => ({
  disclaimer: '…', timestampUtc: now(), cbsRates: [cbs], marketRates: market ? [market] : [], effectiveRates: []
});
const usd = (sell, at = now()) => ({ body: lira({ currency: 'USD', buy: sell - 0.5, sell, timestampUtc: at }) });
let routes = {}, calls = [];
global.fetch = async (url) => {
  const u = String(url); calls.push(u);
  const key = Object.keys(routes).find(k => u.includes(k));
  const r = key ? routes[key] : { status: 404, body: 'not found' };
  if (r.hang) return new Promise((_, rej) => setTimeout(() => rej(Object.assign(new Error('aborted'), { name: 'AbortError' })), 10));
  if (r.throw) throw new Error('network down');
  return new Response(typeof r.body === 'string' ? r.body : JSON.stringify(r.body), { status: r.status || 200 });
};
const call = async () => { calls = []; const r = await handler({ httpMethod: 'GET', headers: {} }); return { status: r.statusCode, headers: r.headers, body: JSON.parse(r.body) }; };

(async () => {
  console.log('\n[1] LiraScope: سعر السوق السوداء (مبيع) مش المركزي');
  reset(); routes = { lirascope: { body: lira({ currency: 'USD', buy: 158.25, sell: 158.75, timestampUtc: now() }) }, 'sp-today': { body: page } };
  let r = await call();
  eq('الحالة', r.status, 200);
  eq('سعر الشارع = مبيع السوق 158.75', [r.body.ok, r.body.street, r.body.buy, r.body.source], [true, 158.75, 158.25, 'lirascope']);
  eq('ما في داعي للمصدر الثاني', calls.some(u => u.includes('sp-today')), false);
  eq('ينخزن على Netlify نص ساعة', /s-maxage=1800/.test(r.headers['Netlify-CDN-Cache-Control']), true);

  console.log('\n[2] LiraScope واقف ← «الليرة اليوم»');
  for (const bad of [{ status: 500, body: 'err' }, { throw: true }, { hang: true }, { body: lira(null) }, { body: lira({ currency: 'USD', buy: 0, sell: 0 }) }, { body: '<html>' }]) {
    reset(); routes = { lirascope: bad, 'sp-today': { body: page } };
    r = await call();
    eq('  ' + JSON.stringify(bad).slice(0, 45) + ' ← 158.75 من sp-today', [r.status, r.body.street, r.body.buy, r.body.source], [200, 158.75, 158.25, 'sp-today']);
  }

  console.log('\n[3] قراءة صفحة «الليرة اليوم»');
  eq('شراء/بيع بالليرة الجديدة', parseSpToday(page), { rate: 158.75, buy: 158.25 });
  eq('أرقام قديمة بالفواصل ما بتلخبط', parseSpToday('<h1>دولار أمريكي (USD)</h1><p>شراء</p><p><span>1,234.5</span><span>ل.س جديدة</span></p><p>123,450 قديمة</p><p>بيع</p><p><span>1,240</span><span>ل.س جديدة</span></p>'), { rate: 1240, buy: 1234.5 });
  eq('صفحة تانية / متغيرة ← null', [parseSpToday('<p>شراء 15900 بيع 16000</p>'), parseSpToday(''), parseSpToday(null)], [null, null, null]);
  eq('بيع أقل من شراء ← null', parseSpToday('دولار <p>شراء</p> 160 ل.س جديدة <p>بيع</p> 150 ل.س جديدة'), null);

  console.log('\n[4] أرقام غلط ← مرفوضة');
  reset(); routes = { lirascope: { body: lira({ currency: 'USD', buy: 15825, sell: 15875, timestampUtc: now() }) }, 'sp-today': { body: page } };
  r = await call();
  eq('بالليرة القديمة (15875) ← نتجاهل ونروح للمصدر الثاني', [r.body.street, r.body.source], [158.75, 'sp-today']);
  reset(); routes = { lirascope: { body: lira({ currency: 'EUR', buy: 173, sell: 175, timestampUtc: now() }) }, 'sp-today': { body: page } };
  r = await call();
  eq('يورو بدل دولار ← ما بنقبله', [r.body.street, r.body.source], [158.75, 'sp-today']);

  console.log('\n[5] سعر شارع قديم');
  const old = new Date(Date.now() - 5 * 86400e3).toISOString();
  reset(); routes = { lirascope: usd(151, old), 'sp-today': { body: page } };
  r = await call();
  eq('LiraScope عمره 5 أيام ← الأحدث من sp-today', [r.body.street, r.body.source], [158.75, 'sp-today']);
  reset(); routes = { lirascope: usd(151, old), 'sp-today': { status: 503, body: '' } };
  r = await call();
  eq('والتاني واقف ← القديم أحسن من ولا شي', [r.status, r.body.ok, r.body.street, r.body.stale], [200, true, 151, true]);

  console.log('\n[6] قرار الهامش 2.5% (decide)');
  const t0 = new Date('2026-12-16T15:00:00Z'), t1 = new Date('2026-12-20T09:00:00Z');
  let d = decide(null, 158.75, 0.025, t0);
  eq('أول مرة: 158.75 × 1.025 = 162.72 ← سعر المتجر 163 (بدون كسور، لفوق)', [d.changed, d.state.anchor, d.state.rate, d.state.since], [true, 158.75, 163, t0.toISOString()]);
  const st = d.state;
  eq('الشارع 160 / 162.75 / 163 / 154.25 / 154 ← ثابت على 163', [160, 162.75, 163, 154.25, 154].map(s => [decide(st, s, 0.025, t1).changed, decide(st, s, 0.025, t1).state.rate]), [[false, 163], [false, 163], [false, 163], [false, 163], [false, 163]]);
  d = decide(st, 163.25, 0.025, t1);
  eq('الشارع 163.25 (فوق سعر المتجر) ← تثبيت جديد: 167.33 ← 168', [d.changed, d.state.anchor, d.state.rate, d.state.since], [true, 163.25, 168, t1.toISOString()]);
  d = decide(st, 153.75, 0.025, t1);
  eq('الشارع 153.75 (تحت 154) ← تثبيت جديد: 157.59 ← 158', [d.changed, d.state.anchor, d.state.rate], [true, 153.75, 158]);
  d = decide({ ...st, margin: 0.02 }, 160, 0.025, t1);
  eq('الهامش تغيّر ← نفس التثبيت بالهامش الجديد (وينحفظ)', [d.changed, d.state.anchor, d.state.rate, d.state.since], [true, 158.75, 163, t0.toISOString()]);
  d = decide({ anchor: 158.75, rate: 162.72, margin: 0.025, since: t0.toISOString() }, 159, 0.025, t1);
  eq('سعر محفوظ قديم بكسور (162.72) ← 163 بنفس التثبيت ووقته (وينحفظ)', [d.changed, d.state.anchor, d.state.rate, d.state.since], [true, 158.75, 163, t0.toISOString()]);
  eq('كل الأسعار أعداد صحيحة', [150, 151.3, 158.75, 160, 163.25, 200.01].every(s => Number.isInteger(decide(null, s).state.rate)), true);
  eq('ذاكرة خربانة ← تثبيت جديد', [decide({ anchor: 'x' }, 158.75, 0.025, t0).changed, decide({}, 158.75, 0.025, t0).state.rate], [true, 163]);

  console.log('\n[7] الهامش مع الدالة كاملة (الأسعار ما بتتغير كل نص ساعة)');
  reset(); routes = { lirascope: usd(158.75), 'sp-today': { body: page } };
  r = await call();
  const since0 = r.body.since;
  eq('أول طلب: سعر المتجر 163، حدود 163 / 154 + انحفظ', [r.body.rate, r.body.street, r.body.anchor, r.body.up, r.body.down, writes], [163, 158.75, 158.75, 163, 154, 1]);
  for (const s of [159.5, 161, 157, 162.75, 155, 154]) {
    routes.lirascope = usd(s); r = await call();
    eq(`  الشارع ${s} ← سعر المتجر ثابت 163 وما في كتابة`, [r.body.rate, r.body.street, r.body.since === since0, writes], [163, s, true, 1]);
  }
  routes.lirascope = usd(163.25); r = await call();
  eq('الشارع 163.25 ← تثبيت جديد 168', [r.body.rate, r.body.anchor, r.body.since !== since0, r.body.up, r.body.down, writes], [168, 163.25, true, 168, 159, 2]);
  routes.lirascope = usd(164); r = await call();
  eq('الشارع 164 ← ثابت على 168', [r.body.rate, writes], [168, 2]);
  routes.lirascope = usd(158.75); r = await call();
  eq('الشارع نزل لـ 158.75 (تحت 159) ← 163', [r.body.rate, r.body.anchor, writes], [163, 158.75, 3]);

  console.log('\n[8] المصادر واقفة');
  routes = { lirascope: { throw: true }, 'sp-today': { status: 403, body: 'blocked' } };
  r = await call();
  eq('في سعر مثبّت ← نفس السعر (163) والزبون ما بيحس', [r.status, r.body.ok, r.body.rate, r.body.street, writes], [200, true, 163, null, 3]);
  mem = { anchor: 158.75, rate: 162.72, margin: 0.025, since: '2026-12-16T17:33:45.421Z' };
  r = await call();
  eq('…ولو المحفوظ قديم بكسور (162.72) ← 163', [r.status, r.body.rate, r.body.up, r.body.down], [200, 163, 163, 154]);
  reset();
  r = await call();
  eq('ولا سعر مثبّت ← 502 بدون تخزين (المتجر يكمل بآخر سعر عنده)', [r.status, r.body.ok, r.headers['Cache-Control']], [502, false, 'no-store']);
  eq('سبب واضح', /fromLiraScope: network down \| fromSpToday: HTTP 403/.test(r.body.error), true);

  console.log('\n[9] سعر شارع قديم ما بيغيّر التثبيت');
  reset(); routes = { lirascope: usd(158.75), 'sp-today': { body: page } };
  await call();
  routes = { lirascope: usd(151, old), 'sp-today': { status: 503, body: '' } };
  r = await call();
  eq('LiraScope عمره 5 أيام (151) والتاني واقف ← يضل 163 بدون كتابة', [r.status, r.body.rate, r.body.anchor, r.body.street, writes], [200, 163, 158.75, 151, 1]);
  reset(); routes = { lirascope: usd(151, old), 'sp-today': { status: 503, body: '' } };
  r = await call();
  eq('أول مرة وما في غير القديم ← نثبّت عليه (أحسن من ولا شي): 154.78 ← 155', [r.body.rate, r.body.stale, writes], [155, true, 1]);

  console.log('\n[10] ذاكرة Netlify Blobs مش شغالة');
  reset(); storeBroken = true; routes = { lirascope: usd(158.75), 'sp-today': { body: page } };
  r = await call();
  eq('الشارع + الهامش (163) بدون ثبات، مع تنبيه', [r.status, r.body.rate, r.body.stateless, /blobs:/.test(r.body.warn)], [200, 163, true, true]);

  console.log('\n' + (fail ? '❌ فشل ' + fail + ' / نجح ' + pass : '✅ كل الاختبارات ناجحة (' + pass + ')'));
  process.exit(fail ? 1 : 0);
})();
