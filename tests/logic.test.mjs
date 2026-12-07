/* MyStudy 纯逻辑层单元测试(Node 内置 test runner, 无需依赖)
   对应 PRD 15: 自动顺延测试 / 计时测试 / 统计测试 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
globalThis.window = globalThis;
require("../js/logic.js");
const L = globalThis.Logic;

/* ---------- 自动顺延(PRD 7.2/7.3) ---------- */
test("未完成任务顺延到次日, 已完成/搁置/归档不顺延", () => {
  const tasks = [
    { task_id: "a", planned_date: "2026-12-05", status: "未开始" },
    { task_id: "b", planned_date: "2026-12-05", status: "已完成" },
    { task_id: "c", planned_date: "2026-12-05", status: "暂时搁置" },
    { task_id: "d", planned_date: "2026-12-05", status: "已归档" },
    { task_id: "e", planned_date: "2026-12-05", status: "学习中" },
  ];
  const { mutations } = L.computeRollover(tasks, "2026-12-05", "2026-12-06");
  const moved = new Set(mutations.map((m) => m.task_id));
  assert.deepEqual([...moved].sort(), ["a", "e"]);
  assert.ok(mutations.every((m) => m.from === "2026-12-05" && m.to === "2026-12-06"));
});

test("连续错过多天时逐日级联顺延, 任务最终落到今天", () => {
  const tasks = [{ task_id: "a", planned_date: "2026-12-03", status: "未开始" }];
  const { mutations } = L.computeRollover(tasks, "2026-12-01", "2026-12-06");
  // 逐日级联: 12-03 -> 12-04 -> 12-05 -> 12-06(今天)
  assert.equal(mutations.length, 3);
  assert.equal(mutations[mutations.length - 1].to, "2026-12-06");
  // 每次顺延都产生一条历史记录(PRD 7.3 保留任务历史日期)
  const { history } = L.computeRollover(tasks, "2026-12-01", "2026-12-06");
  assert.equal(history.length, 3);
});

test("跨月顺延正常(昨天是月末)", () => {
  const tasks = [{ task_id: "a", planned_date: "2026-12-31", status: "未开始" }];
  const { mutations } = L.computeRollover(tasks, "2026-12-31", "2027-01-01");
  assert.equal(mutations.length, 1);
  assert.equal(mutations[0].from, "2026-12-31");
  assert.equal(mutations[0].to, "2027-01-01");
});

test("同一天不重复执行顺延", () => {
  const tasks = [{ task_id: "a", planned_date: "2026-12-05", status: "未开始" }];
  const r1 = L.computeRollover(tasks, "2026-12-05", "2026-12-05");
  assert.equal(r1.mutations.length, 0);
  assert.equal(r1.checkDate, "2026-12-05");
});

test("顺延只改 planned_date, 不复制新任务", () => {
  const tasks = [{ task_id: "a", planned_date: "2026-12-05", status: "未开始" }];
  const { mutations } = L.computeRollover(tasks, "2026-12-05", "2026-12-06");
  assert.equal(mutations.length, 1);
  assert.equal(mutations[0].task_id, "a");
});

test("从未检查过时只建立检查点, 不追溯历史", () => {
  const tasks = [{ task_id: "a", planned_date: "2026-12-01", status: "未开始" }];
  const r = L.computeRollover(tasks, null, "2026-12-06");
  assert.equal(r.mutations.length, 0);
  assert.equal(r.checkDate, "2026-12-06");
});

/* ---------- 跨午夜计时拆分(PRD 8.3.8/8.4, 本地自然日) ---------- */
test("跨本地午夜的学习记录按自然日拆分", () => {
  const segs = L.splitSegments(
    new Date(2026, 11, 5, 23, 0, 0), new Date(2026, 11, 6, 1, 30, 0));
  assert.equal(segs.length, 2);
  assert.equal(segs[0].record_date, "2026-12-05");
  assert.equal(segs[0].duration_seconds, 3600);
  assert.equal(segs[1].record_date, "2026-12-06");
  assert.equal(segs[1].duration_seconds, 5400);
});

test("不跨午夜的记录只有一段", () => {
  const segs = L.splitSegments(
    new Date(2026, 11, 5, 10, 0, 0), new Date(2026, 11, 5, 10, 30, 0));
  assert.equal(segs.length, 1);
  assert.equal(segs[0].duration_seconds, 1800);
});

test("无效时间段返回空", () => {
  assert.equal(L.splitSegments(
    new Date(2026, 11, 5, 10, 0, 0), new Date(2026, 11, 5, 9, 0, 0)).length, 0);
  assert.equal(L.splitSegments(null, new Date()).length, 0);
});

test("连续跨多天拆分正确", () => {
  const segs = L.splitSegments(
    new Date(2026, 11, 5, 22, 0, 0), new Date(2026, 11, 7, 2, 0, 0));
  assert.equal(segs.length, 3);
  assert.deepEqual(segs.map((s) => s.record_date),
    ["2026-12-05", "2026-12-06", "2026-12-07"]);
  assert.deepEqual(segs.map((s) => s.duration_seconds), [7200, 86400, 7200]);
});

/* ---------- 统计(PRD 9) ---------- */
test("每日时长聚合与近 N 天统计", () => {
  const daily = L.dailyDurations([
    { record_date: "2026-12-05", duration_seconds: 3600 },
    { record_date: "2026-12-05", duration_seconds: 1800 },
    { record_date: "2026-12-04", duration_seconds: 600 },
  ]);
  assert.equal(daily["2026-12-05"], 5400);
  assert.equal(daily["2026-12-04"], 600);

  const last7 = L.lastNDays(daily, 7, "2026-12-06");
  assert.equal(last7.length, 7);
  assert.equal(last7[6].date, "2026-12-06");
  assert.equal(last7[5].seconds, 5400);
  assert.equal(last7[4].seconds, 600);
});

test("任务状态分布不含已归档", () => {
  const dist = L.taskStatusDist([
    { status: "已完成" }, { status: "未开始" }, { status: "未开始" },
    { status: "已归档" }, { status: "学习中" },
  ]);
  assert.deepEqual(dist, {
    "未开始": 2, "学习中": 1, "已完成": 1, "待复习": 0, "暂时搁置": 0,
  });
});

test("导入去重: 相同 task_id 不重复生成", () => {
  const fresh = L.filterNewTasks(
    [{ task_id: "a" }, { task_id: "b" }, { task_id: "c" }], ["a", "c"]);
  assert.deepEqual(fresh.map((t) => t.task_id), ["b"]);
});

test("时长格式化", () => {
  assert.equal(L.fmtDuration(0), "0分钟");
  assert.equal(L.fmtDuration(1800), "30分钟");
  assert.equal(L.fmtDuration(5400), "1小时30分钟");
  assert.equal(L.fmtDuration(-100), "0分钟");
});
