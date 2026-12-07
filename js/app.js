/* MyStudy - Vue 应用主逻辑 */
(function () {
  "use strict";
  const { createApp, reactive, ref, computed, nextTick, onMounted } = Vue;
  const { computeRollover, splitSegments, dailyDurations, lastNDays,
          taskStatusDist, filterNewTasks, fmtDuration, localDateStr,
          STATUS } = Logic;

  const MASTERY = ["完全不会", "看教程能够理解", "跟着教程能够操作",
                   "可以独立完成", "能解释原理并解决问题"];
  const STATUS_LIST = ["未开始", "学习中", "已完成", "待复习", "暂时搁置", "已归档"];

  createApp({
    setup() {
      /* ---------- 全局状态 ---------- */
      const page = ref("home");
      const tabs = [
        { key: "home", icon: "🏠", label: "首页" },
        { key: "calendar", icon: "📅", label: "日历" },
        { key: "route", icon: "🗺️", label: "路线" },
        { key: "stats", icon: "📊", label: "统计" },
        { key: "me", icon: "👤", label: "我的" },
      ];

      const paths = ref([]);
      const stages = ref([]);
      const tasks = ref([]);
      const sessions = ref([]);
      const segments = ref([]);
      const packages = ref([]);
      const taskHistory = ref([]);

      const detailTask = ref(null);
      const preview = ref(null);
      const restorePreview = ref(null);
      const taskFormVisible = ref(false);
      const taskForm = reactive({});

      const activeSession = ref(null);
      const nowTs = ref(Date.now());

      /* ---------- 派生 ---------- */
      const activePath = computed(
        () => paths.value.find((p) => p.status === "active") || null);
      const activeStages = computed(() => {
        const path = activePath.value;
        if (!path) return [];
        const list = stages.value
          .filter((s) => s.path_id === path.id)
          .sort((a, b) => (a.stage_order || 0) - (b.stage_order || 0));
        // 解锁规则(PRD 3.3): 第一阶段解锁; 上一阶段验收通过才解锁
        for (let i = 0; i < list.length; i++) {
          list[i].unlocked = i === 0 || list[i - 1].accepted || list[i].unlocked === true;
        }
        return list;
      });
      const currentStage = computed(() => {
        const list = activeStages.value;
        const inProgress = list.find((s) => !s.accepted);
        return inProgress || list[list.length - 1] || null;
      });
      const todayStr = computed(() => localDateStr(new Date()));
      const todayTasks = computed(() => tasks.value
        .filter((t) => t.planned_date === todayStr.value
          && t.status !== "已归档")
        .sort((a, b) => (a.status === "已完成") - (b.status === "已完成")));
      const todayDone = computed(
        () => todayTasks.value.filter((t) => t.status === "已完成").length);

      const dailyMap = computed(() => dailyDurations(segments.value));
      const todaySeconds = computed(() => {
        const map = dailyMap.value;
        let total = map[todayStr.value] || 0;
        if (activeSession.value) {
          total += Math.max(0,
            Math.floor((nowTs.value - new Date(activeSession.value.start_time)) / 1000));
        }
        return total;
      });
      const last7 = computed(() => lastNDays(dailyMap.value, 7, todayStr.value));
      const last30 = computed(() => lastNDays(dailyMap.value, 30, todayStr.value));
      const last7Seconds = computed(
        () => last7.value.reduce((s, d) => s + d.seconds, 0));
      const last30Seconds = computed(
        () => last30.value.reduce((s, d) => s + d.seconds, 0));
      const totalSeconds = computed(() =>
        sessions.value.reduce((s, x) => s + (x.duration_seconds || 0), 0));

      const taskById = computed(() => {
        const map = {};
        for (const t of tasks.value) map[t.task_id] = t;
        return map;
      });
      const skillDurations = computed(() => {
        const map = {};
        for (const s of sessions.value) {
          const t = taskById.value[s.task_id];
          const cat = t ? t.category : "未分类";
          map[cat] = (map[cat] || 0) + (s.duration_seconds || 0);
        }
        const entries = Object.entries(map).sort((a, b) => b[1] - a[1]);
        const max = entries.length ? entries[0][1] : 1;
        return entries.map(([name, seconds]) =>
          ({ name, seconds, pct: Math.round((seconds / max) * 100) }));
      });

      const archivedTasks = computed(
        () => tasks.value.filter((t) => t.status === "已归档"));
      const reviewCount = computed(
        () => tasks.value.filter((t) => t.status === "待复习").length);
      const activeDoneRate = computed(() => {
        const act = tasks.value.filter((t) => t.status !== "已归档");
        if (!act.length) return 0;
        return Math.round(act.filter((t) => t.status === "已完成").length
          / act.length * 100);
      });
      const stageDoneCount = computed(
        () => activeStages.value.filter((s) => s.accepted).length);
      const activeStageProgress = computed(() => {
        const s = currentStage.value;
        if (!s || !s.tasks.length) return 0;
        const done = s.tasks.filter((t) => t.status === "已完成").length;
        return Math.round(done / s.tasks.length * 100);
      });

      /* ---------- 日历 ---------- */
      const calCursor = ref(new Date());
      const calYear = computed(() => calCursor.value.getFullYear());
      const calMonth = computed(() => calCursor.value.getMonth());
      const selectedDate = ref(localDateStr(new Date()));
      const calDays = computed(() => {
        const y = calYear.value, m = calMonth.value;
        const first = new Date(y, m, 1);
        const startOffset = (first.getDay() + 6) % 7; // 周一开头
        const days = [];
        const start = new Date(y, m, 1 - startOffset);
        const taskByDate = {};
        for (const t of tasks.value) {
          if (t.planned_date && t.status !== "已归档") {
            (taskByDate[t.planned_date] = taskByDate[t.planned_date] || []).push(t);
          }
        }
        for (let i = 0; i < 42; i++) {
          const d = new Date(start.getFullYear(), start.getMonth(),
                             start.getDate() + i);
          const key = localDateStr(d);
          const list = taskByDate[key] || [];
          days.push({
            key, day: d.getDate(),
            otherMonth: d.getMonth() !== m,
            isToday: key === todayStr.value,
            count: list.length,
            statuses: [...new Set(list.map((t) => t.status))],
          });
        }
        return days;
      });
      const selectedDateLabel = computed(() => {
        const d = selectedDate.value;
        return `${d.slice(5, 7)}月${d.slice(8, 10)}日` +
          (d === todayStr.value ? "(今天)" : "");
      });
      const dayTasks = computed(() => {
        const list = tasks.value
          .filter((t) => t.planned_date === selectedDate.value
            && t.status !== "已归档")
          .map((t) => ({ ...t, rolled: taskHistory.value.some(
            (h) => h.task_id === t.task_id && h.operation_type === "顺延"
              && h.new_date === t.planned_date) }));
        return list;
      });
      const unscheduled = computed(() => tasks.value
        .filter((t) => !t.planned_date && t.status !== "已归档"));

      const storeNames = {
        paths: "学习路线", stages: "技能阶段", tasks: "学习任务",
        sessions: "计时记录", segments: "每日分段", packages: "任务包",
        history: "历史记录", checks: "顺延检查",
      };

      /* ---------- 工具 ---------- */
      function stageName(id) {
        return stages.value.find((s) => s.stage_id === id)?.stage_name || id;
      }
      function fmtTime(s) {
        return s ? String(s).replace("T", " ").slice(5, 16) : "—";
      }
      function dotClass(status) {
        return { "已完成": "done", "学习中": "learning",
                 "待复习": "review" }[status] || "todo";
      }
      function uid(prefix) {
        return prefix + Date.now() + Math.random().toString(36).slice(2, 8);
      }

      /* ---------- 计时(PRD 8) ---------- */
      const runningDisplay = computed(() => {
        if (!activeSession.value) return "00:00:00";
        const sec = Math.max(0, Math.floor(
          (nowTs.value - new Date(activeSession.value.start_time)) / 1000));
        return new Date(sec * 1000).toISOString().slice(11, 19);
      });
      let timerInterval = null;

      function isStudyingTask(t) {
        return activeSession.value && activeSession.value.task_id === t.task_id;
      }

      async function startStudy(task) {
        if (activeSession.value) {
          alert("已有进行中的学习任务, 请先结束当前计时(PRD 8.3.5)");
          return;
        }
        const session = {
          id: uid("SS"), task_id: task.task_id,
          start_time: new Date().toISOString(),
          end_time: null, duration_seconds: 0, status: "active",
          created_at: new Date().toISOString(),
        };
        await DB.put("sessions", session);
        if (task.status !== "学习中" && task.status !== "已完成") {
          task.status = "学习中";
          task.updated_at = new Date().toISOString();
          // 注意: reactive 代理对象不能直接结构化克隆, 必须转普通对象
          await DB.put("tasks", { ...task });
        }
        activeSession.value = session;
        timerInterval = setInterval(() => { nowTs.value = Date.now(); }, 1000);
      }

      async function stopStudy() {
        const session = { ...activeSession.value };
        const end = new Date();
        session.end_time = end.toISOString();
        session.duration_seconds = Math.max(1,
          Math.round((end - new Date(session.start_time)) / 1000));
        session.status = "done";
        await DB.put("sessions", session);
        // 跨午夜拆分(PRD 8.3.8)
        for (const seg of splitSegments(new Date(session.start_time), end)) {
          await DB.put("segments", { id: uid("SG"), session_id: session.id,
            record_date: seg.record_date,
            duration_seconds: seg.duration_seconds });
        }
        activeSession.value = null;
        clearInterval(timerInterval);
        await reload();
      }

      async function editSession(s) {
        if (s.status === "active") { alert("进行中的记录请先结束学习"); return; }
        const input = prompt("修正结束时间(格式 YYYY-MM-DD HH:mm):",
          (s.end_time || "").replace("T", " ").slice(0, 16));
        if (!input) return;
        const end = new Date(input.replace(" ", "T") + ":00");
        if (isNaN(end)) { alert("时间格式不正确"); return; }
        s.end_time = end.toISOString();
        s.duration_seconds = Math.max(1,
          Math.round((end - new Date(s.start_time)) / 1000));
        await DB.put("sessions", s);
        // 重建分段
        const old = await DB.getAll("segments");
        for (const seg of old.filter((x) => x.session_id === s.id)) {
          await DB.delete("segments", seg.id);
        }
        for (const seg of splitSegments(new Date(s.start_time), end)) {
          await DB.put("segments", { id: uid("SG"), session_id: s.id,
            record_date: seg.record_date,
            duration_seconds: seg.duration_seconds });
        }
        await reload();
      }

      async function deleteSession(s) {
        if (!confirm("删除这条学习记录? 删除后统计同步更新, 此操作不可撤销。")) return;
        if (s.status === "active") { activeSession.value = null; clearInterval(timerInterval); }
        await DB.delete("sessions", s.id);
        const segs = await DB.getAll("segments");
        for (const seg of segs.filter((x) => x.session_id === s.id)) {
          await DB.delete("segments", seg.id);
        }
        await reload();
      }

      /* ---------- 任务操作 ---------- */
      async function openTask(t) {
        detailTask.value = reactive({ ...t });
      }
      function closeTask() {
        detailTask.value = null;
      }
      const taskSessions = computed(() => {
        if (!detailTask.value) return [];
        return sessions.value
          .filter((s) => s.task_id === detailTask.value.task_id)
          .sort((a, b) => (b.start_time > a.start_time ? 1 : -1));
      });
      async function saveTask(t) {
        t.updated_at = new Date().toISOString();
        await DB.put("tasks", { ...t });
        await reload(false);
      }
      async function toggleDone(t) {
        t.status = t.status === "已完成" ? "未开始" : "已完成";
        t.updated_at = new Date().toISOString();
        await DB.put("tasks", { ...t });
        await reload(false);
      }
      async function setMastery(t, level) {
        t.mastery_level = level;
        await saveTask(t);
      }
      async function saveNotes(t) {
        await saveTask(t);
      }
      async function moveTask(t, date) {
        if (!date) return;
        await DB.put("history", {
          id: uid("H"), task_id: t.task_id,
          previous_date: t.planned_date, new_date: date,
          operation_type: "手动调整", operation_time: new Date().toISOString(),
        });
        t.planned_date = date;
        await saveTask(t);
      }

      /* ---------- 日历 ---------- */
      function shiftMonth(delta) {
        calCursor.value = new Date(calYear.value, calMonth.value + delta, 1);
      }
      function selectDate(d) {
        selectedDate.value = d.key;
      }
      function openAddTask() {
        Object.assign(taskForm, { id: null, task_name: "", stage_id: null,
          planned_date: selectedDate.value, objective: "", knowledge: "",
          learning_method: "", practice: "", acceptance_criteria: "",
          difficulty: "入门" });
        taskFormVisible.value = true;
      }
      async function saveTaskForm() {
        if (!taskForm.task_name || !taskForm.stage_id) {
          alert("请填写任务名称并选择阶段"); return;
        }
        if (taskForm.id) {
          const t = taskById.value[taskForm.id];
          Object.assign(t, taskForm);
          t.updated_at = new Date().toISOString();
          await DB.put("tasks", { ...t });
        } else {
          const t = {
            task_id: uid("TK"), stage_id: taskForm.stage_id,
            task_name: taskForm.task_name, category: stageName(taskForm.stage_id),
            objective: taskForm.objective, knowledge: taskForm.knowledge,
            learning_method: taskForm.learning_method, resources: "",
            tools: "", practice: taskForm.practice,
            acceptance_criteria: taskForm.acceptance_criteria,
            difficulty: taskForm.difficulty, status: "未开始",
            mastery_level: "完全不会", notes: "",
            planned_date: taskForm.planned_date || null,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          };
          await DB.put("tasks", t);
        }
        taskFormVisible.value = false;
        await reload();
      }

      /* ---------- 路线 ---------- */
      async function toggleStage(s) {
        s.expanded = !s.expanded;
      }
      async function acceptStage(s) {
        if (!confirm(`确认「${s.stage_name}」已通过阶段验收?\n验收标准: ${s.acceptance_criteria}`)) return;
        s.accepted = true;
        s.status = "已完成";
        const { tasks: _skip1, ...clean1 } = s;
        await DB.put("stages", clean1);
        await reload();
      }
      async function manualUnlock(s) {
        if (!confirm("阶段验收未通过时默认不解锁(PRD 3.3)。确认手动解锁此阶段?")) return;
        s.unlocked = true;
        const { tasks: _skip2, ...clean2 } = s;
        await DB.put("stages", clean2);
        await reload();
      }
      async function continueStudy() {
        const inProgress = todayTasks.value.find((t) => t.status === "学习中")
          || currentStage.value?.tasks.find((t) => t.status === "未开始");
        if (inProgress) openTask(inProgress);
        else if (currentStage.value?.tasks.length) openTask(currentStage.value.tasks[0]);
      }

      /* ---------- 任务包导入(PRD 5) ---------- */
      const previewTaskCount = computed(() =>
        preview.value ? preview.value.learning_stages
          .reduce((s, st) => s + (st.tasks || []).length, 0) : 0);

      function pickFile() {
        document.getElementById("fileInput").click();
      }
      function pickRestore() {
        document.getElementById("restoreInput").click();
      }

      async function onFilePicked(e) {
        const file = e.target.files[0];
        e.target.value = "";
        if (!file) return;
        try {
          const pkg = await Importer.parseFile(file);
          pkg._source_format = file.name.split(".").pop().toUpperCase();
          preview.value = pkg;
        } catch (err) {
          alert("解析失败: " + (err.message || err) + "\n请确认文件格式与内容约定(见 README)");
        }
      }

      async function loadDefaultPackage() {
        try {
          const resp = await fetch("data/软件测试学习路线.json");
          const pkg = await resp.json();
          pkg._source_format = "JSON";
          preview.value = pkg;
        } catch (err) {
          alert("加载默认路线失败: " + err);
        }
      }

      async function confirmImport() {
        const pkg = preview.value;
        // 单技能模式: 已有活动路线时归档旧路线(PRD 1.3/5.1, 成果保留)
        if (activePath.value) {
          const old = activePath.value;
          old.status = "archived";
          await DB.put("paths", old);
        }
        const path = {
          id: uid("P"), path_id: pkg.package_id, path_name: pkg.package_name,
          target: pkg.description || "", description: pkg.description || "",
          status: "active", created_at: new Date().toISOString(),
        };
        await DB.put("paths", path);

        const existingIds = new Set(tasks.value.map((t) => t.task_id));
        const newStages = [];
        const newTasks = [];
        pkg.learning_stages.forEach((st, si) => {
          const stage = {
            id: uid("ST"), stage_id: st.stage_id, path_id: path.id,
            stage_name: st.stage_name, stage_order: si + 1,
            objective: st.objective || "",
            acceptance_criteria: st.acceptance_criteria || "",
            practice_summary: st.practice_summary || "",
            status: si === 0 ? "进行中" : "未开始",
            accepted: false, unlocked: si === 0,
            created_at: new Date().toISOString(),
          };
          newStages.push(stage);
          for (const t of (st.tasks || [])) {
            if (existingIds.has(t.task_id)) continue; // 不重复生成(PRD 5.5)
            newTasks.push({
              task_id: t.task_id, stage_id: st.stage_id,
              task_name: t.task_name, category: pkg.package_name,
              objective: t.objective || "", knowledge: t.knowledge || "",
              learning_method: t.learning_method || "",
              resources: t.resources || "", tools: t.tools || "",
              practice: t.practice || "",
              acceptance_criteria: t.acceptance_criteria || "",
              difficulty: t.difficulty || "入门",
              prerequisites: t.prerequisites || "",
              status: "未开始", mastery_level: "完全不会", notes: "",
              planned_date: null,
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            });
          }
        });
        await DB.bulkPut("stages", newStages);
        await DB.bulkPut("tasks", newTasks);
        await DB.put("packages", {
          id: uid("PK"), package_id: pkg.package_id,
          package_name: pkg.package_name,
          package_version: pkg.package_version || "1.0.0",
          import_time: new Date().toISOString(),
          source_format: pkg._source_format || "JSON",
          import_status: "已导入",
        });
        preview.value = null;
        await reload();
        alert(`已导入「${pkg.package_name}」: ${newStages.length} 个阶段, ${newTasks.length} 条新任务`);
      }

      /* ---------- 备份与恢复(PRD 10) ---------- */
      async function exportBackup() {
        const data = await DB.exportAll();
        const blob = new Blob([JSON.stringify(data, null, 2)],
          { type: "application/json" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = `MyStudy备份_${new Date().toISOString().slice(0, 10)}.json`;
        a.click();
        URL.revokeObjectURL(a.href);
      }

      async function onRestorePicked(e) {
        const file = e.target.files[0];
        e.target.value = "";
        if (!file) return;
        try {
          const data = JSON.parse(await file.text());
          if (!data.stores) throw new Error("不是有效的 MyStudy 备份文件");
          const counts = {};
          for (const k of Object.keys(data.stores)) {
            counts[k] = data.stores[k].length;
          }
          restorePreview.value = { ...data, counts };
        } catch (err) {
          alert("备份文件解析失败: " + err.message);
        }
      }

      async function doRestore(mode) {
        const data = restorePreview.value;
        const msg = mode === "replace"
          ? "⚠️ 将清空当前全部数据并用备份替换, 确认继续?"
          : "将备份数据合并到当前数据(同 id 覆盖), 确认继续?";
        if (!confirm(msg)) return;
        if (mode === "replace") {
          await DB.clear("paths"); await DB.clear("stages");
          await DB.clear("tasks"); await DB.clear("sessions");
          await DB.clear("segments"); await DB.clear("packages");
          await DB.clear("history"); await DB.clear("checks");
        }
        for (const name of DB.STORES) {
          if (data.stores[name]) await DB.bulkPut(name, data.stores[name]);
        }
        restorePreview.value = null;
        await reload();
        alert("恢复完成");
      }

      async function clearAll() {
        if (!confirm("确认清空全部数据? 此操作不可恢复, 建议先导出备份。")) return;
        if (!confirm("再次确认: 真的要清空全部学习数据吗?")) return;
        for (const name of DB.STORES) await DB.clear(name);
        await reload();
      }

      /* ---------- 加载与顺延 ---------- */
      async function reload(refreshAll = true) {
        const [p, s, t, ss, sg, pk, h, ck] = await Promise.all([
          DB.getAll("paths"), DB.getAll("stages"), DB.getAll("tasks"),
          DB.getAll("sessions"), DB.getAll("segments"), DB.getAll("packages"),
          DB.getAll("history"), DB.getAll("checks"),
        ]);
        paths.value = p; tasks.value = t;
        // 任务按阶段聚合(路线页 s.tasks / 进度条依赖)
        stages.value = s.map((st) => ({
          ...st,
          tasks: t.filter((x) => x.stage_id === st.stage_id),
        }));
        sessions.value = ss; segments.value = sg; packages.value = pk;
        taskHistory.value = h;
        // 恢复进行中的计时(PRD 8.4)
        activeSession.value = ss.find((x) => x.status === "active") || null;
        if (activeSession.value) {
          clearInterval(timerInterval);
          timerInterval = setInterval(() => { nowTs.value = Date.now(); }, 1000);
        }
        if (refreshAll) await runRollover();
        renderCharts();
      }

      async function runRollover() {
        const today = localDateStr(new Date());
        const checks = await DB.getAll("checks");
        const lastCheck = checks.length ? checks[checks.length - 1].check_date : null;
        const { mutations, history, checkDate } =
          computeRollover(tasks.value, lastCheck, today);
        for (const m of mutations) {
          const t = taskById.value[m.task_id];
          if (t) {
            t.planned_date = m.to;
            t.updated_at = new Date().toISOString();
            await DB.put("tasks", { ...t });
          }
        }
        if (history.length) await DB.bulkPut("history", history);
        await DB.put("checks", {
          id: uid("CK"), check_date: checkDate,
          completed_at: new Date().toISOString(), status: "done",
        });
        if (mutations.length) {
          tasks.value = [...tasks.value];
          alert(`自动顺延: ${mutations.length} 个未完成任务已顺延到今天(PRD 7.2)`);
        }
      }

      /* ---------- 图表 ---------- */
      const pieRef = ref(null);
      const barRef = ref(null);
      let pieChart = null, barChart = null;
      function renderCharts() {
        nextTick(() => {
          if (pieRef.value) {
            const dist = taskStatusDist(tasks.value);
            const labels = ["未开始", "学习中", "已完成", "待复习", "暂时搁置"];
            const colors = ["#94a3b8", "#6366f1", "#10b981", "#f59e0b", "#e2e8f0"];
            if (pieChart) pieChart.destroy();
            pieChart = new Chart(pieRef.value, {
              type: "pie",
              data: {
                labels,
                datasets: [{ data: labels.map((l) => dist[l]),
                  backgroundColor: colors }],
              },
              options: { plugins: { legend: { position: "bottom" } } },
            });
          }
          if (barRef.value) {
            if (barChart) barChart.destroy();
            barChart = new Chart(barRef.value, {
              type: "bar",
              data: {
                labels: last7.value.map((d) => d.date.slice(5)),
                datasets: [{
                  label: "分钟",
                  data: last7.value.map((d) => Math.round(d.seconds / 60)),
                  backgroundColor: "#6366f1",
                  borderRadius: 4,
                }],
              },
              options: { plugins: { legend: { display: false } },
                scales: { y: { beginAtZero: true } } },
            });
          }
        });
      }

      /* ---------- 启动 ---------- */
      onMounted(async () => {
        await reload();
        setInterval(() => { nowTs.value = Date.now(); }, 30000);
      });

      return {
        page, tabs, MASTERY, STATUS_LIST, storeNames,
        activePath, activeStages, currentStage, activeStageProgress,
        todayTasks, todayDone, todaySeconds, last7Seconds, last30Seconds,
        totalSeconds, skillDurations, archivedTasks, reviewCount,
        activeDoneRate, stageDoneCount,
        calYear, calMonth, calDays, selectedDate, selectedDateLabel,
        dayTasks, unscheduled, shiftMonth, selectDate,
        detailTask, taskSessions, openTask, closeTask, startStudy, stopStudy,
        isStudyingTask, runningDisplay, toggleDone, setMastery, saveNotes,
        saveTask, moveTask, editSession, deleteSession, fmtDuration, fmtTime,
        stageName, dotClass, toggleStage, acceptStage, manualUnlock,
        continueStudy, preview, previewTaskCount, onFilePicked,
        loadDefaultPackage, confirmImport,
        exportBackup, onRestorePicked, restorePreview, doRestore, clearAll,
        taskForm, taskFormVisible, openAddTask, saveTaskForm,
        pieRef, barRef, pickFile, pickRestore,
        tasks, sessions, packages,
      };
    },
  }).mount("#app");
})();
