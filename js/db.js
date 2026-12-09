// Armazenamento local no IndexedDB do navegador (itens, gastos, arquivos dos tickets e ajustes).

const NAME = 'alca';
let dbp = null;

function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      db.createObjectStore('items', { keyPath: 'id' });
      db.createObjectStore('expenses', { keyPath: 'id' });
      db.createObjectStore('files', { keyPath: 'id' });
      db.createObjectStore('meta', { keyPath: 'key' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}

async function run(store, mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const st = t.objectStore(store);
    let out;
    const rq = fn(st);
    if (rq) rq.onsuccess = () => (out = rq.result);
    t.oncomplete = () => resolve(out);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

export const getAll = (s) => run(s, 'readonly', (st) => st.getAll());
export const get = (s, id) => run(s, 'readonly', (st) => st.get(id));
export const put = (s, o) => run(s, 'readwrite', (st) => st.put(o));
export const del = (s, id) => run(s, 'readwrite', (st) => st.delete(id));
export const clear = (s) => run(s, 'readwrite', (st) => st.clear());

export async function putMany(store, arr) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, 'readwrite');
    const st = t.objectStore(store);
    arr.forEach((o) => st.put(o));
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}
