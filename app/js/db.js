// Thin promise wrapper over IndexedDB, database "expenses".
// Stores: "expenses" (keyPath id) and "settings" (keyPath key).
// Pocket history is kept in "settings" under the key "cashEvents" (an array), so adding the pocket
// feature needed NO schema upgrade: an old copy of the app left open can never block a new one.
// (A short-lived release used a separate "cash" store in schema v2; its data is migrated below.)

const REQUIRED = ['expenses', 'settings'];
const CASH_KEY = 'cashEvents';
let dbPromise;

function request(version) {
  return new Promise((resolve, reject) => {
    const req = version ? indexedDB.open('expenses', version) : indexedDB.open('expenses');
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('expenses')) db.createObjectStore('expenses', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('settings')) db.createObjectStore('settings', { keyPath: 'key' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    // Only possible if stores are missing AND an old copy is open (practically never).
    req.onblocked = () => self.dispatchEvent(new CustomEvent('db-blocked'));
  });
}

async function migrateCashStore(db) {
  if (!db.objectStoreNames.contains('cash')) return;
  await new Promise((resolve, reject) => {
    const tx = db.transaction(['cash', 'settings'], 'readwrite');
    const cash = tx.objectStore('cash');
    const settings = tx.objectStore('settings');
    const all = cash.getAll();
    const current = settings.get(CASH_KEY);
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
    all.onsuccess = () => {
      current.onsuccess = () => {
        const existing = current.result?.value ?? [];
        const ids = new Set(existing.map((c) => c.id));
        const moved = all.result.filter((c) => !ids.has(c.id));
        if (moved.length) settings.put({ key: CASH_KEY, value: [...existing, ...moved] });
        cash.clear();
      };
    };
  });
}

function open() {
  if (!dbPromise) {
    dbPromise = (async () => {
      // Open whatever version exists: never forces an upgrade on an existing database.
      let db = await request();
      if (!REQUIRED.every((s) => db.objectStoreNames.contains(s))) {
        const next = db.version + 1;
        db.close();
        db = await request(next);
      }
      db.onversionchange = () => { db.close(); dbPromise = undefined; };
      await migrateCashStore(db);
      return db;
    })().catch((err) => {
      dbPromise = undefined;
      throw err;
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

// ---- pocket history (array in settings; read-modify-write inside one transaction) ----
function editCash(change) {
  return run('settings', 'readwrite', (s) => {
    const req = s.get(CASH_KEY);
    req.onsuccess = () => {
      const list = req.result?.value ?? [];
      s.put({ key: CASH_KEY, value: change(list) });
    };
  });
}

export const listCash = () => getSetting(CASH_KEY, []);
export const addCash = (c) => editCash((list) => [...list, c]);
export const updateCash = (c) => editCash((list) => list.map((x) => (x.id === c.id ? c : x)));
export const deleteCash = (id) => editCash((list) => list.filter((x) => x.id !== id));
export const replaceAllCash = (list) => setSetting(CASH_KEY, list);

// Restore writes expenses and pocket history in ONE transaction: all or nothing.
export async function replaceAllData(expenses, cash) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['expenses', 'settings'], 'readwrite');
    const es = tx.objectStore('expenses');
    es.clear();
    for (const e of expenses) es.put(e);
    tx.objectStore('settings').put({ key: CASH_KEY, value: cash });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}
