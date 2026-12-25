import type { Metadata, Viewport } from "next";

import { startupImage } from "@/lib/app-open";
import { serverLocale, serverText } from "@/i18n/server";

// شاشة الحافظ قابلةٌ للتثبيت وتعمل بلا إنترنت (§٨): manifest + لون السمة + نمط تطبيق iOS.
export async function generateMetadata(): Promise<Metadata> {
  const locale = await serverLocale();
  const title = (await serverText("muddakir"))("programName");
  return {
    title,
    manifest: locale === "ar" ? "/manifest.webmanifest" : `/manifest.${locale}.webmanifest`,
    appleWebApp: { capable: true, title, statusBarStyle: "default", startupImage },
  };
}

export const viewport: Viewport = {
  themeColor: "#8a6d3b",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
};

export default function MuddakirLayout({ children }: { children: React.ReactNode }) {
  return children;
}
