// netlify/functions/stats.js
// تسجيل وقراءة إحصائيات المتجر (الزيارات، الزوار الفريدين، التثبيتات)
// تخزين خفيف ودائم على Netlify Blobs

const SB_URL = process.env.SUPABASE_URL || 'https://gvbogfyfmkohepmukqmw.supabase.co';
const SB_KEY = process.env.SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imd2Ym9nZnlmbWtvaGVwbXVrcW13Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTIxODU3NDksImV4cCI6MjEwNzc2MTc0OX0.A-84w91IS7XZbNlWRRBdXCpoMJFgcfGP8LKYdJqSNV0';

const reply = (code, obj) => ({
  statusCode: code,
  headers: {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Cache-Control': 'no-store'
  },
  body: JSON.stringify(obj)
});

async function isSignedIn(authHeader) {
  if (!authHeader || !SB_KEY) return false;
  try {
    const r = await fetch(SB_URL + '/auth/v1/user', { headers: { apikey: SB_KEY, Authorization: authHeader } });
    return r.ok;
  } catch (e) { return false; }
}

function getStatsStore(event) {
  try {
    const { getStore, connectLambda } = require('@netlify/blobs');
    if (event && event.blobs) connectLambda(event);
    return getStore('site_stats');
  } catch (e) {
    return null;
  }
}

// ذاكرة احتياطية سريعة إذا كان Netlify Blobs غير متاح
let memStats = { total_views: 0, unique_visitors: 0, installs: 0, visitors: {} };

exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') return reply(200, { ok: true });

  const store = getStatsStore(event);

  // 1. قراءة الإحصائيات (خاص بالأدمن فقط مع توكن الدخول)
  if (event.httpMethod === 'GET') {
    const auth = event.headers.authorization || event.headers.Authorization;
    const ok = await isSignedIn(auth);
    if (!ok) return reply(401, { ok: false, error: 'سجّل الدخول كمدير أولاً' });

    let data = memStats;
    if (store) {
      try {
        const saved = await store.get('counters', { type: 'json' });
        if (saved) data = saved;
      } catch (e) {}
    }

    return reply(200, {
      ok: true,
      total_views: data.total_views || 0,
      unique_visitors: data.unique_visitors || (data.visitors ? Object.keys(data.visitors).length : 0),
      installs: data.installs || 0
    });
  }

  // 2. تسجيل حدث (زيارة أو تثبيت) من الزبائن
  if (event.httpMethod === 'POST') {
    let body = {};
    try { body = JSON.parse(event.body || '{}'); } catch (e) {}
    const { type, vid } = body; // type: 'view' | 'install', vid: معرف الزائر الفريد

    let data = memStats;
    if (store) {
      try {
        const saved = await store.get('counters', { type: 'json' });
        if (saved) data = saved;
      } catch (e) {}
    }

    if (!data.visitors) data.visitors = {};

    if (type === 'view') {
      data.total_views = (data.total_views || 0) + 1;
      if (vid && !data.visitors[vid]) {
        data.visitors[vid] = 1;
        data.unique_visitors = (data.unique_visitors || 0) + 1;
      }
    } else if (type === 'install') {
      data.installs = (data.installs || 0) + 1;
    }

    // تنظيف قائمة المعرفات إذا زادت عن 10 آلاف لمنع تضخم الحجم
    const vKeys = Object.keys(data.visitors);
    if (vKeys.length > 10000) {
      const trimmed = {};
      vKeys.slice(-5000).forEach(k => { trimmed[k] = 1; });
      data.visitors = trimmed;
    }

    memStats = data;

    if (store) {
      try {
        await store.setJSON('counters', data);
      } catch (e) {}
    }

    return reply(200, { ok: true });
  }

  return reply(405, { ok: false, error: 'طريقة غير مدعومة' });
};
