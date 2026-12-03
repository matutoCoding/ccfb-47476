const DB_NAME = 'ladle-sim';
const STORE = 'heats';
let dbPromise = null;
function openDB() {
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
function tx(mode, fn) {
    return openDB().then(db => new Promise((resolve, reject) => {
        const t = db.transaction(STORE, mode);
        const req = fn(t.objectStore(STORE));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    }));
}
export function addHeat(h) {
    return tx('readwrite', s => s.add(h));
}
export function putHeat(h) {
    return tx('readwrite', s => s.put(h));
}
export function deleteHeat(id) {
    return tx('readwrite', s => s.delete(id));
}
export function getAllHeats() {
    return tx('readonly', s => s.getAll());
}
export function countHeats() {
    return tx('readonly', s => s.count());
}
export function clearHeats() {
    return tx('readwrite', s => s.clear());
}
//# sourceMappingURL=db.js.map