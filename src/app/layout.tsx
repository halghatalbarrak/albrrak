import type { Metadata, Viewport } from "next";
import { IBM_Plex_Sans_Arabic } from "next/font/google";
import { cookies } from "next/headers";
import "./globals.css";
import "./legacy.css";
import { ImpersonationBar } from "@/components/ImpersonationBar";
import { RegisterSW } from "@/components/pwa/RegisterSW";
import { InstallButton } from "@/components/pwa/InstallButton";
import { LocaleProvider } from "@/i18n/LocaleProvider";
import { LOCALE_COOKIE, resolveLocale, dirFor } from "@/lib/locale";

const ibmPlexArabic = IBM_Plex_Sans_Arabic({
  subsets: ["arabic", "latin"],
  weight: ["300", "400", "500", "600", "700"],
  display: "swap",
  variable: "--font-sans",
});

export const metadata: Metadata = {
  title: "منصة حلقات البراك",
  description: "منصة إدارة حلقات التحفيظ",
  manifest: "/app.webmanifest",
  appleWebApp: { capable: true, title: "حلقات البراك", statusBarStyle: "default" },
  icons: { icon: "/icon.svg", apple: "/png/logo.png" },
};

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
  const locale = resolveLocale((await cookies()).get(LOCALE_COOKIE)?.value);
  return (
    <html lang={locale} dir={dirFor(locale)} className={ibmPlexArabic.variable}>
      <body>
        <script dangerouslySetInnerHTML={{ __html: themeInit }} />
        <RegisterSW />
        <LocaleProvider locale={locale}>
          <ImpersonationBar />
          {children}
          <InstallButton />
        </LocaleProvider>
      </body>
    </html>
  );
}
