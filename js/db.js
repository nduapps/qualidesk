/* QualiDesk – tiny IndexedDB wrapper. All data stays on the device.
 *
 * Schema (database "acaddesk", version 1):
 *   settings  key: "id"   one record, id = "main"
 *   reps      key: "id"   class reps (archived reps kept for history)
 *   weeks     key: "id"   id = week start date (YYYY-MM-DD); statuses per rep
 *   lectures  key: "id"   confirmed missed lectures; index "weekStart"
 *   ncrs      key: "id"   non-conformance reports; index "status"
 *   schedule  key: "id"   imported lecture schedule rows (for matching); index "date"
 *   reports   key: "id"   archive of generated weekly reports (metadata only)
 *   log       key: "id"   activity log (auto-increment)
 *   postings  key: "id"   lecture schedules: faculty pattern, exceptions, departmental topics (added in version 2)
 *   exams     key: "id"   exam timetables: sessions, papers, day venues, versions (added in version 3)
 *   seating   key: "id"   seating arrangements: class lists, halls, allocation (added in version 3)
 *
 * Migration notes: bump DB_VERSION and add an `if (old < N)` block in upgrade().
 * Never delete a store in an upgrade without first copying its data.
 */
(function (root) {
  'use strict';
  // Each workspace (faculty) has its own database; the default one is "acaddesk".
  function currentWorkspace() { try { return localStorage.getItem('acaddesk.current') || 'default'; } catch (e) { return 'default'; } }
  const WS = currentWorkspace();
  const DB_NAME = WS === 'default' ? 'acaddesk' : 'acaddesk-' + WS;
  const DB_VERSION = 5;
  const STORES = ['settings', 'reps', 'weeks', 'lectures', 'ncrs', 'schedule', 'reports', 'log', 'postings', 'exams', 'seating', 'findings', 'inspections'];
  let dbp = null;

  function upgrade(db, old) {
    if (old < 1) {
      db.createObjectStore('settings', { keyPath: 'id' });
      db.createObjectStore('reps', { keyPath: 'id' });
      db.createObjectStore('weeks', { keyPath: 'id' });
      const lec = db.createObjectStore('lectures', { keyPath: 'id' });
      lec.createIndex('weekStart', 'weekStart');
      const ncr = db.createObjectStore('ncrs', { keyPath: 'id' });
      ncr.createIndex('status', 'status');
      const sch = db.createObjectStore('schedule', { keyPath: 'id' });
      sch.createIndex('date', 'date');
      db.createObjectStore('reports', { keyPath: 'id' });
      db.createObjectStore('log', { keyPath: 'id', autoIncrement: true });
    }
    if (old < 2) {
      // Phase 2: lecture schedules (one record per posting)
      db.createObjectStore('postings', { keyPath: 'id' });
    }
    if (old < 3) {
      // Phase 3: exam timetables and seating arrangements
      db.createObjectStore('exams', { keyPath: 'id' });
      db.createObjectStore('seating', { keyPath: 'id' });
    }
    if (old < 4) {
      // Version 5.2: reports in other formats (incidents, faults, inspections…), one record per finding
      const fd = db.createObjectStore('findings', { keyPath: 'id' });
      fd.createIndex('weekStart', 'weekStart');
      fd.createIndex('formatId', 'formatId');
    }
    if (old < 5) {
      // Version 5.5: inspections the officer does with a checklist
      db.createObjectStore('inspections', { keyPath: 'id' });
    }
  }

  function open() {
    if (dbp) return dbp;
    dbp = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (e) => upgrade(req.result, e.oldVersion);
      // a newer version opening in another tab must not be held up by this one
      req.onsuccess = () => { req.result.onversionchange = () => req.result.close(); resolve(req.result); };
      req.onerror = () => reject(req.error);
      // during an update other tabs reload by themselves, so give them a moment before giving up
      req.onblocked = () => setTimeout(() => reject(new Error('Please close other QualiDesk tabs and try again.')), 5000);
    });
    return dbp;
  }

  function wrap(req) {
    return new Promise((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });
  }

  async function tx(store, mode, fn) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const t = db.transaction(store, mode);
      let result;
      Promise.resolve(fn(t.objectStore(store), t)).then((r) => { result = r; }, reject);
      t.oncomplete = () => resolve(result);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error || new Error('Storage aborted (is the phone storage full?)'));
    });
  }

  const DB = {
    STORES, NAME: DB_NAME, WORKSPACE: WS,
    get: (store, id) => tx(store, 'readonly', (s) => wrap(s.get(id))),
    all: (store) => tx(store, 'readonly', (s) => wrap(s.getAll())),
    byIndex: (store, index, value) => tx(store, 'readonly', (s) => wrap(s.index(index).getAll(value))),
    put: (store, obj) => tx(store, 'readwrite', (s) => wrap(s.put(obj))),
    putMany: (store, list) => tx(store, 'readwrite', (s) => Promise.all(list.map((o) => wrap(s.put(o))))),
    del: (store, id) => tx(store, 'readwrite', (s) => wrap(s.delete(id))),
    clear: (store) => tx(store, 'readwrite', (s) => wrap(s.clear())),
    async log(action, detail) {
      try { await tx('log', 'readwrite', (s) => wrap(s.add({ ts: new Date().toISOString(), action, detail: detail || '' }))); } catch (e) { /* logging never blocks work */ }
    },
    async exportAll() {
      const out = {};
      for (const s of STORES) out[s] = await DB.all(s);
      return out;
    },
    async importAll(data) {
      if (!data || !Array.isArray(data.settings) || !data.settings.length) throw new Error('This backup file is not complete. Nothing was changed.');
      for (const s of STORES) {
        if (!Array.isArray(data[s])) data[s] = []; // backups made before a store existed hold nothing for it
        await DB.clear(s);
        if (data[s].length) await DB.putMany(s, data[s]);
      }
    },
    async wipe() { for (const s of STORES) await DB.clear(s); },
    // Remove every workspace and its names from this device (More > Privacy, data and about).
    async destroyAll() {
      const names = new Set(['acaddesk', DB_NAME]);
      try { JSON.parse(localStorage.getItem('acaddesk.workspaces') || '[]').forEach((w) => { if (w.id !== 'default') names.add('acaddesk-' + w.id); }); } catch (e) { /* no list */ }
      await DB.wipe();
      (await open()).close(); dbp = null;
      for (const n of names) {
        await new Promise((resolve, reject) => {
          const r = indexedDB.deleteDatabase(n);
          r.onsuccess = resolve; r.onerror = () => reject(r.error);
          r.onblocked = () => reject(new Error('Not everything could be deleted. Close other QualiDesk tabs and try again.'));
        });
      }
      Object.keys(localStorage).filter((k) => k.startsWith('acaddesk.')).forEach((k) => localStorage.removeItem(k));
    }
  };

  root.AcadDB = DB;
})(window);
