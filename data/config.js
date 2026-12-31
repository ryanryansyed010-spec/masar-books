/* ============================================================
   إعدادات الموقع — كل حاجة بتتغير من هنا وبس
   ============================================================ */
window.SITE_CONFIG = {

  // ١) اسم البراند — غيّره هنا وهيتغير في كل الموقع
  brand: "Premium Bookstore",
  tagline: "كتب وروايات بأرخص سعر",

  // ٢) رقم واتساب صاحب المتجر (بصيغة دولية من غير + ومن غير مسافات)
  //    رقم ديمو — الصفحات دي عامة، فمفيش رقم شخصي عليها.
  //    وقت البيع: حط رقم المتجر الحقيقي هنا وخلّي demoWhatsapp: false
  whatsapp: "201000000000",
  demoWhatsapp: true,
  // رقم يظهر في زرار الاتصال (فاضي = بيعرض رقم الواتساب). في وضع الديمو مش بيتعرض رقم شخصي.
  phone: "",

  // ٣) بيانات المتجر
  area: "بني سويف، مصر",
  currency: "ج.م",

  // ٤) جوجل شيت (لوحة إدارة الكتب)
  //    حط هنا رابط الشيت بعد ما تنشره — شوف README خطوة بخطوة.
  //    الشيت لازم يكون للقراءة بس: شاركه "أي شخص عنده الرابط" بصلاحية "مشاهد"
  //    أو انشره على الويب كـ CSV. ما تدّيش حد صلاحية "محرر".
  //    الموقع بيقرأ بس ومش بيكتب في الشيت أبدًا.
  //    سيبها فاضية "" لو هتشتغل بالملف المحلي data/books.js
  //    يقبل أي رابط من الشيت، حتى لو رابط التعديل العادي (بيتحوّل لقراءة لوحده).
  sheetCsvUrl: "",

  // ٤ب) تبويبات جوجل شيت (كل تبويب رابط CSV لوحده — سيبها "" لو مش مستخدم)
  //     settings: مفتاح/قيمة | books: الكتب | offers: الباكدجات والفلاش سيل
  sheets: {
    settings: "https://docs.google.com/spreadsheets/d/1Y902tK8v8ZuNjWArGcqM0J0kRZjhaN7DHpguyDjkyZI/export?format=csv&gid=0",
    books: "https://docs.google.com/spreadsheets/d/1Y902tK8v8ZuNjWArGcqM0J0kRZjhaN7DHpguyDjkyZI/export?format=csv&gid=1762676460",
    offers: "https://docs.google.com/spreadsheets/d/1Y902tK8v8ZuNjWArGcqM0J0kRZjhaN7DHpguyDjkyZI/export?format=csv&gid=2080297455",
    // تبويب الطلبات مش بيتقرأ من الموقع خالص: بيانات العملاء مش بتتقري من أي رابط عام.
    // تتبع الأوردر وكل حاجة تخص الطلبات بتمشي على Apps Script (apiUrl) تحت.
    // تبويب أكواد الخصم (دفعة ٢)
    coupons: "https://docs.google.com/spreadsheets/d/1Y902tK8v8ZuNjWArGcqM0J0kRZjhaN7DHpguyDjkyZI/export?format=csv&gid=263683190",
    // تبويب اختيارات المكتبة (دفعة ٢)
    picks: "https://docs.google.com/spreadsheets/d/1Y902tK8v8ZuNjWArGcqM0J0kRZjhaN7DHpguyDjkyZI/export?format=csv&gid=1229317775",
    // تبويب أسعار الشحن حسب المحافظة (دفعة ٣)
    // الأعمدة: المحافظة | سعر الشحن | الشحن مجاني فوق | مفعل
    shipping: "https://docs.google.com/spreadsheets/d/1Y902tK8v8ZuNjWArGcqM0J0kRZjhaN7DHpguyDjkyZI/export?format=csv&gid=618992156"
  },
  // ٤ج) خدمة الطلبات (Apps Script) — رابط الـ /exec اللي بيطلع بعد النشر
  //     سيبها "" لحد ما النشر يخلص؛ قبل كده أقسام التتبع والتقييمات والتنبيهات بتختفي من الموقع.
  apiUrl: "https://script.google.com/macros/s/AKfycbz6pedrbl9rzQbzDz1WihAH9Fv3vs-ci1LrQwnMYLoL0iD3bfSEwZRgRg35iDBlyypI/exec",

  // الفلاش سيل شغال ولا لأ (بيتقرا كمان من تبويب settings: flash_sale_enabled)
  flashSaleEnabled: true,

  // ٥) البانر / العروض
  hero: {
    eyebrow: "مكتبة أونلاين",
    title: "كتب وروايات توصل لبابك",
    text: "روايات، رعب، تطوير ذات ودين. اختار كتبك وابعت الأوردر على واتساب، والدفع عند الاستلام.",
    cta: "اتفرج على الكتب",
    chip: "شحن لكل محافظات مصر"
  },

  // ٥ب) بطاقات العروض (تظهر تحت البانر). cat = القسم اللي يفتح عند الضغط
  // كروت العروض المختصرة: اتشالت لأن مفيش أقسام حقيقية في الشيت (كل الكتب قسم واحد)
  // وكارت مش بيفتح نافذة عرض = كارت ناقص. الباكدجات بتيجي من تبويب offers.
  offers: [],

  // ٥ج) باكدجات (عروض الكمية): عدد الكتب + سعر الباكدج
  //     السلة بتحسب أرخص مزيج للعميل تلقائيًا، ولو الباكدج مش أوفر مش بيتطبق.
  bundles: [
    { qty: 3, price: 120 },
    { qty: 5, price: 190 }
  ],

  // ٦) الشريط الصغير تحت البانر
  features: [
    { icon: "cash", title: "الدفع عند الاستلام", sub: "تدفع لما الكتاب يوصلك" },
    { icon: "truck", title: "شحن لكل المحافظات", sub: "الشحن بيتأكد على واتساب" },
    { icon: "chat", title: "اطلب في دقيقة", sub: "الأوردر بيوصلنا جاهز" }
  ],

  // ٧) سياسة التوصيل (السطر اللي تحت في الفوتر)
  deliveryNote: "التوصيل لكل محافظات مصر. مصاريف الشحن بتتحسب حسب المحافظة وبتتأكد معاك على واتساب قبل الشحن."
};
