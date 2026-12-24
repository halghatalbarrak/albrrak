"use client";

import { EmptyState } from "@/components/ui";
import { useLocale, useT } from "@/i18n/useT";
import { bothCalendars, fill } from "@/lib/ui-format";
import type { NoClass } from "@/server/class-days";

/** يومٌ لا حلقة فيه: السبب (نهاية الأسبوع أو اسم الإجازة) وأوّل يوم حلقةٍ بعده. */
export function NoClassNotice({ noClass }: { noClass: NoClass }) {
  const t = useT("attendance");
  const locale = useLocale();
  return (
    <div data-testid="no-class">
      <EmptyState title={noClass.holiday ? fill(t("noClassHoliday"), { name: noClass.holiday }) : t("noClassWeekend")}
        description={fill(t("noClassNext"), { date: bothCalendars(noClass.next, locale) })} />
    </div>
  );
}
