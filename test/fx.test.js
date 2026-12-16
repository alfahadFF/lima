// test/fx.test.js — node test/fx.test.js
// دالة سعر الدولار (سعر الشارع بالليرة الجديدة) مع تعويض الشبكة (fetch) بدل الاتصال الحقيقي.
const fs = require('fs');
const path = require('path');
const { handler, parseSpToday } = require('../netlify/functions/fx-rate.js');

const page = fs.readFileSync(path.join(__dirname, 'fixtures', 'sptoday-usd.html'), 'utf8');
let pass = 0, fail = 0;
const eq = (n, g, w) => {
  if (JSON.stringify(g) === JSON.stringify(w)) { pass++; console.log('  ✓ ' + n); }
  else { fail++; console.log('  ✗ ' + n + '\n      got:  ' + JSON.stringify(g) + '\n      want: ' + JSON.stringify(w)); }
};

const now = () => new Date().toISOString();
const lira = (market, cbs = { currency: 'USD', buy: 134, sell: 135 }) => ({
  disclaimer: '…', timestampUtc: now(), cbsRates: [cbs], marketRates: market ? [market] : [], effectiveRates: []
});
let routes = {}, calls = [];
global.fetch = async (url) => {
  const u = String(url); calls.push(u);
  const key = Object.keys(routes).find(k => u.includes(k));
  const r = key ? routes[key] : { status: 404, body: 'not found' };
  if (r.hang) return new Promise((_, rej) => setTimeout(() => rej(Object.assign(new Error('aborted'), { name: 'AbortError' })), 10));
  if (r.throw) throw new Error('network down');
  return new Response(typeof r.body === 'string' ? r.body : JSON.stringify(r.body), { status: r.status || 200 });
};
const call = async () => { calls = []; const r = await handler({ httpMethod: 'GET' }); return { status: r.statusCode, headers: r.headers, body: JSON.parse(r.body) }; };

(async () => {
  console.log('\n[1] LiraScope: سعر السوق السوداء (مبيع) مش المركزي');
  routes = { lirascope: { body: lira({ currency: 'USD', buy: 158.25, sell: 158.75, timestampUtc: now() }) }, 'sp-today': { body: page } };
  let r = await call();
  eq('الحالة', r.status, 200);
  eq('السعر = مبيع السوق 158.75', [r.body.ok, r.body.rate, r.body.buy, r.body.source], [true, 158.75, 158.25, 'lirascope']);
  eq('ما في داعي للمصدر الثاني', calls.some(u => u.includes('sp-today')), false);
  eq('ينخزن على Netlify نص ساعة', /s-maxage=1800/.test(r.headers['Netlify-CDN-Cache-Control']), true);

  console.log('\n[2] LiraScope واقف ← «الليرة اليوم»');
  for (const bad of [{ status: 500, body: 'err' }, { throw: true }, { hang: true }, { body: lira(null) }, { body: lira({ currency: 'USD', buy: 0, sell: 0 }) }, { body: '<html>' }]) {
    routes = { lirascope: bad, 'sp-today': { body: page } };
    r = await call();
    eq('  ' + JSON.stringify(bad).slice(0, 45) + ' ← 158.75 من sp-today', [r.status, r.body.rate, r.body.buy, r.body.source], [200, 158.75, 158.25, 'sp-today']);
  }

  console.log('\n[3] قراءة صفحة «الليرة اليوم»');
  eq('شراء/بيع بالليرة الجديدة', parseSpToday(page), { rate: 158.75, buy: 158.25 });
  eq('أرقام قديمة بالفواصل ما بتلخبط', parseSpToday('<h1>دولار أمريكي (USD)</h1><p>شراء</p><p><span>1,234.5</span><span>ل.س جديدة</span></p><p>123,450 قديمة</p><p>بيع</p><p><span>1,240</span><span>ل.س جديدة</span></p>'), { rate: 1240, buy: 1234.5 });
  eq('صفحة تانية / متغيرة ← null', [parseSpToday('<p>شراء 15900 بيع 16000</p>'), parseSpToday(''), parseSpToday(null)], [null, null, null]);
  eq('بيع أقل من شراء ← null', parseSpToday('دولار <p>شراء</p> 160 ل.س جديدة <p>بيع</p> 150 ل.س جديدة'), null);

  console.log('\n[4] أرقام غلط ← مرفوضة');
  routes = { lirascope: { body: lira({ currency: 'USD', buy: 15825, sell: 15875, timestampUtc: now() }) }, 'sp-today': { body: page } };
  r = await call();
  eq('بالليرة القديمة (15875) ← نتجاهل ونروح للمصدر الثاني', [r.body.rate, r.body.source], [158.75, 'sp-today']);
  routes = { lirascope: { body: lira({ currency: 'EUR', buy: 173, sell: 175, timestampUtc: now() }) }, 'sp-today': { body: page } };
  r = await call();
  eq('يورو بدل دولار ← ما بنقبله', [r.body.rate, r.body.source], [158.75, 'sp-today']);

  console.log('\n[5] سعر قديم');
  const old = new Date(Date.now() - 5 * 86400e3).toISOString();
  routes = { lirascope: { body: lira({ currency: 'USD', buy: 150, sell: 151, timestampUtc: old }) }, 'sp-today': { body: page } };
  r = await call();
  eq('LiraScope عمره 5 أيام ← الأحدث من sp-today', [r.body.rate, r.body.source], [158.75, 'sp-today']);
  routes = { lirascope: { body: lira({ currency: 'USD', buy: 150, sell: 151, timestampUtc: old }) }, 'sp-today': { status: 503, body: '' } };
  r = await call();
  eq('والتاني واقف ← القديم أحسن من ولا شي', [r.status, r.body.ok, r.body.rate, r.body.stale], [200, true, 151, true]);

  console.log('\n[6] الكل واقف');
  routes = { lirascope: { throw: true }, 'sp-today': { status: 403, body: 'blocked' } };
  r = await call();
  eq('502 بدون تخزين (المتجر يكمل بآخر سعر عنده)', [r.status, r.body.ok, r.headers['Cache-Control']], [502, false, 'no-store']);
  eq('سبب واضح', /fromLiraScope: network down \| fromSpToday: HTTP 403/.test(r.body.error), true);

  console.log('\n' + (fail ? '❌ فشل ' + fail + ' / نجح ' + pass : '✅ كل الاختبارات ناجحة (' + pass + ')'));
  process.exit(fail ? 1 : 0);
})();
