// ============ IndexedDB 炉次数据库 ============
import type { HeatRecord } from './types.js';

const DB_NAME = 'ladle-sim';
const STORE = 'heats';

let dbPromise: Promise<IDBDatabase> | null = null;

function openDB(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE)) {
          const st = db.createObjectStore(STORE, { keyPath: 'id', autoIncrement: true });
          st.createIndex('heatNo', 'heatNo', { unique: true });
          st.createIndex('date', 'date');
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDB().then(db => new Promise<T>((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const req = fn(t.objectStore(STORE));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }));
}

export function addHeat(h: HeatRecord): Promise<number> {
  return tx('readwrite', s => s.add(h)) as Promise<number>;
}
export function putHeat(h: HeatRecord): Promise<number> {
  return tx('readwrite', s => s.put(h)) as Promise<number>;
}
export function deleteHeat(id: number): Promise<undefined> {
  return tx('readwrite', s => s.delete(id));
}
export function getAllHeats(): Promise<HeatRecord[]> {
  return tx('readonly', s => s.getAll() as IDBRequest<HeatRecord[]>);
}
export function countHeats(): Promise<number> {
  return tx('readonly', s => s.count());
}
export function clearHeats(): Promise<undefined> {
  return tx('readwrite', s => s.clear());
}
