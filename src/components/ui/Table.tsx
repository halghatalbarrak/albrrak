import { useT } from "@/i18n/useT";
import type { ReactNode } from "react";

import { ui, sp } from "./tokens";

function NoData() {
  return useT("pages")("noData");
}

export interface Column<T> {
  key: string;
  header: string;
  cell: (row: T) => ReactNode;
  /** nowrap + ellipsis + title على عمود النص */
  textCol?: boolean;
  /** عمود الإجراء — ثابتٌ على الطرف */
  sticky?: boolean;
}

/**
 * جدولٌ متجاوبٌ بهوية المنصّة: أعمدةٌ على الكمبيوتر، وبطاقاتٌ على الجوّال
 * (كل صفٍّ بطاقة، وكل خليّةٍ مسبوقةٌ بعنوان عمودها). عرضٌ فقط.
 */
export function Table<T>({
  columns, rows, empty,
}: {
  columns: Column<T>[];
  rows: T[];
  empty?: string;
}) {
  return (
    <div className="dtable-wrap" style={{ border: `1px solid ${ui.color.border}`, borderRadius: ui.radius.lg, background: ui.color.surface, overflow: "hidden" }}>
      <table className="dtable" style={{ width: "100%", borderCollapse: "collapse", fontFamily: ui.font, fontSize: ui.text.base, color: ui.color.text }}>
        <thead>
          <tr>
            {columns.map((c) => (
              <th
                key={c.key}
                className={c.sticky ? "dtable-sticky" : undefined}
                style={{ textAlign: "start", fontWeight: 700, color: ui.color.text, background: ui.color.soft, padding: `${sp(2.5)} ${sp(3)}`, whiteSpace: "nowrap" }}
              >
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr><td colSpan={columns.length} style={{ padding: sp(4), color: ui.color.muted, textAlign: "center" }}>{empty ?? <NoData />}</td></tr>
          ) : rows.map((row, i) => (
            <tr key={i} style={{ borderTop: `1px solid ${ui.color.border}` }}>
              {columns.map((c) => {
                const content = c.cell(row);
                const textContent = c.textCol && typeof content === "string" ? content : undefined;
                return (
                  <td
                    key={c.key}
                    data-label={c.header}
                    className={c.sticky ? "dtable-sticky" : c.textCol ? "dtable-text" : undefined}
                    title={textContent}
                    style={{ padding: `${sp(2.5)} ${sp(3)}`, textAlign: "start", background: ui.color.surface }}
                  >
                    {content}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
