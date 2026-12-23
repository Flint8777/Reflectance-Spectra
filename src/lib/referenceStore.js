// 参照スペクトルをアプリの中（IndexedDB。userData の下）に残す。
// 1 本で 10 万点あり、localStorage の上限（約 5 MB）には入らない。外へは送らない
const STORE = 'references';

function open() {
    return new Promise((resolve, reject) => {
        const req = indexedDB.open('reflectance-spectra-viewer', 1);
        req.onupgradeneeded = () =>
            req.result.createObjectStore(STORE, {
                keyPath: 'id',
                autoIncrement: true,
            });
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}

async function run(mode, action) {
    const db = await open();
    try {
        return await new Promise((resolve, reject) => {
            const tx = db.transaction(STORE, mode);
            const req = action(tx.objectStore(STORE));
            // 書き込みは、要求の成功ではなく取引の完了で確定する
            tx.oncomplete = () => resolve(req.result);
            tx.onabort = () => reject(tx.error);
            tx.onerror = () => reject(tx.error);
        });
    } finally {
        db.close();
    }
}

export async function listReferences(preset) {
    const all = await run('readonly', (s) => s.getAll());
    return all
        .filter((r) => r.preset === preset)
        .map(({ id, name }) => ({ id, name }));
}

export const loadReference = (id) => run('readonly', (s) => s.get(id));

// record は { preset, name, x, y, meta }
export const saveReference = (record) => run('readwrite', (s) => s.add(record));

export const deleteReference = (id) => run('readwrite', (s) => s.delete(id));
