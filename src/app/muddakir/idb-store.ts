"use client";

import type { QueueStore, QueuedEvent } from "@/lib/muddakir";

// مخزن طابور الأحداث في IndexedDB (§٨) — يحفظ كل ضغطةٍ محليًّا فتبقى بعد إعادة التحميل وبلا إنترنت.
const DB_NAME = "muddakir";
const STORE = "events";
const VERSION = 1;

function openDb(name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(name, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: "clientEventId" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function tx<T>(name: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDb(name).then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(STORE, mode);
        const r = fn(t.objectStore(STORE));
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      }),
  );
}

export class IdbQueueStore implements QueueStore {
  /** `keepSent = false` يحذف ما أُرسل بدل وسمه. */
  constructor(private name = DB_NAME, private keepSent = true) {}
  async add(e: QueuedEvent): Promise<void> {
    await tx(this.name, "readwrite", (s) => s.put(e));
  }
  async all(): Promise<QueuedEvent[]> {
    // المخزن يرتّب بالمعرّف العشوائيّ؛ والإرسال بترتيب الضغط.
    return ((await tx<QueuedEvent[]>(this.name, "readonly", (s) => s.getAll())) ?? []).sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));
  }
  async markSent(ids: string[]): Promise<void> {
    const db = await openDb(this.name);
    await new Promise<void>((resolve, reject) => {
      const t = db.transaction(STORE, "readwrite");
      const s = t.objectStore(STORE);
      for (const id of ids) {
        if (!this.keepSent) { s.delete(id); continue; }
        const g = s.get(id);
        g.onsuccess = () => { const v = g.result as QueuedEvent | undefined; if (v) s.put({ ...v, sent: true }); };
      }
      t.oncomplete = () => resolve();
      t.onerror = () => reject(t.error);
    });
  }
}
