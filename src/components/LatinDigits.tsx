"use client";

import { useEffect } from "react";

import { hasForeignDigits, toLatinDigits } from "@/lib/digits";

// أرقام الموقع إنجليزيّة. نصوصه تُكتب بها أصلاً، وهذا يكمل ما لا نكتبه:
//   • ما حُفظ من قبل بالأرقام العربيّة (اسم حلقة، ملاحظة، رسالة): يُعرض بالإنجليزيّة، ولا يُمسّ المحفوظ.
//   • ما يُكتب بلوحة مفاتيح عربيّة: يُحوَّل وهو يُكتب.
// والمصحف صورٌ فلا يمسّه، و`data-keep-digits` يستثني ما سواه.

const KEEP = "script,style,textarea,[contenteditable=true],[data-keep-digits]";
const ATTRS = ["placeholder", "aria-label", "title", "alt"];

function fixText(node: Text): void {
  if (hasForeignDigits(node.data) && !node.parentElement?.closest(KEEP)) node.data = toLatinDigits(node.data);
}

function fixTree(root: Node): void {
  if (root.nodeType === Node.TEXT_NODE) return fixText(root as Text);
  if (root.nodeType !== Node.ELEMENT_NODE) return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) fixText(n as Text);
  const selector = ATTRS.map((a) => `[${a}]`).join(",");
  for (const el of [root as Element, ...(root as Element).querySelectorAll(selector)])
    for (const a of ATTRS) {
      const v = el.getAttribute(a);
      if (v && hasForeignDigits(v)) el.setAttribute(a, toLatinDigits(v));
    }
}

type TextField = HTMLInputElement | HTMLTextAreaElement;
/** كلمة السرّ لا تُمسّ: قد تكون أرقامها العربيّة جزءاً منها. */
function field(target: EventTarget | null): TextField | null {
  if (target instanceof HTMLTextAreaElement) return target;
  return target instanceof HTMLInputElement && !["password", "file", "checkbox", "radio", "hidden"].includes(target.type)
    && !target.autocomplete.includes("password") ? target : null;
}

/** قبل الكتابة: حقل الأرقام يرفض «٥» أصلاً، فيُكتب «5» مكانها. */
function onBeforeInput(e: InputEvent): void {
  if (e.isComposing || !e.data || !e.cancelable || !hasForeignDigits(e.data) || !field(e.target)) return;
  e.preventDefault();
  document.execCommand("insertText", false, toLatinDigits(e.data));
}

/** ما وصل بغير الكتابة (لصقٌ أو تعبئةٌ تلقائيّة أو إكمال). */
function onInput(e: Event): void {
  const el = field(e.target);
  if (!el || (e as InputEvent).isComposing || !hasForeignDigits(el.value)) return;
  const at = el.type === "number" ? null : el.selectionStart;
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  // بالضابط الأصليّ: ليرى React قيمةً جديدةً فيحفظها.
  Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, toLatinDigits(el.value));
  if (at !== null) el.setSelectionRange(at, at);
}

function onCompositionEnd(e: Event): void {
  const el = field(e.target);
  if (el && hasForeignDigits(el.value)) el.dispatchEvent(new Event("input", { bubbles: true }));
}

export function LatinDigits() {
  useEffect(() => {
    fixTree(document.body);
    const seen = new MutationObserver((changes) => {
      for (const c of changes) {
        if (c.type === "characterData") fixText(c.target as Text);
        else if (c.type === "attributes") {
          const el = c.target as Element, v = el.getAttribute(c.attributeName!);
          if (v && hasForeignDigits(v)) el.setAttribute(c.attributeName!, toLatinDigits(v));
        } else c.addedNodes.forEach(fixTree);
      }
    });
    seen.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
    // على النافذة وفي طور الالتقاط: قبل أن يقرأ React القيمة.
    window.addEventListener("beforeinput", onBeforeInput, true);
    window.addEventListener("input", onInput, true);
    window.addEventListener("compositionend", onCompositionEnd, true);
    return () => {
      seen.disconnect();
      window.removeEventListener("beforeinput", onBeforeInput, true);
      window.removeEventListener("input", onInput, true);
      window.removeEventListener("compositionend", onCompositionEnd, true);
    };
  }, []);
  return null;
}
