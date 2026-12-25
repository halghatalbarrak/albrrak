"use client";

import Image from "next/image";
import { usePathname } from "next/navigation";
import { useBrandAsset } from "@/components/BrandAssets";
import { useT } from "@/i18n/useT";
import { sectionDoor, type Door } from "./section-door";
import s from "./section-hero.module.css";

/** الصورة 16:9 تُقصّ مربّعة، فعرضها المطلوب 16/9 من عرض البطاقة، وإلّا بهتت. */
const SIZES = "(max-width:470px) 178vw, 782px";

/** بطاقة الباب أعلى القسم: صورةٌ مربّعة، وتحتها العنوان وسطر الشرح. يضعها AppShell وحده. */
export function SectionHero({ section }: { section?: string }) {
  const door = sectionDoor(usePathname() ?? "", section);
  return door && <Hero door={door} />;
}

function Hero({ door }: { door: Door }) {
  const t = useT("sectionHero");
  const { src, width, height } = useBrandAsset(door.asset);
  return (
    // العنوان ليس h2: عنوان الصفحة في الترويسة، وهذا تعريفٌ بالقسم.
    <section className={s.hero} data-testid="section-hero" data-door={door.text}>
      <Image className={s.art} src={src} width={width} height={height} sizes={SIZES} loading="lazy" alt="" aria-hidden />
      <div className={s.text}>
        <div className={s.title}>{t(`${door.text}_title`)}</div>
        <p className={s.desc}>{t(`${door.text}_desc`)}</p>
      </div>
    </section>
  );
}
