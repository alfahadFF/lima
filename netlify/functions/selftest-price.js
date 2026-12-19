// فحص مؤقت (بينحذف): شو بيشوف سيرفر نتلايفي من أسعار شي إن هلق
const UAS = { tw: 'Twitterbot/1.0', slack: 'Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)', tg: 'TelegramBot (like TwitterBot)' };
const pick = (s, k) => (s.match(new RegExp('"' + k + '"\\s*:\\s*\\{[^{}]*?"amount"\\s*:\\s*"([\\d.]+)"')) || [])[1];
async function one(id, site, ua, cur) {
  const t0 = Date.now();
  try {
    const host = site === 'mjo' ? 'm.shein.com/jo' : site + '.shein.com';
    const r = await fetch('https://' + host + '/x-p-' + id + '.html', { headers: { 'User-Agent': UAS[ua], 'Accept-Language': 'ar', Cookie: 'currency=' + cur }, redirect: 'follow' });
    const s = await r.text();
    return { id, site, ua, cur, st: r.status, risk: /risk\/challenge/.test(r.url), size: s.length, retail: pick(s, 'retailPrice'), sale: pick(s, 'salePrice'), ms: Date.now() - t0 };
  } catch (e) { return { id, site, ua, cur, err: String(e).slice(0, 80) }; }
}
async function skus(id) {
  try {
    const r = await fetch('https://jo.shein.com/x-p-' + id + '.html', { headers: { 'User-Agent': UAS.tw, 'Accept-Language': 'ar', Cookie: 'currency=JOD' }, redirect: 'follow' });
    const s = await r.text();
    const all = k => [...new Set([...s.matchAll(new RegExp('"' + k + '"\\s*:\\s*\\{[^{}]*?"amount"\\s*:\\s*"([\\d.]+)"', 'g'))].map(m => m[1]))].slice(0, 40);
    return { id, st: r.status, retail: all('retailPrice'), sale: all('salePrice') };
  } catch (e) { return { id, err: String(e).slice(0, 80) }; }
}
exports.handler = async (event) => {
  const q = event.queryStringParameters || {};
  if (q.mode === 'skus') {
    const ids = (q.ids || '').split(',').filter(Boolean).slice(0, 16);
    const out = await Promise.all(ids.map(skus));
    return { statusCode: 200, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' }, body: JSON.stringify({ at: new Date().toISOString(), out }) };
  }
  const ids = (q.ids || '488916555,20832643').split(',').slice(0, 4);
  const jobs = [];
  for (const id of ids) {
    jobs.push(one(id, 'jo', 'tw', 'JOD'), one(id, 'jo', 'tw', 'USD'), one(id, 'ar', 'tw', 'USD'));
    if (q.more) jobs.push(one(id, 'jo', 'slack', 'JOD'), one(id, 'jo', 'tg', 'JOD'), one(id, 'mjo', 'tw', 'JOD'));
  }
  const [out, ip] = await Promise.all([Promise.all(jobs), fetch('https://www.cloudflare.com/cdn-cgi/trace').then(r => r.text()).catch(() => '')]);
  return { statusCode: 200, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
    body: JSON.stringify({ ip: (ip.match(/ip=([^\n]+)/) || [])[1], at: new Date().toISOString(), region: process.env.AWS_REGION, out }) };
};
