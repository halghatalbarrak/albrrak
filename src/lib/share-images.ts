// حفظ الصور المصنوعة في الجهاز ومشاركتها، للتقارير وصفحة المانح.

export const isApplePhone = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

/** بمهلةٍ بين الصورتين: المتصفّح قد يُسقط الثانية إن تلاصقتا. */
export async function download(files: File[]): Promise<void> {
  for (const [i, f] of files.entries()) {
    if (i) await new Promise((r) => setTimeout(r, 600));
    const a = document.createElement("a");
    a.href = URL.createObjectURL(f); a.download = f.name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
  }
}

/** يفتح لائحة المشاركة. `false`: لا مشاركة في هذا المتصفّح فحُفظت الصور. */
export async function shareImages(files: File[]): Promise<boolean> {
  try { await navigator.share({ files }); return true; } catch (e) {
    if ((e as Error).name === "AbortError") return true; // أغلقها القارئ
    await download(files);
    return false;
  }
}
