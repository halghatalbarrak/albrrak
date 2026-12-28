import Link from "next/link";

import s from "./baydar-door.module.css";

/** زرّ «سوق البيدر» في الصفحة الرئيسيّة. ما يراه فيه كلّ دورٍ تحكمه صفحة البيدر والخادم. */
export function BaydarDoor({ label }: { label: string }) {
  return (
    <Link href="/bidder" prefetch={false} className={s.door} data-testid="baydar-door">
      <svg width={24} height={24} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <polyline points="20 12 20 22 4 22 4 12" /><rect x="2" y="7" width="20" height="5" /><line x1="12" y1="22" x2="12" y2="7" /><path d="M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7z" /><path d="M12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z" />
      </svg>
      {label}
    </Link>
  );
}
