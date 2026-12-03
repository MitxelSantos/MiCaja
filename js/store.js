/* Almacenamiento local (IndexedDB): estado + comprobantes (imágenes).
   Toda operación tiene tiempo máximo: en iOS IndexedDB a veces se queda colgado sin dar error.
   El modo "memoria" es un respaldo que NUNCA escribe en el teléfono, para no pisar datos que no se pudieron leer. */
const Store = (() => {
  const TIMEOUT = 6000;
  let dbp = null, mem = null; // mem != null → modo sin guardar

  const withTimeout = p => new Promise((res, rej) => {
    const t = setTimeout(() => { const e = new Error('El almacenamiento del teléfono no respondió'); e.name = 'TimeoutError'; rej(e); }, TIMEOUT);
    p.then(v => { clearTimeout(t); res(v); }, e => { clearTimeout(t); rej(e || new Error('Error de almacenamiento')); });
  });
  function open() {
    return dbp || (dbp = new Promise((res, rej) => {
      if (!window.indexedDB) return rej(new Error('Este navegador no permite guardar datos'));
      const r = indexedDB.open('micaja', 1);
      r.onupgradeneeded = () => { const d = r.result; d.createObjectStore('kv'); d.createObjectStore('receipts', { keyPath: 'id' }); };
      r.onsuccess = () => {
        const d = r.result;
        d.onversionchange = () => { d.close(); dbp = null; };
        d.onclose = () => { dbp = null; }; // iOS cierra la conexión tras estar en segundo plano
        res(d);
      };
      r.onerror = () => rej(r.error);
      r.onblocked = () => rej(new Error('Almacenamiento bloqueado: cierra otras pestañas de Mi Caja'));
    }));
  }
  const attempt = (store, mode, fn) => open().then(d => new Promise((res, rej) => {
    const tx = d.transaction(store, mode); const out = fn(tx.objectStore(store));
    tx.oncomplete = () => res(out && 'result' in out ? out.result : undefined);
    tx.onerror = tx.onabort = () => rej(tx.error || new Error('Operación de almacenamiento cancelada'));
  }));
  const run = (store, mode, fn) => withTimeout(attempt(store, mode, fn)).catch(e => {
    dbp = null; // la próxima vez se abre una conexión nueva
    if (e.name === 'TimeoutError') throw e;
    return withTimeout(attempt(store, mode, fn)); // un reintento
  });

  return {
    load: () => mem ? Promise.resolve(mem.state) : run('kv', 'readonly', s => s.get('state')),
    save: state => { if (mem) { mem.state = state; return Promise.resolve(); } return run('kv', 'readwrite', s => s.put(state, 'state')); },
    putReceipt: (id, blob) => { if (mem) { mem.receipts.set(id, blob); return Promise.resolve(); } return run('receipts', 'readwrite', s => s.put({ id, blob, at: Date.now() })); },
    getReceipt: id => mem ? Promise.resolve(mem.receipts.get(id)) : run('receipts', 'readonly', s => s.get(id)).then(r => r && r.blob),
    listReceiptIds: () => mem ? Promise.resolve([...mem.receipts.keys()]) : run('receipts', 'readonly', s => s.getAllKeys()),
    useMemory: () => { mem = { state: undefined, receipts: new Map() }; },
    inMemory: () => !!mem,
    wipe: async () => {
      if (mem) return;
      try { if (dbp) (await withTimeout(dbp)).close(); } catch (e) { }
      dbp = null;
      await withTimeout(new Promise((res, rej) => { const r = indexedDB.deleteDatabase('micaja'); r.onsuccess = () => res(); r.onerror = () => rej(r.error); }));
    },
    persist: () => (navigator.storage && navigator.storage.persist ? navigator.storage.persist().catch(() => false) : Promise.resolve(false))
  };
})();
