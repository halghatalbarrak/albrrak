/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // إصدار كاش Service Worker (PWA): يتغيّر مع كلّ نشر (SHA الدفعة على Vercel) فيُمسح الكاش
  // القديم في activate. محليّاً «dev». يُقرأ في العميل عبر NEXT_PUBLIC_SW_VERSION.
  env: {
    NEXT_PUBLIC_SW_VERSION: process.env.VERCEL_GIT_COMMIT_SHA || "dev",
  },
  // حزم Chromium/puppeteer تبقى خارجية (لا تُحزَم) — يستخدمها مولّد الشهادات (src/server/certificate.ts).
  serverExternalPackages: ["@sparticuz/chromium", "puppeteer-core"],
  // م٥: مسار توليد صورة الشهادة يقرأ ملفّات من public/ (خطوط + شعار) ويحتاج ثنائيّة
  // Chromium — و«public/» لا تُحزَم في دالّة Vercel تلقائياً. نُجبر تتبّع الملفّات
  // لتُضمَّن في حزمة الدالّة، وإلا فشل التوليد على Vercel (ENOENT للخطوط / "chromium/bin
  // does not exist"). يشمل مسار الصورة فقط — لا نُثقِل بقيّة الدوالّ. (تفصيله في README.)
  // §١٣ — مُعين التسميع: Cross-Origin Isolation مقيَّدة بمسار الأداة فقط.
  // إن أمكن تشغيل onnxruntime-web بـnumThreads=1 بلا worker فهذه الترويسات لا لزوم لها؛
  // تُضاف هنا احتياطاً لدعم WebGPU/multi-thread لاحقاً بلا تغيير على بقيّة الموقع.
  // تحويلات §١٣: /admin/applications → /admin/students, /me → /me/journey, /admin/stage-exam → /admin/hasad
  async redirects() {
    return [
      { source: "/admin/applications", destination: "/admin/students", permanent: true },
      { source: "/admin/applications/:path*", destination: "/admin/students", permanent: true },
      { source: "/me", destination: "/me/journey", permanent: false },
      { source: "/admin/stage-exam", destination: "/admin/hasad", permanent: true },
    ];
  },
  async headers() {
    return [
      {
        source: "/admin/muddakir/tilawa/:path*",
        headers: [
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
          { key: "Cross-Origin-Embedder-Policy", value: "require-corp" },
        ],
      },
    ];
  },
  outputFileTracingIncludes: {
    // نمطٌ عامّ (لا "[id]" حرفيّاً — إذ يُفسَّر صنفَ محارف في picomatch فلا يطابق).
    "/api/certificates/**": [
      "./public/fonts/IBMPlexSansArabic-*.ttf",
      "./public/png/logo.jpeg",
      "./node_modules/@sparticuz/chromium/bin/**",
    ],
  },
};

export default nextConfig;
