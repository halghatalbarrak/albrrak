// بطاقة الباب (§١٦): صورة القسم بتلاشٍ نحو النص + عنوان وشرح.
// الصورة تُستبدل من الإدارة بلا تعديل كود (alt="" زخرفيّة).

import Image from "next/image";
import { ui } from "./tokens";

/** مؤشّرات الأبواب — تُربط بمسار الصورة (§١٦ جدول) */
const SECTION_IMAGES: Record<string, string> = {
  unified:    "/brand/sections/s3d-0.webp",
  circles:    "/brand/sections/s3d-1.webp",
  students:   "/brand/sections/s3d-2.webp",
  reports:    "/brand/sections/s3d-3.webp",
  hasad:      "/brand/sections/s3d-4.webp",
  curricula:  "/brand/sections/s3d-5.webp",
  badges:     "/brand/sections/s3d-6.webp",
  market:     "/brand/sections/s3d-7.webp",
  events:     "/brand/sections/s3d-8.webp",
  muddakir:   "/brand/sections/s3d-9.webp",
  family:     "/brand/sections/s3d-10.webp",
  settings:   "/brand/sections/s3d-11.webp",
};

interface SectionBannerProps {
  section: keyof typeof SECTION_IMAGES;
  title: string;
  description?: string;
  customImage?: string;
}

export function SectionBanner({ section, title, description, customImage }: SectionBannerProps) {
  const src = customImage ?? SECTION_IMAGES[section] ?? SECTION_IMAGES.settings;
  return (
    <div style={{
      position: "relative", height: 90, borderRadius: ui.radius.lg,
      background: ui.color.surface, border: `1px solid ${ui.color.border}`,
      overflow: "hidden", display: "flex", alignItems: "center",
      marginBottom: 16,
    }}>
      {/* النص */}
      <div style={{ flex: 1, padding: "0 20px", zIndex: 1, position: "relative" }}>
        <div style={{ fontWeight: 700, fontSize: "17px", color: ui.color.text }}>{title}</div>
        {description && (
          <div style={{ fontSize: "13px", color: ui.color.muted, marginTop: 4 }}>{description}</div>
        )}
      </div>
      {/* الصورة بتلاشٍ نحو النص */}
      <div style={{ position: "absolute", insetInlineEnd: 0, top: 0, bottom: 0, width: 180, zIndex: 0 }}>
        <Image
          src={src}
          alt=""
          fill
          sizes="180px"
          style={{ objectFit: "cover", objectPosition: "center" }}
          onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; }}
        />
        {/* تلاشٍ باتجاه النص (RTL: من اليسار) */}
        <div style={{
          position: "absolute", inset: 0,
          background: `linear-gradient(to left, transparent 20%, ${ui.color.surface} 85%)`,
        }} />
      </div>
    </div>
  );
}
