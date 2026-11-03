// Reads what is stored in this browser without going through the app's loader, so a recovery screen still works when
// the loader, a migration or a page is what broke. Read-only: it never creates, upgrades or writes a database.
import { DB_NAME } from "./idb";

export interface RawData { exportedAt: string; meta: unknown; snapshots: unknown[]; note: string }

export const RAW_DATA_NOTE = "Raw copy of the data stored in this browser. Uploaded files are not included; use a backup from the admin page for those.";

/** The stored document and its recovery snapshots, or null when there is nothing stored (or storage is unavailable). */
export function readRawData(name: string = DB_NAME): Promise<RawData | null> {
  return new Promise((resolve) => {
    if (typeof indexedDB === "undefined") return resolve(null);
    let req: IDBOpenDBRequest;
    try { req = indexedDB.open(name); } catch { return resolve(null); }
    req.onupgradeneeded = () => { try { req.transaction?.abort(); } catch { /* nothing exists yet: do not create it */ } };
    req.onerror = () => resolve(null);
    req.onsuccess = () => {
      const conn = req.result;
      try {
        if (!conn.objectStoreNames.contains("meta")) { conn.close(); return resolve(null); }
        const names = conn.objectStoreNames.contains("snapshots") ? ["meta", "snapshots"] : ["meta"];
        const tx = conn.transaction(names, "readonly");
        const meta = tx.objectStore("meta").get("db");
        const snaps = names.length > 1 ? tx.objectStore("snapshots").getAll() : null;
        tx.oncomplete = () => {
          conn.close();
          resolve({ exportedAt: new Date().toISOString(), meta: meta.result ?? null, snapshots: (snaps?.result as unknown[]) ?? [], note: RAW_DATA_NOTE });
        };
        tx.onerror = tx.onabort = () => { conn.close(); resolve(null); };
      } catch {
        try { conn.close(); } catch { /* already closed */ }
        resolve(null);
      }
    };
  });
}
