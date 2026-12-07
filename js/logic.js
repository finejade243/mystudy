/* MyStudy - 纯逻辑层(无 DOM, 可在 Node 中单元测试)
   涵盖 PRD 7.2/7.3 自动顺延、8.3/8.4 计时规则、9 统计聚合。

   时区约定: 所有"自然日"均按用户本地时区划分(学习跨午夜指本地午夜),
   日期字符串统一用 localDateStr 生成, 不使用 toISOString 截取
   (toISOString 是 UTC, 在 UTC+8 会错位一天)。 */
window.Logic = (function (global) {
  "use strict";

  const STATUS = {
    NOT_STARTED: "未开始",
    LEARNING: "学习中",
    DONE: "已完成",
    REVIEW: "待复习",
    SHELVED: "暂时搁置",
    ARCHIVED: "已归档",
  };

  const ROLLOVER_ELIGIBLE = [STATUS.NOT_STARTED, STATUS.LEARNING, STATUS.REVIEW];

  function isRolloverEligible(task) {
    return ROLLOVER_ELIGIBLE.includes(task.status);
  }

  /** 本地日期 -> "YYYY-MM-DD" */
  function localDateStr(d) {
    const p = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }

  /** "YYYY-MM-DD" -> 本地零点 Date */
  function parseLocalDate(str) {
    const [y, m, d] = str.split("-").map(Number);
    return new Date(y, m - 1, d);
  }

  /** 本地自然日 +n 天 */
  function addDays(d, n) {
    const r = new Date(d);
    r.setDate(r.getDate() + n);
    return r;
  }

  /**
   * 计算需要执行的顺延(纯函数, 不改原数组)。
   * PRD 7.3: 离线期间逐日补处理, 连续错过时逐日级联, 最终落到今天;
   * 只改 planned_date, 不复制任务。
   *
   * @param tasks       全部任务(数组)
   * @param lastCheck   上次顺延检查日期 "YYYY-MM-DD", null=从未检查
   * @param today       当前日期 "YYYY-MM-DD"
   * @returns {mutations: [{task_id, from, to}], history: [...], checkDate}
   */
  function computeRollover(tasks, lastCheck, today) {
    const mutations = [];
    const history = [];
    if (!lastCheck) {
      // 首次使用: 不追溯历史, 只建立检查点(PRD 7.3)
      return { mutations, history, checkDate: today };
    }
    const start = parseLocalDate(lastCheck);
    const end = parseLocalDate(today);
    const days = Math.round((end - start) / 86400000);
    if (days <= 0) return { mutations, history, checkDate: today };

    // 按当前计划日期动态建索引, 移动后同步更新, 实现逐日级联。
    // 只处理 lastCheck(含) 到昨天(含) 的日期: 昨天的任务顺延到今天,
    // 今天计划的任务属于下一次检查, 本次不动。
    const byDate = {};
    for (const t of tasks) {
      if (t.planned_date && isRolloverEligible(t)) {
        (byDate[t.planned_date] = byDate[t.planned_date] || []).push(t);
      }
    }
    for (let i = 0; i < days; i++) {
      const d = addDays(start, i);
      const dateStr = localDateStr(d);
      const pending = (byDate[dateStr] || []).filter(
        (t) => isRolloverEligible(t));
      if (!pending.length) continue;
      const next = localDateStr(addDays(d, 1));
      for (const t of pending) {
        byDate[dateStr] = byDate[dateStr].filter((x) => x !== t);
        (byDate[next] = byDate[next] || []).push(t);
        mutations.push({ task_id: t.task_id, from: dateStr, to: next });
        history.push({
          id: "H" + Date.now() + Math.random().toString(36).slice(2, 8),
          task_id: t.task_id,
          previous_date: dateStr,
          new_date: next,
          operation_type: "顺延",
          operation_time: new Date().toISOString(),
        });
      }
    }
    return { mutations, history, checkDate: today };
  }

  /**
   * 跨午夜时长分段(PRD 8.3.8): 按本地自然日拆分。
   * @param startTime Date 对象
   * @param endTime   Date 对象
   * @returns [{record_date, duration_seconds}, ...] (升序)
   */
  function splitSegments(startTime, endTime) {
    const segments = [];
    if (!(startTime instanceof Date) || !(endTime instanceof Date)
        || isNaN(startTime) || isNaN(endTime) || endTime <= startTime) {
      return segments;
    }
    let cursor = new Date(startTime);
    while (cursor < endTime) {
      const dayStart = new Date(cursor);
      dayStart.setHours(0, 0, 0, 0);
      const nextDay = addDays(dayStart, 1);
      const segEnd = nextDay < endTime ? nextDay : endTime;
      segments.push({
        record_date: localDateStr(dayStart),
        duration_seconds: Math.round((segEnd - cursor) / 1000),
      });
      cursor = segEnd;
    }
    return segments;
  }

  /** 聚合每日时长: segments -> {date: seconds}(按日期升序) */
  function dailyDurations(segments) {
    const map = {};
    for (const s of segments) {
      map[s.record_date] = (map[s.record_date] || 0) + (s.duration_seconds || 0);
    }
    return Object.keys(map).sort()
      .reduce((acc, k) => { acc[k] = map[k]; return acc; }, {});
  }

  /** 近 N 天时长数组(含今天, 升序), 返回 [{date, seconds}] */
  function lastNDays(dailyMap, n, todayStr) {
    const out = [];
    const today = parseLocalDate(todayStr);
    for (let i = n - 1; i >= 0; i--) {
      const d = addDays(today, -i);
      const key = localDateStr(d);
      out.push({ date: key, seconds: dailyMap[key] || 0 });
    }
    return out;
  }

  /** 任务状态分布(饼图数据, 不含已归档; PRD 9.1) */
  function taskStatusDist(tasks) {
    const dist = {
      [STATUS.NOT_STARTED]: 0,
      [STATUS.LEARNING]: 0,
      [STATUS.DONE]: 0,
      [STATUS.REVIEW]: 0,
      [STATUS.SHELVED]: 0,
    };
    for (const t of tasks) {
      if (t.status === STATUS.ARCHIVED) continue;
      if (dist[t.status] !== undefined) dist[t.status]++;
    }
    return dist;
  }

  /** 导入去重: 相同 task_id 不重复生成(PRD 5.5) */
  function filterNewTasks(incomingTasks, existingTaskIds) {
    const seen = new Set(existingTaskIds);
    return incomingTasks.filter((t) => !seen.has(t.task_id));
  }

  /** 格式化秒 -> "X小时Y分钟" / "Y分钟" */
  function fmtDuration(seconds) {
    seconds = Math.max(0, Math.round(seconds || 0));
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    if (h > 0) return `${h}小时${m}分钟`;
    return `${m}分钟`;
  }

  return {
    STATUS,
    ROLLOVER_ELIGIBLE,
    isRolloverEligible,
    localDateStr,
    parseLocalDate,
    computeRollover,
    splitSegments,
    dailyDurations,
    lastNDays,
    taskStatusDist,
    filterNewTasks,
    fmtDuration,
  };
})(typeof window !== "undefined" ? window : globalThis);
