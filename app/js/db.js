// Thin promise wrapper over IndexedDB. DB "expenses" v2: stores "expenses" (keyPath id),
// "settings" (keyPath key), "cash" (keyPath id; pocket add/correct events, added in v2).

let dbPromise;

function open() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open('expenses', 2);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('expenses')) db.createObjectStore('expenses', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('settings')) db.createObjectStore('settings', { keyPath: 'key' });
        if (!db.objectStoreNames.contains('cash')) db.createObjectStore('cash', { keyPath: 'id' });
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => { db.close(); dbPromise = undefined; };
        resolve(db);
      };
      req.onerror = () => { dbPromise = undefined; reject(req.error); };
      // An old copy of the app (another tab/window) is still open and blocks the upgrade.
      req.onblocked = () => self.dispatchEvent(new CustomEvent('db-blocked'));
    });
  }
  return dbPromise;
}

async function run(storeName, mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const store = tx.objectStore(storeName);
    let result;
    const req = fn(store);
    if (req) req.onsuccess = () => { result = req.result; };
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export const addExpense = (e) => run('expenses', 'readwrite', (s) => s.add(e));
export const updateExpense = (e) => run('expenses', 'readwrite', (s) => s.put(e));
export const deleteExpense = (id) => run('expenses', 'readwrite', (s) => s.delete(id));
export const listExpenses = () => run('expenses', 'readonly', (s) => s.getAll());

export const replaceAllExpenses = (list) =>
  run('expenses', 'readwrite', (s) => {
    s.clear();
    for (const e of list) s.put(e);
  });

export async function getSetting(key, fallback) {
  const row = await run('settings', 'readonly', (s) => s.get(key));
  return row && row.value !== undefined && row.value !== null ? row.value : fallback;
}

export const setSetting = (key, value) => run('settings', 'readwrite', (s) => s.put({ key, value }));

export const addCash = (c) => run('cash', 'readwrite', (s) => s.add(c));
export const updateCash = (c) => run('cash', 'readwrite', (s) => s.put(c));
export const deleteCash = (id) => run('cash', 'readwrite', (s) => s.delete(id));
export const listCash = () => run('cash', 'readonly', (s) => s.getAll());
export const replaceAllCash = (list) =>
  run('cash', 'readwrite', (s) => {
    s.clear();
    for (const c of list) s.put(c);
  });

// Restore writes expenses and pocket history in ONE transaction: all or nothing.
export async function replaceAllData(expenses, cash) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['expenses', 'cash'], 'readwrite');
    const es = tx.objectStore('expenses');
    const cs = tx.objectStore('cash');
    es.clear();
    cs.clear();
    for (const e of expenses) es.put(e);
    for (const c of cash) cs.put(c);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}
