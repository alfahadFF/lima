// config.js - مشترك بين كل الصفحات
window.CONFIG = {
  SUPABASE_URL: "https://gvbogfyfmkohepmukqmw.supabase.co",
  SUPABASE_ANON_KEY: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imd2Ym9nZnlmbWtvaGVwbXVrcW13Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTIxODU3NDksImV4cCI6MjEwNzc2MTc0OX0.A-84w91IS7XZbNlWRRBdXCpoMJFgcfGP8LKYdJqSNV0",
  WHATSAPP_NUMBER: "963998747936", // رقمك اللي بيستقبل الطلبات، بصيغة دولية بدون + أو 00
  CURRENCY: "$",
  // سعر الدولار بالليرة السورية الجديدة — احتياطي فقط إذا ما وصل سعر المتجر التلقائي (الشارع + هامش 2.5%)
  USD_SYP: 163,
  STORE_NAME: "شي ان ليمار ستور",
  DELIVERY_NOTE: "عروض رمضان والعيد", // مثال: مدة التوصيل المتوقعة. اتركه فارغاً لإخفائه
  CART_NOTE: "السعر النهائي وتكلفة الشحن نؤكدها معك على واتساب."
};

// بناء رابط واتساب للفاتورة: كود المنتج + لون/مقاس/نوع الموديلات + كمية + سعر (بالعملة اللي اختارها الزبون: ليرة أو دولار)
// بلا اسم ولا مدينة — الزبون بيتواصل عالواتساب
window.buildWhatsAppLink = function (items) {
  // قيمة بتبلش برمز (مثل «#5») ← علامة اتجاه مخفية حتى ما تنقلب «5#» جنب الكلام العربي
  const v = x => /^[^\p{L}\p{N}]/u.test(x) ? "\u200E" + x : x;
  const base = (typeof location !== 'undefined' && location.origin) ? location.origin : "https://lymar-store.netlify.app";
  const lines = ["طلب جديد:", ""];
  let total = 0;
  items.forEach((it, i) => {
    const sub = lineTotal(it.price, it.qty);
    total += sub;
    const url = `${base}/product.html?c=${encodeURIComponent(it.code)}`;
    lines.push(
      `${i + 1}) الرابط: ${url}` +
      (it.color ? ` | اللون: ${v(it.color)}` : "") +
      (it.size ? ` | المقاس: ${v(it.size)}` : "") +
      (it.model ? ` | ${it.modelName || "نوع الموديلات"}: ${v(it.model)}` : "") +
      ` | الكمية: ${it.qty} | ${showAmount(sub)}`
    );
  });
  lines.push("", `الإجمالي: ${showAmount(total)}`);
  return `https://wa.me/${CONFIG.WHATSAPP_NUMBER}?text=${encodeURIComponent(lines.join("\n"))}`;
};
