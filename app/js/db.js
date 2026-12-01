// Thin promise wrapper over IndexedDB. DB "expenses" v1: stores "expenses" (keyPath id), "settings" (keyPath key).

let dbPromise;

function open() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open('expenses', 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('expenses')) db.createObjectStore('expenses', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('settings')) db.createObjectStore('settings', { keyPath: 'key' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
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
