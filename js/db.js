/* MyStudy - IndexedDB 数据层(PRD 12.3 数据实体) */
window.DB = (function (global) {
  "use strict";

  const DB_NAME = "mystudy";
  const DB_VERSION = 1;
  const STORES = [
    "paths",        // LearningPath 学习路线
    "stages",       // SkillStage 技能阶段
    "tasks",        // Task 学习任务(keyPath: task_id)
    "sessions",     // StudySession 学习计时记录
    "segments",     // StudyDailySegment 每日时长分段(跨午夜)
    "packages",     // TaskPackage 任务包记录
    "history",      // TaskHistory 任务历史记录
    "checks",       // DailyCheck 每日顺延检查
  ];

  let _db = null;

  function open() {
    return new Promise((resolve, reject) => {
      if (_db) return resolve(_db);
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        for (const name of STORES) {
          if (!db.objectStoreNames.contains(name)) {
            db.createObjectStore(name, { keyPath: name === "tasks" ? "task_id" : "id" });
          }
        }
        // 索引
        const taskStore = req.transaction.objectStore("tasks");
        if (!taskStore.indexNames.contains("stage_id")) {
          taskStore.createIndex("stage_id", "stage_id");
        }
        if (!taskStore.indexNames.contains("planned_date")) {
          taskStore.createIndex("planned_date", "planned_date");
        }
        if (!taskStore.indexNames.contains("status")) {
          taskStore.createIndex("status", "status");
        }
      };
      req.onsuccess = () => { _db = req.result; resolve(_db); };
      req.onerror = () => reject(req.error);
    });
  }

  async function tx(storeName, mode, fn) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const t = db.transaction(storeName, mode);
      const store = t.objectStore(storeName);
      const result = fn(store);
      t.oncomplete = () => resolve(result && result.result !== undefined ? result.result : undefined);
      t.onerror = () => reject(t.error);
    });
  }

  return {
    async put(storeName, value) {
      return tx(storeName, "readwrite", (s) => { s.put(value); });
    },
    async get(storeName, key) {
      return tx(storeName, "readonly", (s) => s.get(key)).then((r) => r || null);
    },
    async getAll(storeName) {
      return tx(storeName, "readonly", (s) => s.getAll()) || [];
    },
    async getAllByIndex(storeName, indexName, value) {
      return tx(storeName, "readonly", (s) => s.index(indexName).getAll(value)) || [];
    },
    async delete(storeName, key) {
      return tx(storeName, "readwrite", (s) => { s.delete(key); });
    },
    async bulkPut(storeName, values) {
      return tx(storeName, "readwrite", (s) => {
        for (const v of values) s.put(v);
      });
    },
    async clear(storeName) {
      return tx(storeName, "readwrite", (s) => { s.clear(); });
    },
    async exportAll() {
      const data = {};
      for (const name of STORES) {
        data[name] = (await this.getAll(name)) || [];
      }
      return {
        app: "MyStudy",
        version: 1,
        exported_at: new Date().toISOString(),
        stores: data,
      };
    },
    async importAll(data) {
      for (const name of STORES) {
        if (data.stores && Array.isArray(data.stores[name])) {
          await this.clear(name);
          await this.bulkPut(name, data.stores[name]);
        }
      }
    },
    STORES,
  };
})(window);
