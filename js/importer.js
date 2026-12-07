/* MyStudy - 任务包导入模块(PRD 5.2/5.4)
   支持 JSON(标准)/Markdown/TXT/DOCX/PDF/XLSX -> 统一任务包结构。
   所有解析库均为本地文件(离线可用, PRD 13.2)。 */
window.Importer = (function (global) {
  "use strict";

  /* ---------- 文本格式(Markdown/TXT)解析约定 ----------
     # 任务包名称
     > 学习目标
     ## 阶段1: 阶段名称
     验收标准: xxx
     ### 任务名
     - 目标: ...
     - 讲解: ...
     - 步骤: 1) ... 2) ...
     - 资料: ...
     - 工具: ...
     - 实践: ...
     - 验收: ...
     - 难度: 入门|基础|进阶
  ------------------------------------------------ */
  function parseMarkdown(text) {
    const lines = text.replace(/\r\n/g, "\n").split("\n");
    const pkg = {
      package_id: "pkg-" + Date.now(),
      package_name: "导入的任务包",
      package_version: "1.0.0",
      description: "",
      prerequisites: [],
      learning_stages: [],
      practice_tasks: [],
      acceptance_criteria: "",
    };
    let currentStage = null;
    let currentTask = null;

    for (const raw of lines) {
      const line = raw.trim();
      if (!line) continue;
      if (line.startsWith("# ") && !line.startsWith("## ") && !line.startsWith("### ")) {
        pkg.package_name = line.slice(2).trim();
      } else if (line.startsWith("> ")) {
        pkg.description = pkg.description
          ? pkg.description + "\n" + line.slice(2) : line.slice(2);
      } else if (line.startsWith("## ")) {
        currentStage = {
          stage_id: "st" + (pkg.learning_stages.length + 1),
          stage_name: line.slice(3).trim(),
          objective: "", acceptance_criteria: "",
          practice_summary: "", tasks: [],
        };
        pkg.learning_stages.push(currentStage);
        currentTask = null;
      } else if (line.startsWith("### ")) {
        currentTask = {
          task_id: "", task_name: line.slice(4).trim(),
          objective: "", knowledge: "", learning_method: "",
          resources: "", tools: "", practice: "",
          acceptance_criteria: "", difficulty: "入门",
        };
        currentStage.tasks.push(currentTask);
      } else if (currentTask && line.startsWith("- ")) {
        const body = line.slice(2);
        const m = body.match(/^(目标|讲解|步骤|资料|工具|实践|验收|难度)[::]\s*(.*)$/);
        if (m) {
          const key = m[1], value = m[2].trim();
          const map = { 目标: "objective", 讲解: "knowledge",
                        步骤: "learning_method", 资料: "resources",
                        工具: "tools", 实践: "practice",
                        验收: "acceptance_criteria", 难度: "difficulty" };
          currentTask[map[key]] = value;
        }
      } else if (currentStage && !currentTask &&
                 line.startsWith("验收标准")) {
        currentStage.acceptance_criteria = line.split(/[:：]/).slice(1).join(":").trim();
      } else if (currentStage && !currentTask &&
                 line.startsWith("阶段实践")) {
        currentStage.practice_summary = line.split(/[:：]/).slice(1).join(":").trim();
      }
    }
    finalizeIds(pkg);
    return pkg;
  }

  /* ---------- XLSX 列约定 ----------
     阶段 | 任务名称 | 学习目标 | 知识讲解 | 学习步骤 | 学习资料
     | 所需工具 | 实践练习 | 验收标准 | 难度
  ------------------------------------------------ */
  function parseXlsx(arrayBuffer) {
    const wb = XLSX.read(new Uint8Array(arrayBuffer), { type: "array" });
    const sheet = wb.Sheets[wb.SheetNames[0]];
    const rows = XLSX.utils.sheet_to_json(sheet, { header: 1 });
    const pkg = {
      package_id: "pkg-" + Date.now(),
      package_name: "Excel 导入的任务包",
      package_version: "1.0.0",
      description: "",
      prerequisites: [],
      learning_stages: [],
      practice_tasks: [],
      acceptance_criteria: "",
    };
    const stageMap = {};
    for (let i = 1; i < rows.length; i++) {
      const r = rows[i] || [];
      const stageName = String(r[0] || "").trim();
      const taskName = String(r[1] || "").trim();
      if (!stageName || !taskName) continue;
      if (!stageMap[stageName]) {
        stageMap[stageName] = {
          stage_id: "st" + (pkg.learning_stages.length + 1),
          stage_name: stageName, objective: "", acceptance_criteria: "",
          practice_summary: "", tasks: [],
        };
        pkg.learning_stages.push(stageMap[stageName]);
      }
      stageMap[stageName].tasks.push({
        task_id: "", task_name: taskName,
        objective: String(r[2] || ""), knowledge: String(r[3] || ""),
        learning_method: String(r[4] || ""), resources: String(r[5] || ""),
        tools: String(r[6] || ""), practice: String(r[7] || ""),
        acceptance_criteria: String(r[8] || ""),
        difficulty: String(r[9] || "入门") || "入门",
      });
    }
    finalizeIds(pkg);
    return pkg;
  }

  /* ---------- DOCX ---------- */
  async function parseDocx(arrayBuffer) {
    const result = await mammoth.extractRawText({ arrayBuffer });
    const pkg = parseMarkdown(result.value || "");
    pkg.package_name = pkg.package_name === "导入的任务包"
      ? "Word 导入的任务包" : pkg.package_name;
    return pkg;
  }

  /* ---------- PDF ---------- */
  async function parsePdf(arrayBuffer) {
    const pdfjs = globalThis.pdfjsLib;
    pdfjs.GlobalWorkerOptions.workerSrc = "assets/pdf.worker.min.js";
    const doc = await pdfjs.getDocument({ data: arrayBuffer }).promise;
    let text = "";
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const content = await page.getTextContent();
      for (const item of content.items) {
        text += (item.str || "") + (item.hasEOL ? "\n" : " ");
      }
      text += "\n";
    }
    const pkg = parseMarkdown(text);
    pkg.package_name = pkg.package_name === "导入的任务包"
      ? "PDF 导入的任务包" : pkg.package_name;
    return pkg;
  }

  /* ---------- JSON(标准结构化格式, PRD 5.3) ---------- */
  function parseJson(text) {
    const data = JSON.parse(text);
    const pkg = {
      package_id: data.package_id || ("pkg-" + Date.now()),
      package_name: data.package_name || "导入的任务包",
      package_version: data.package_version || "1.0.0",
      description: data.description || "",
      prerequisites: data.prerequisites || [],
      learning_stages: data.learning_stages || [],
      practice_tasks: data.practice_tasks || [],
      acceptance_criteria: data.acceptance_criteria || "",
    };
    finalizeIds(pkg);
    return pkg;
  }

  /** 补齐 task_id/stage_id, 保证唯一 */
  function finalizeIds(pkg) {
    const used = new Set();
    pkg.learning_stages.forEach((stage, si) => {
      if (!stage.stage_id) {
        stage.stage_id = "st" + (si + 1);
      }
      stage.tasks = stage.tasks || [];
      stage.tasks.forEach((task, ti) => {
        if (!task.task_id || used.has(task.task_id)) {
          task.task_id = `${stage.stage_id}-${String(ti + 1).padStart(2, "0")}`;
        }
        used.add(task.task_id);
        task.difficulty = task.difficulty || "入门";
      });
    });
  }

  /** 统一入口: 根据文件扩展名选择解析器 */
  async function parseFile(file) {
    const name = file.name || "";
    const ext = name.toLowerCase().split(".").pop();
    if (ext === "json") {
      return parseJson(await file.text());
    }
    if (ext === "md" || ext === "markdown" || ext === "txt") {
      return parseMarkdown(await file.text());
    }
    if (ext === "xlsx" || ext === "xls") {
      return parseXlsx(await file.arrayBuffer());
    }
    if (ext === "docx") {
      return parseDocx(await file.arrayBuffer());
    }
    if (ext === "pdf") {
      return parsePdf(await file.arrayBuffer());
    }
    throw new Error(`不支持的文件格式: .${ext}`);
  }

  return { parseFile, parseMarkdown, parseXlsx, parseJson, finalizeIds };
})(window);
