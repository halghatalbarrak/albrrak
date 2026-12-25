import type { Metadata, Viewport } from "next";
import { IBM_Plex_Sans_Arabic } from "next/font/google";
import localFont from "next/font/local";
import "./globals.css";
import "./legacy.css";
import "./intro.css";
import { BrandAssetsProvider } from "@/components/BrandAssets";
import { LatinDigits } from "@/components/LatinDigits";
import { ImpersonationBar } from "@/components/ImpersonationBar";
import { RegisterSW } from "@/components/pwa/RegisterSW";
import { SessionGuard } from "@/components/kid/SessionGuard";
import { InstallButton } from "@/components/pwa/InstallButton";
import { LocaleProvider } from "@/i18n/LocaleProvider";
import { INTRO_SCRIPT, startupImage } from "@/lib/app-open";
import { brandOverrides } from "@/server/brand-assets";
import { serverLocale, serverText } from "@/i18n/server";
import { dirFor } from "@/lib/locale";

const ibmPlexArabic = IBM_Plex_Sans_Arabic({
  subsets: ["arabic", "latin"],
  weight: ["300", "400", "500", "600", "700"],
  display: "swap",
  variable: "--font-arabic",
});
// الخطّ العربيّ بلا حروفٍ روسيّة: شقيقه IBM Plex Sans (رخصة OFL) يكمّلها، ولا يُنزَّل إلا حين تظهر.
const ibmPlexCyrillic = localFont({
  src: "./ibm-plex-sans-cyrillic.woff2",
  weight: "400 700",
  display: "swap",
  preload: false,
  adjustFontFallback: false,
  variable: "--font-cyrillic",
  declarations: [{ prop: "unicode-range", value: "U+0301, U+0400-045F, U+0490-0491, U+04B0-04B1, U+2116" }],
});

export async function generateMetadata(): Promise<Metadata> {
  const locale = await serverLocale();
  const t = await serverText("pwa");
  return {
    title: t("siteTitle"),
    description: t("siteDescription"),
    manifest: locale === "ar" ? "/app.webmanifest" : `/app.${locale}.webmanifest`,
    appleWebApp: { capable: true, title: t("siteShort"), statusBarStyle: "default", startupImage },
    icons: { icon: "/icons/icon-192.png", apple: "/icons/apple-180.png" },
  };
}

export const viewport: Viewport = {
  themeColor: "#756A5D",
};

export default async function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  // يضبط الوضع قبل الرسم (بلا وميض): تفضيلٌ محفوظ، وإلا تلقائيّاً بحسب الوقت
  // (المغرب/العشاء ⟵ داكن). الفكرة ٦.
  const themeInit = `(function(){try{var p=localStorage.getItem('albrrak.theme')||'auto';var dark=p==='dark'||(p==='auto'&&new Date().getHours()>=17);document.documentElement.dataset.theme=dark?'dark':'light';}catch(e){}})();`;
  // التوطين (PR-1): اللغة والاتّجاه من cookie اللغة (العربية افتراضيّاً RTL) — خادميّاً بلا وميض.
  const [locale, overrides] = await Promise.all([serverLocale(), brandOverrides()]);
  return (
    <html lang={locale} dir={dirFor(locale)} className={`${ibmPlexArabic.variable} ${ibmPlexCyrillic.variable}`}>
      <body>
        <script dangerouslySetInnerHTML={{ __html: themeInit }} />
        <script dangerouslySetInnerHTML={{ __html: INTRO_SCRIPT }} />
        <RegisterSW />
        <SessionGuard />
        <LatinDigits />
        <LocaleProvider locale={locale}>
          <ImpersonationBar />
          <BrandAssetsProvider overrides={overrides}>{children}</BrandAssetsProvider>
          <InstallButton />
        </LocaleProvider>
      </body>
    </html>
  );
}
