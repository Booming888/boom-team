import {
  computeScheduledShiftHours,
  findUnclassifiedItems,
  formatHm,
  formatHms,
  formatLocalDateIso,
  formatShortHm,
  isInDateRange,
  matchAppRule,
  normalizeEmployeeTimeline,
  partitionIntervalsByWorkSchedule,
  resolveEffectiveTimeZone,
  safePct,
  summarizeIntervals,
  type RawIntervalLike,
  type SanitizedInterval,
  type WorkScheduleOptions,
} from "./analytics.js";
import type { AiLang } from "./aiSummary.js";
import type { AppRule, OrgMember, Project, TaskItem, Team } from "./models.js";

export interface BuildAiWorkflowPromptInput {
  lang: AiLang;
  orgName: string;
  dateFrom: string;
  dateTo: string;
  schedule?: WorkScheduleOptions | null;
  members: ReadonlyArray<OrgMember>;
  teams?: ReadonlyArray<Team>;
  intervals: ReadonlyArray<RawIntervalLike>;
  projects?: ReadonlyArray<Project>;
  tasks?: ReadonlyArray<TaskItem>;
  appRules?: ReadonlyArray<AppRule>;
  /** Pass a specific employee ID for an individual deep dive, or "ALL" / undefined for whole-team analysis. */
  targetEmployeeId?: string | null;
}

interface PromptLocalePack {
  langName: string;
  systemRole: string;
  contextHeader: string;
  scheduleLabel: string;
  flexible24hLabel: string;
  shiftWithBreakTpl: (start: string, end: string, bStart: string, bEnd: string, netH: number) => string;
  shiftNoBreakTpl: (start: string, end: string, netH: number) => string;
  employeeSectionHeader: string;
  unclassifiedHeader: string;
  rubricHeader: string;
  rubricPoints: readonly string[];
  closingDirective: string;
}

const LOCALE_PACKS: Record<AiLang, PromptLocalePack> = {
  en: {
    langName: "English",
    systemRole:
      "You are a Chief Operating Officer (COO), AI Workflow Architect, and Workforce Effectiveness Strategist. Analyze the verified computer telemetry below from BOOM TEAM. Look beyond simple time-tracking or procrastination: evaluate REAL EFFECTIVENESS, tangible deliverables created, daily work routines, context-switching friction, and REPETITIVE WORKFLOWS that can be automated or 3x accelerated with AI agents, scripts, templates, or SOPs.",
    contextHeader: "## 1. Company & Work Schedule Context",
    scheduleLabel: "Schedule Policy",
    flexible24hLabel: "24/7 Flexible / Solo Mode (All 24 hours counted toward productivity; no fixed shift clipping)",
    shiftWithBreakTpl: (s, e, bs, be, h) =>
      `Standard Working Hours ${s}–${e} with Scheduled Lunch/Break ${bs}–${be} excluded from idle/distraction penalties (${h}h net daily target)`,
    shiftNoBreakTpl: (s, e, h) =>
      `Standard Working Hours ${s}–${e} continuous (${h}h daily target; 24h raw timeline still preserved)`,
    employeeSectionHeader: "## 2. Employee Workflow, Tools-to-Deliverables & Repetitive Pattern Telemetry",
    unclassifiedHeader: "## 3. Unclassified Apps & Websites Observed (Recommend Classification Rules)",
    rubricHeader: "## 4. Required Strategic Analysis & AI Transformation Report (Respond in English)",
    rubricPoints: [
      "1. **Effectiveness & Tangible Output Audit**: What concrete deliverables, documents, code, client work, or projects did each employee actually advance based on window titles & visited URLs? Distinguish high-value output from shallow busywork.",
      "2. **Daily Work Routine & Deep-Focus Rhythm**: Analyze their morning vs. pre-lunch vs. afternoon vs. after-hours rhythm, longest deep-work streak, and context-switching rate (switches/hour). Are they getting enough uninterrupted focus blocks?",
      "3. **Repetitive Work & High-ROI AI Automation Blueprint**: Examine the detected Tool Ping-Pong Loops (`Tool A <-> Tool B`) and recurring short-burst tasks. Recommend specific AI workflows (ChatGPT/Claude/Gemini prompts, RPA/Zapier/n8n automations, templates, or custom AI agents) to eliminate repetitive manual work.",
      "4. **Tool Stack & Visited Sites Diagnosis**: How effectively are they using each software application and website domain for their role? Highlight any workflow bottlenecks or distraction leaks during net working hours (excluding lunch break).",
      "5. **Actionable Management & Coaching Plan**: Provide 3–5 concrete, constructive actions for the business owner (role allocation, daily routine blocks, SOPs, or 1-on-1 coaching).",
      "6. **Optimal Tracking & Rule Recommendations**: Recommend the best working-hours/break settings and classify any unclassified apps/domains listed above as Productive (+1), Neutral (0), or Unproductive (-1).",
    ],
    closingDirective:
      "IMPORTANT: Base every conclusion strictly on the telemetry evidence below, cite exact software names, window titles, URLs, and durations, and write your entire analysis clearly in English.",
  },
  "zh-CN": {
    langName: "简体中文",
    systemRole:
      "你是一位资深首席运营官（COO）、AI 工作流架构师与组织效能专家。请基于下方 BOOM TEAM 采集的真实电脑活动遥测数据进行深度战略诊断。不要只停留在“考勤与摸鱼排查”，更要站在 AI 时代企业经营者的视角，深入评估每位员工的【真实工作产出与有效性（Effectiveness）】、【每日工作习惯与专注节奏】、【使用什么工具完成了什么项目与交付物】，并重点识别【高频重复性机械工作与跨软件搬运循环】，给出可用 AI 智能体、自动化脚本或 SOP 提效 2-5 倍的落地方案。",
    contextHeader: "## 一、企业与标准工时/午休制度背景",
    scheduleLabel: "工时与午休核算规则",
    flexible24hLabel: "24 小时弹性自由工时模式（适合一人公司/自由弹性团队，全天 24 小时活动均计入产出）",
    shiftWithBreakTpl: (s, e, bs, be, h) =>
      `标准工作时段 ${s}–${e}，其中 ${bs}–${be} 为固定午休/休息时段（午休期间的离开或浏览不计入空闲/分心扣分，每日净目标工时 ${h} 小时）`,
    shiftNoBreakTpl: (s, e, h) =>
      `标准连续工作时段 ${s}–${e}（每日净目标工时 ${h} 小时，同时完整保留 24 小时原始轨迹）`,
    employeeSectionHeader: "## 二、员工日常工作流、工具→项目产出矩阵与重复性操作遥测数据",
    unclassifiedHeader: "## 三、待归类的软件与网站域名（请给出效率标签建议）",
    rubricHeader: "## 四、请按以下结构输出深度经营分析与 AI 提效方案（请全程使用简体中文回答）",
    rubricPoints: [
      "1. **真实有效性与核心交付物评估（Effectiveness vs. Efficiency）**：结合具体窗口标题、文档名称与访问网址，还原每位员工实际推进了哪些项目、文档或业务结果？区分“高价值产出”与“低价值忙碌”。",
      "2. **每日工作规律与深度专注节奏**：分析员工上午、午休前后、下午及下班后的精力曲线、最长连续深度专注时长以及每小时窗口切换频率（碎片化程度）。",
      "3. **重复性工作识别与 AI 自动化改造清单（核心重点）**：针对下方检测到的【跨软件来回切换循环（A ↔ B）】与高频重复微任务，指出哪些属于机械搬运/重复录入/常规回复，并给出具体的 AI 工具、提示词模板、自动化工作流（如扣子/豆包/ChatGPT/脚本/RPA）替代方案。",
      "4. **软件与网站使用效能诊断**：评估其岗位角色与实际使用的软件/访问网站是否匹配？指出净工作时段内（已剔除午休）的效率瓶颈或分心损耗点。",
      "5. **老板可立即执行的管理与分工优化建议**：针对每位员工给出 3–5 条具体管理动作（职责微调、固定深度工作时间块、SOP 标准化或一对一辅导建议）。",
      "6. **系统追踪策略与规则优化建议**：针对本企业的团队规模给出最佳工时/午休追踪建议，并将上方“待归类软件与网站”逐一建议标记为 高效(+1)、中性(0) 或 分心(-1)。",
    ],
    closingDirective:
      "重要要求：所有结论必须严格引用下方数据中的真实软件名、窗口标题、网址与时长作为依据，条理清晰、直击经营本质，全程使用简体中文输出。",
  },
  "zh-TW": {
    langName: "繁體中文",
    systemRole:
      "你是一位資深營運長（COO）、AI 工作流架構師與組織效能顧問。請根據下方 BOOM TEAM 採集的真實電腦活動遙測資料進行深度戰略診斷。請勿僅停留在「出勤與摸魚稽核」，更要站在 AI 時代企業主的視角，深入評估每位員工的【真實工作產出與有效性（Effectiveness）】、【每日工作規律與專注節奏】、【使用哪些軟體與網站完成了哪些專案與交付成果】，並重點識別【高頻重複性作業與跨軟體搬運循環】，提出可透過 AI 代理（AI Agents）、自動化流程或 SOP 提升 2–5 倍產能的具體方案。",
    contextHeader: "## 一、企業與標準工時／午休制度背景",
    scheduleLabel: "工時與午休核算規則",
    flexible24hLabel: "24 小時彈性自由工時模式（適合一人公司／彈性團隊，全天 24 小時活動均計入產出）",
    shiftWithBreakTpl: (s, e, bs, be, h) =>
      `標準工作時段 ${s}–${e}，其中 ${bs}–${be} 為固定午休／休息時段（午休期間的閒置或瀏覽不計入分心／閒置扣分，每日淨目標工時 ${h} 小時）`,
    shiftNoBreakTpl: (s, e, h) =>
      `標準連續工作時段 ${s}–${e}（每日淨目標工時 ${h} 小時，同時完整保留 24 小時原始軌跡）`,
    employeeSectionHeader: "## 二、員工日常工作流、工具→專案產出矩陣與重複性作業遙測資料",
    unclassifiedHeader: "## 三、尚未歸類的軟體與網站網域（請提供效率分類建議）",
    rubricHeader: "## 四、請依下列結構輸出深度營運分析與 AI 賦能方案（請全程使用繁體中文回答）",
    rubricPoints: [
      "1. **真實有效性與具體交付成果評估（Effectiveness & Output）**：結合具體視窗標題、文件名稱與造訪網址，還原每位員工實際推進了哪些專案、報表、程式碼或客戶交付物？區分「高價值核心產出」與「碎片化表面忙碌」。",
      "2. **每日工作規律與深度專注節奏**：剖析員工上午、午休前後、下午及班外加班的工作節奏、最長連續專注時段，以及每小時視窗切換頻率（上下文切換成本）。",
      "3. **重複性工作識別與 AI 自動化改造藍圖（核心重點）**：針對下方偵測到的【跨工具來回切換循環（A ↔ B）】與高頻重複微任務，指出哪些屬於人工複製貼上／重複查閱／例行作業，並給出可直接落地的 AI 提示詞模板、AI Agent、自動化腳本或 Zapier/n8n/SOP 改造方案。",
      "4. **工具鏈與造訪網站效能診斷**：評估員工職位角色與實際使用的軟體／網站是否高度契合？指出淨工作時段內（已排除午休）的流程瓶頸或分心損耗。",
      "5. **企業主可立即執行的管理與派工優化建議**：給予 3–5 條具體管理行動（工作重分配、深度專注時段保護、SOP 建立或 1-on-1 輔導重點）。",
      "6. **系統追蹤設定與網站／軟體標籤建議**：針對公司運作模式建議最佳工時與午休追蹤配置，並將上方「尚未歸類的軟體與網站」逐一建議設定為 高效(+1)、中性(0) 或 分心(-1)。",
    ],
    closingDirective:
      "重要要求：所有分析結論必須引用下方遙測資料中的真實軟體名稱、視窗標題、網址與時長佐證，務實直白、結構清晰，並全程使用繁體中文撰寫。",
  },
  es: {
    langName: "Español",
    systemRole:
      "Eres un Director de Operaciones (COO), Arquitecto de Flujos de Trabajo con IA y Estratega de Productividad. Analiza la telemetría verificada de BOOM TEAM para evaluar no solo eficiencia o distracciones, sino EFECTIVIDAD REAL, entregables creados, rutinas diarias y TAREAS REPETITIVAS automatizables con IA.",
    contextHeader: "## 1. Contexto de la Empresa y Horario Laboral",
    scheduleLabel: "Política de Horario",
    flexible24hLabel: "Modo Flexible 24/7 (Las 24 horas cuentan sin recorte de turno fijo)",
    shiftWithBreakTpl: (s, e, bs, be, h) =>
      `Turno estándar ${s}–${e} con pausa de almuerzo ${bs}–${be} excluida de penalizaciones de inactividad (${h}h netas objetivo)`,
    shiftNoBreakTpl: (s, e, h) => `Turno estándar ${s}–${e} (${h}h objetivo diario)`,
    employeeSectionHeader: "## 2. Telemetría de Flujo Diario, Herramientas -> Entregables y Patrones Repetitivos",
    unclassifiedHeader: "## 3. Aplicaciones y Dominios Sin Clasificar",
    rubricHeader: "## 4. Informe Estratégico Requerido (Responder íntegramente en Español)",
    rubricPoints: [
      "1. **Efectividad y Entregables Reales**: ¿Qué documentos, proyectos o resultados concretos produjo cada empleado según títulos de ventana y URLs?",
      "2. **Rutina Diaria y Ritmo de Enfoque Profundo**: Evalúa bloques de mañana/tarde, racha máxima de concentración y tasa de cambio de contexto por hora.",
      "3. **Trabajo Repetitivo y Plan de Automatización con IA**: Identifica bucles repetitivos (`Herramienta A <-> B`) y recomienda agentes de IA, prompts, plantillas o automatizaciones.",
      "4. **Diagnóstico de Herramientas y Fugas de Atención**: Evalúa alineación con su rol y fugas de tiempo en horario neto (excluyendo almuerzo).",
      "5. **Plan de Acción y Coaching para el Propietario**: 3–5 decisiones concretas de gestión y optimización de procesos.",
      "6. **Recomendación de Reglas de Seguimiento**: Sugiere clasificación (+1 Productivo, 0 Neutral, -1 Distracción) para los elementos sin clasificar.",
    ],
    closingDirective: "Cita aplicaciones, títulos, URLs y duraciones exactas y responde completamente en Español.",
  },
  fr: {
    langName: "Français",
    systemRole:
      "Vous êtes Directeur des Opérations (COO) et Architecte de Workflows IA. Analysez la télémétrie BOOM TEAM ci-dessous pour évaluer l'EFFICACITÉ RÉELLE, les livrables produits, la routine quotidienne et les TÂCHES RÉPÉTITIVES automatisables par l'IA.",
    contextHeader: "## 1. Contexte de l'Entreprise et Horaires de Travail",
    scheduleLabel: "Politique d'Horaires",
    flexible24hLabel: "Mode Flexible 24h/24 (Idéal solo / équipe asynchrone)",
    shiftWithBreakTpl: (s, e, bs, be, h) =>
      `Horaire standard ${s}–${e} avec pause déjeuner ${bs}–${be} exclue des pénalités d'inactivité (${h}h nettes/jour)`,
    shiftNoBreakTpl: (s, e, h) => `Horaire standard ${s}–${e} (${h}h/jour)`,
    employeeSectionHeader: "## 2. Flux de Travail, Matrice Outils -> Livrables et Boucles Répétitives",
    unclassifiedHeader: "## 3. Applications et Sites Non Classés",
    rubricHeader: "## 4. Plan d'Analyse Stratégique Attendu (Répondre entièrement en Français)",
    rubricPoints: [
      "1. **Efficacité et Livrables Concrets** : Quels projets, fichiers et résultats concrets ont été produits ?",
      "2. **Routine Quotidienne et Concentration Profonde** : Rythme matin/après-midi, plus longue session focus et fréquence de changement de contexte.",
      "3. **Tâches Répétitives et Automatisation IA** : Quelles boucles `Outil A <-> Outil B` peuvent être automatisées via agents IA, scripts ou SOP ?",
      "4. **Diagnostic des Outils et Pertes de Focus** : Adéquation outils/rôle et distractions hors pause déjeuner.",
      "5. **Recommandations Managériales Concrètes** : 3 à 5 actions immédiates pour le dirigeant.",
      "6. **Règles de Classification Recommandées** : Classez les outils non répertoriés en Productif (+1), Neutre (0) ou Distraction (-1).",
    ],
    closingDirective: "Citez les logiciels, titres de fenêtres, URLs et durées exacts et rédigez toute la réponse en Français.",
  },
  ja: {
    langName: "日本語",
    systemRole:
      "あなたは最高執行責任者（COO）兼 AI ワークフローアーキテクトです。以下の BOOM TEAM 実測テレメトリデータを分析し、単なる稼働時間やサボり検知にとどまらず、【実質的な成果・有効性（Effectiveness）】【日々の業務ルーティンと集中リズム】【使用ツールと成果物の対応】【AI エージェントや自動化で削減できる反復作業】を経営者視点で診断してください。",
    contextHeader: "## 1. 企業情報・勤務時間および昼休憩ルール",
    scheduleLabel: "勤務・休憩ポリシー",
    flexible24hLabel: "24時間フレキシブル計測モード（1人法人・裁量労働向け）",
    shiftWithBreakTpl: (s, e, bs, be, h) =>
      `標準勤務 ${s}–${e}（昼休憩 ${bs}–${be} はアイドル・非効率ペナルティから除外／純目標 ${h}時間）`,
    shiftNoBreakTpl: (s, e, h) => `標準勤務 ${s}–${e}（目標 ${h}時間）`,
    employeeSectionHeader: "## 2. 社員別ワークフロー・使用ツール→成果物・反復作業テレメトリ",
    unclassifiedHeader: "## 3. 未分類のアプリ・Webドメイン一覧",
    rubricHeader: "## 4. 出力してほしい戦略分析レポート構成（すべて日本語で回答してください）",
    rubricPoints: [
      "1. **実質的な成果・有効性（Effectiveness）の評価**：ウィンドウタイトルや訪問URLから、実際にどのプロジェクト・資料・業務成果を前進させたか評価してください。",
      "2. **1日の業務ルーティンとディープワーク分析**：午前・昼休憩前後・午後・時間外の集中リズム、最長連続集中時間、1時間あたりの画面切替回数を診断してください。",
      "3. **反復作業の特定と AI 自動化ブループリント**：検出されたツール間の往復ループ（`A <-> B`）や定型反復タスクを特定し、AIエージェント・プロンプト・RPA/スクリプトによる自動化案を提示してください。",
      "4. **ツール活用度と集中ロス診断**：役割に対するアプリ・Webサイト活用の妥当性と、純勤務時間内（昼休憩を除く）のボトルネックを指摘してください。",
      "5. **経営者向けマネジメント改善アクション（3〜5項目）**：業務配分、集中ブロック設定、SOP化、1on1指導の具体策を提案してください。",
      "6. **推奨トラッキング＆分類ルール**：未分類アプリ・ドメインを 生産的(+1)・中立(0)・非生産的(-1) に分類提案してください。",
    ],
    closingDirective: "具体的なアプリ名・ウィンドウタイトル・URL・時間を根拠として引用し、すべて日本語で分かりやすく回答してください。",
  },
  th: {
    langName: "ภาษาไทย",
    systemRole:
      "คุณคือประธานเจ้าหน้าที่ฝ่ายปฏิบัติการ (COO) และผู้เชี่ยวชาญด้านการออกแบบเวิร์กโฟลว์ AI วิเคราะห์ข้อมูลกิจกรรมคอมพิวเตอร์จาก BOOM TEAM ด้านล่าง เพื่อประเมินประสิทธิผลที่แท้จริง (Effectiveness) ผลงานที่สร้าง กิจวัตรการทำงาน และงานซ้ำซากที่สามารถใช้ AI ช่วยทำงานแทนได้",
    contextHeader: "## 1. บริบทบริษัทและตารางเวลาทำงาน/พักเที่ยง",
    scheduleLabel: "นโยบายเวลาทำงาน",
    flexible24hLabel: "โหมดยืดหยุ่น 24 ชั่วโมง (เหมาะสำหรับธุรกิจเดี่ยวหรือทีมยืดหยุ่น)",
    shiftWithBreakTpl: (s, e, bs, be, h) =>
      `เวลาทำงานมาตรฐาน ${s}–${e} โดยยกเว้นเวลาพักเที่ยง ${bs}–${be} จากการคิดเวลาว่าง/เสียสมาธิ (เป้าหมายสุทธิ ${h} ชม./วัน)`,
    shiftNoBreakTpl: (s, e, h) => `เวลาทำงานมาตรฐาน ${s}–${e} (เป้าหมาย ${h} ชม./วัน)`,
    employeeSectionHeader: "## 2. ข้อมูลเวิร์กโฟลว์ เครื่องมือ -> ผลงาน และรูปแบบงานซ้ำของพนักงาน",
    unclassifiedHeader: "## 3. แอปและเว็บไซต์ที่ยังไม่ได้จัดหมวดหมู่",
    rubricHeader: "## 4. โครงสร้างรายงานเชิงกลยุทธ์ที่ต้องการ (โปรดตอบเป็นภาษาไทยทั้งหมด)",
    rubricPoints: [
      "1. **การประเมินประสิทธิผลและผลงานจริง**: พนักงานสร้างผลงาน เอกสาร หรือความคืบหน้าโปรเจกต์ใดบ้างจากชื่อหน้าต่างและ URL",
      "2. **กิจวัตรประจำวันและจังหวะการโฟกัสเชิงลึก**: วิเคราะห์ช่วงเช้า/บ่าย ช่วงโฟกัสต่อเนื่องยาวนานที่สุด และอัตราการสลับหน้าจอต่อชั่วโมง",
      "3. **งานซ้ำซากและแผนการใช้ AI อัตโนมัติ**: ระบุงานสลับไปมาระหว่างโปรแกรม (`A <-> B`) และแนะนำการใช้ AI / ระบบอัตโนมัติช่วยลดเวลา",
      "4. **การวิเคราะห์การใช้เครื่องมือและจุดรั่วไหลของเวลา**: ประเมินความเหมาะสมของเครื่องมือกับตำแหน่งงาน (ไม่นับช่วงพักเที่ยง)",
      "5. **แผนการบริหารและโค้ชชิ่งสำหรับเจ้าของธุรกิจ**: ข้อเสนอแนะที่ทำได้จริง 3–5 ข้อ",
      "6. **คำแนะนำการตั้งค่าและจัดหมวดหมู่แอป/เว็บไซต์**: แนะนำคะแนน (+1 งาน, 0 ทั่วไป, -1 นอกงาน) สำหรับรายการที่ยังไม่จัดหมวดหมู่",
    ],
    closingDirective: "อ้างอิงชื่อโปรแกรม ชื่อหน้าต่าง URL และเวลาจริงจากข้อมูลด้านล่าง และตอบเป็นภาษาไทยทั้งหมด",
  },
  vi: {
    langName: "Tiếng Việt",
    systemRole:
      "Bạn là Giám đốc Vận hành (COO) và Kiến trúc sư Quy trình AI. Hãy phân tích dữ liệu hoạt động máy tính xác thực từ BOOM TEAM dưới đây để đánh giá HIỆU QUẢ THỰC TẾ (Effectiveness), đầu ra công việc cụ thể, thói quen làm việc hàng ngày và CÁC TÁC VỤ LẶP LẠI có thể tự động hóa bằng AI.",
    contextHeader: "## 1. Bối cảnh Doanh nghiệp & Khung giờ Làm việc / Nghỉ trưa",
    scheduleLabel: "Chính sách Giờ làm việc",
    flexible24hLabel: "Chế độ Linh hoạt 24/7 (Phù hợp công ty 1 người / nhóm linh hoạt)",
    shiftWithBreakTpl: (s, e, bs, be, h) =>
      `Giờ làm việc chuẩn ${s}–${e}, trừ giờ nghỉ trưa ${bs}–${be} khỏi cảnh báo nhàn rỗi/xao nhãng (mục tiêu ròng ${h}h/ngày)`,
    shiftNoBreakTpl: (s, e, h) => `Giờ làm việc chuẩn ${s}–${e} (mục tiêu ${h}h/ngày)`,
    employeeSectionHeader: "## 2. Dữ liệu Quy trình Làm việc, Ma trận Công cụ -> Đầu ra & Tác vụ Lặp lại",
    unclassifiedHeader: "## 3. Ứng dụng & Tên miền Chưa Phân loại",
    rubricHeader: "## 4. Cấu trúc Báo cáo Chiến lược Yêu cầu (Trả lời hoàn toàn bằng Tiếng Việt)",
    rubricPoints: [
      "1. **Đánh giá Hiệu quả Thực tế & Sản phẩm Đầu ra**: Nhân viên đã hoàn thành tài liệu, dự án hay đầu việc cụ thể nào dựa trên tiêu đề cửa sổ và URL?",
      "2. **Thói quen Hàng ngày & Nhịp độ Tập trung Sâu**: Phân tích nhịp làm việc sáng/chiều, chuỗi tập trung dài nhất và tần suất chuyển đổi cửa sổ mỗi giờ.",
      "3. **Nhận diện Việc Lặp lại & Lộ trình Tự động hóa AI**: Chỉ ra các vòng lặp chuyển đổi công cụ (`A <-> B`) và đề xuất AI Agent, prompt mẫu hoặc tự động hóa để tăng tốc 2–5 lần.",
      "4. **Chẩn đoán Công cụ & Thất thoát Tập trung**: Mức độ phù hợp giữa công cụ/website với vai trò và điểm nghẽn trong giờ làm việc ròng (đã trừ giờ nghỉ trưa).",
      "5. **Kế hoạch Quản lý & Huấn luyện Thực tế cho Chủ doanh nghiệp**: 3–5 hành động cụ thể.",
      "6. **Đề xuất Quy tắc Theo dõi & Phân loại**: Gợi ý gán nhãn (+1 Hiệu quả, 0 Trung tính, -1 Xao nhãng) cho các mục chưa phân loại.",
    ],
    closingDirective: "Trích dẫn chính xác tên phần mềm, tiêu đề cửa sổ, URL và thời lượng từ dữ liệu dưới đây, viết hoàn toàn bằng Tiếng Việt.",
  },
};

function toolKeyForInterval(iv: SanitizedInterval): string {
  const dom = iv.domain?.trim().toLowerCase();
  const proc = iv.processName?.trim().toLowerCase();
  if (dom) return `${proc || "browser"}:${dom}`;
  return proc || "system";
}

function readableToolName(iv: SanitizedInterval, rules: ReadonlyArray<AppRule>): string {
  const matched = matchAppRule(iv.processName, iv.domain, rules);
  if (matched) {
    return iv.domain ? `${matched.displayName} (${iv.domain})` : matched.displayName;
  }
  if (iv.domain && iv.processName) return `${iv.domain} [${iv.processName}]`;
  return iv.domain || iv.processName || "System";
}

export function buildAiWorkflowAnalysisPrompt(input: BuildAiWorkflowPromptInput): string {
  const pack = LOCALE_PACKS[input.lang] ?? LOCALE_PACKS.en;
  const schedule = input.schedule ?? null;
  const tz = resolveEffectiveTimeZone(schedule?.timezone);
  const rules = input.appRules ?? [];
  const projectMap = new Map((input.projects ?? []).map((p) => [p.id, p]));
  const taskMap = new Map((input.tasks ?? []).map((t) => [t.id, t]));
  const teamMap = new Map((input.teams ?? []).map((t) => [t.id, t.name]));

  const scopedMembers =
    input.targetEmployeeId && input.targetEmployeeId !== "ALL"
      ? input.members.filter((m) => m.id === input.targetEmployeeId)
      : [...input.members];

  const memberIds = new Set(scopedMembers.map((m) => m.id));
  const normalizedAll = normalizeEmployeeTimeline(input.intervals).filter(
    (iv) =>
      memberIds.has(iv.employeeId) &&
      isInDateRange(iv.startedAt, input.dateFrom, input.dateTo, tz)
  );

  const isWorkingHoursScope = schedule?.scope === "working_hours";
  const workStart = schedule?.workStart || "09:00";
  const workEnd = schedule?.workEnd || "18:00";
  const breakOn = Boolean(schedule?.breakEnabled);
  const breakStart = schedule?.breakStart || "12:00";
  const breakEnd = schedule?.breakEnd || "13:00";
  const netTargetHours = computeScheduledShiftHours(
    workStart,
    workEnd,
    breakOn,
    breakStart,
    breakEnd
  );

  const scheduleDesc = !isWorkingHoursScope
    ? pack.flexible24hLabel
    : breakOn
      ? pack.shiftWithBreakTpl(workStart, workEnd, breakStart, breakEnd, netTargetHours)
      : pack.shiftNoBreakTpl(workStart, workEnd, netTargetHours);

  const byEmp = new Map<string, SanitizedInterval[]>();
  for (const iv of normalizedAll) {
    const bucket = byEmp.get(iv.employeeId);
    if (bucket) bucket.push(iv);
    else byEmp.set(iv.employeeId, [iv]);
  }

  const lines: string[] = [];
  lines.push(pack.systemRole);
  lines.push("");
  lines.push(pack.contextHeader);
  lines.push(`- **Company / Workspace**: ${input.orgName}`);
  lines.push(
    `- **Analysis Date Window**: ${
      input.dateFrom === input.dateTo ? input.dateFrom : `${input.dateFrom} -> ${input.dateTo}`
    }`
  );
  lines.push(`- **Company Timezone**: ${tz || "Local Runtime Timezone"}`);
  lines.push(`- **${pack.scheduleLabel}**: ${scheduleDesc}`);
  lines.push(`- **Employees Analyzed**: ${scopedMembers.length}`);
  lines.push("");
  lines.push(pack.employeeSectionHeader);

  for (const member of scopedMembers) {
    const empAll = byEmp.get(member.id) ?? [];
    const teamName = teamMap.get(member.teamId) || member.teamId || "Core Team";
    lines.push("");
    lines.push(
      `### 👤 ${member.displayName} (\`${member.employeeCode || member.id}\`) — Role: \`${member.role}\` · Team: \`${teamName}\``
    );

    if (empAll.length === 0) {
      lines.push("- No tracked computer intervals recorded in this date window.");
      continue;
    }

    const part = partitionIntervalsByWorkSchedule(empAll, schedule);
    const evalIntervals = isWorkingHoursScope ? part.withinShift : part.all24h;
    const summary = summarizeIntervals(evalIntervals, { timezone: tz, scope: "all_24h" });
    const withinSec = part.withinShift.reduce((a, b) => a + b.durationSec, 0);
    const breakSec = part.duringBreak.reduce((a, b) => a + b.durationSec, 0);
    const outsideSec = part.outsideShift.reduce((a, b) => a + b.durationSec, 0);
    const all24Sec = withinSec + breakSec + outsideSec;

    const firstTs = empAll[0]!.startedAt;
    const lastTs = empAll.reduce((mx, iv) => Math.max(mx, iv.startedAt + iv.durationSec), 0);

    // Compute Deep-Focus Streaks, Context-Switch Frequency & Tool Ping-Pong Repetitive Loops
    let longestFocusSec = 0;
    let longestFocusLabel = "";
    let curFocusSec = 0;
    let curFocusLabel = "";
    let focusBlocksCount = 0;
    let totalFocusBlocksSec = 0;
    let contextSwitches = 0;
    let prevToolKey = "";
    let prevPrevToolKey = "";
    const pingPongCounts = new Map<string, { pairLabel: string; switches: number; approxSec: number }>();
    const microBurstCounts = new Map<string, { label: string; count: number; totalSec: number }>();

    // Routine Phases (Morning <12:00, Midday 12:00-13:30, Afternoon 13:30-18:00, Evening >=18:00)
    const phaseBuckets: Record<"morning" | "midday" | "afternoon" | "evening", { sec: number; apps: Map<string, number> }> = {
      morning: { sec: 0, apps: new Map() },
      midday: { sec: 0, apps: new Map() },
      afternoon: { sec: 0, apps: new Map() },
      evening: { sec: 0, apps: new Map() },
    };

    // Tool -> Concrete Deliverables / Window Titles / URLs / Project Matrix
    const toolMatrix = new Map<
      string,
      {
        toolLabel: string;
        category: string;
        score: number;
        totalSec: number;
        activeInputSec: number;
        sessions: number;
        projects: Set<string>;
        deliverables: Map<string, number>;
        urls: Set<string>;
      }
    >();

    for (const iv of empAll) {
      const hm = formatHm(iv.startedAt, tz);
      const [hhStr, mmStr] = hm.split(":");
      const minOfDay = (Number(hhStr) || 0) * 60 + (Number(mmStr) || 0);
      const phaseKey: "morning" | "midday" | "afternoon" | "evening" =
        minOfDay < 720
          ? "morning"
          : minOfDay < 810
            ? "midday"
            : minOfDay < 1080
              ? "afternoon"
              : "evening";

      if (iv.state !== "idle") {
        const tLabel = readableToolName(iv, rules);
        phaseBuckets[phaseKey].sec += iv.durationSec;
        phaseBuckets[phaseKey].apps.set(
          tLabel,
          (phaseBuckets[phaseKey].apps.get(tLabel) ?? 0) + iv.durationSec
        );
      }
    }

    for (const iv of evalIntervals) {
      if (iv.state === "idle") {
        if (curFocusSec > 0) {
          focusBlocksCount += 1;
          totalFocusBlocksSec += curFocusSec;
          if (curFocusSec > longestFocusSec) {
            longestFocusSec = curFocusSec;
            longestFocusLabel = curFocusLabel;
          }
          curFocusSec = 0;
        }
        continue;
      }

      const tKey = toolKeyForInterval(iv);
      const tLabel = readableToolName(iv, rules);
      const matchedRule = matchAppRule(iv.processName, iv.domain, rules);
      const category =
        iv.state === "meeting"
          ? "Meeting / Call"
          : matchedRule?.category || (iv.domain ? "Web Tool" : "Desktop App");

      if (iv.productivityScore >= 0 || iv.state === "meeting" || iv.state === "manual_approved") {
        if (curFocusSec === 0) {
          curFocusLabel = iv.windowTitle || tLabel;
        }
        curFocusSec += iv.durationSec;
      } else if (curFocusSec > 0) {
        focusBlocksCount += 1;
        totalFocusBlocksSec += curFocusSec;
        if (curFocusSec > longestFocusSec) {
          longestFocusSec = curFocusSec;
          longestFocusLabel = curFocusLabel;
        }
        curFocusSec = 0;
      }

      if (prevToolKey && prevToolKey !== tKey) {
        contextSwitches += 1;
        if (prevPrevToolKey === tKey) {
          const sortedPair = [prevToolKey, tKey].sort().join(" <-> ");
          const curPP = pingPongCounts.get(sortedPair) ?? {
            pairLabel: sortedPair,
            switches: 0,
            approxSec: 0,
          };
          curPP.switches += 1;
          curPP.approxSec += iv.durationSec;
          pingPongCounts.set(sortedPair, curPP);
        }
      }
      if (prevToolKey !== tKey) {
        prevPrevToolKey = prevToolKey;
        prevToolKey = tKey;
      }

      if (iv.durationSec <= 240) {
        const burstTitle = (iv.windowTitle || iv.domain || iv.processName || "").trim();
        if (burstTitle) {
          const bKey = burstTitle.toLowerCase().slice(0, 80);
          const curB = microBurstCounts.get(bKey) ?? { label: burstTitle.slice(0, 90), count: 0, totalSec: 0 };
          curB.count += 1;
          curB.totalSec += iv.durationSec;
          microBurstCounts.set(bKey, curB);
        }
      }

      const entry = toolMatrix.get(tKey) ?? {
        toolLabel: tLabel,
        category,
        score: iv.productivityScore,
        totalSec: 0,
        activeInputSec: 0,
        sessions: 0,
        projects: new Set<string>(),
        deliverables: new Map<string, number>(),
        urls: new Set<string>(),
      };
      entry.totalSec += iv.durationSec;
      if (iv.idleSec < 60 || iv.state === "meeting") {
        entry.activeInputSec += iv.durationSec;
      }
      entry.sessions += 1;
      if (iv.projectId) {
        const pObj = projectMap.get(iv.projectId);
        const tObj = iv.taskId ? taskMap.get(iv.taskId) : undefined;
        entry.projects.add(
          pObj ? `${pObj.name}${tObj ? ` / ${tObj.title}` : ""}` : iv.projectId
        );
      }
      const deliv = (iv.windowTitle || iv.fullUrl || "").trim();
      if (deliv) {
        const cleanDeliv = deliv.slice(0, 110);
        entry.deliverables.set(cleanDeliv, (entry.deliverables.get(cleanDeliv) ?? 0) + iv.durationSec);
      }
      if (iv.fullUrl) {
        entry.urls.add(iv.fullUrl.slice(0, 120));
      }
      toolMatrix.set(tKey, entry);
    }

    if (curFocusSec > 0) {
      focusBlocksCount += 1;
      totalFocusBlocksSec += curFocusSec;
      if (curFocusSec > longestFocusSec) {
        longestFocusSec = curFocusSec;
        longestFocusLabel = curFocusLabel;
      }
    }

    const activeHours = Math.max(0.25, summary.activeWorkedSec / 3600);
    const switchesPerHour = +(contextSwitches / activeHours).toFixed(1);
    const avgFocusBlockMin =
      focusBlocksCount > 0 ? Math.round(totalFocusBlocksSec / focusBlocksCount / 60) : 0;

    lines.push(
      `- **Time Accounting**: Evaluated Total **${formatHms(summary.totalTrackedSec)}** | Within Net Shift: **${formatShortHm(withinSec)}** | Lunch/Break Window: **${formatShortHm(breakSec)}** | After-Hours/Overtime: **${formatShortHm(outsideSec)}** | Full 24h Total: **${formatShortHm(all24Sec)}**`
    );
    lines.push(
      `- **Attendance & Focus KPIs**: Clock-In \`${formatHm(firstTs, tz)}\` -> Clock-Out \`${formatHm(lastTs, tz)}\` across **${summary.activeDaysCount}** day(s) | Focus Score: **${summary.productivityPct}%** | Active Keyboard/Mouse Input: **${summary.activeInputPct}%** | Productive: **${formatShortHm(summary.productiveSec + summary.manualSec)}** | Meetings: **${formatShortHm(summary.meetingSec)}** | Neutral: **${formatShortHm(summary.neutralSec)}** | Net-Shift Idle: **${formatShortHm(summary.idleSec)}** | Net-Shift Unproductive: **${formatShortHm(summary.unproductiveSec)}**`
    );
    lines.push(
      `- **Deep-Work & Context-Switching Rhythm**: Longest Focus Streak **${Math.round(longestFocusSec / 60)}m**${longestFocusLabel ? ` (on \`${longestFocusLabel.slice(0, 80)}\`)` : ""} | Avg Focus Block **${avgFocusBlockMin}m** | Context Switches: **${contextSwitches}** (**${switchesPerHour}/hr**)`
    );

    // Daily Routine Phases
    const phaseLabels: Array<["morning" | "midday" | "afternoon" | "evening", string]> = [
      ["morning", "Morning (00:00–12:00)"],
      ["midday", "Lunch / Midday (12:00–13:30)"],
      ["afternoon", "Afternoon (13:30–18:00)"],
      ["evening", "After-Hours / Evening (18:00–24:00)"],
    ];
    const phaseSummaries: string[] = [];
    for (const [pKey, pTitle] of phaseLabels) {
      const b = phaseBuckets[pKey];
      if (b.sec <= 0) continue;
      const topPhaseApps = Array.from(b.apps.entries())
        .sort((a, c) => c[1] - a[1])
        .slice(0, 2)
        .map(([name, s]) => `${name} (${formatShortHm(s)})`)
        .join(", ");
      phaseSummaries.push(`  - **${pTitle}**: ${formatShortHm(b.sec)} — ${topPhaseApps}`);
    }
    if (phaseSummaries.length > 0) {
      lines.push(`- **Daily Work Routine by Time of Day**:\n${phaseSummaries.join("\n")}`);
    }

    // Tool-to-Deliverables & Visited Sites Matrix
    const topTools = Array.from(toolMatrix.values())
      .sort((a, b) => b.totalSec - a.totalSec)
      .slice(0, 10);
    if (topTools.length > 0) {
      lines.push("- **Tools, Visited Websites & Concrete Deliverables Worked On**:");
      for (const t of topTools) {
        const share = safePct(t.totalSec, summary.activeWorkedSec || summary.totalTrackedSec);
        const inputRate = safePct(t.activeInputSec, t.totalSec);
        const scoreTag = t.score > 0 ? "+1 Productive" : t.score < 0 ? "-1 Unproductive" : "0 Neutral";
        const projStr = t.projects.size > 0 ? ` | Projects: ${Array.from(t.projects).join(", ")}` : "";
        const topDelivs = Array.from(t.deliverables.entries())
          .sort((a, b) => b[1] - a[1])
          .slice(0, 4)
          .map(([dName, dSec]) => `"${dName}" (${formatShortHm(dSec)})`)
          .join("; ");
        const sampleUrls = Array.from(t.urls).slice(0, 2).join(", ");
        lines.push(
          `  - **${t.toolLabel}** [${t.category} · ${scoreTag}] — **${formatShortHm(t.totalSec)}** (${share}% share, ${inputRate}% active input, ${t.sessions} sessions)${projStr}${
            topDelivs ? `\n    - *Documents / Window Titles*: ${topDelivs}` : ""
          }${sampleUrls ? `\n    - *Visited URLs*: ${sampleUrls}` : ""}`
        );
      }
    }

    // Repetitive Work & AI Automation Candidates
    const topPingPongs = Array.from(pingPongCounts.values())
      .filter((p) => p.switches >= 2)
      .sort((a, b) => b.switches - a.switches)
      .slice(0, 4);
    const topBursts = Array.from(microBurstCounts.values())
      .filter((b) => b.count >= 3)
      .sort((a, b) => b.count - a.count)
      .slice(0, 4);

    if (topPingPongs.length > 0 || topBursts.length > 0) {
      lines.push("- **Detected Repetitive Workflow Signals (AI Automation Candidates)**:");
      for (const pp of topPingPongs) {
        lines.push(
          `  - *Cross-Tool Ping-Pong Loop*: \`${pp.pairLabel}\` — **${pp.switches} back-and-forth switches** (~${formatShortHm(pp.approxSec)} in transition loop)`
        );
      }
      for (const mb of topBursts) {
        lines.push(
          `  - *Recurring Short-Burst Task*: "${mb.label}" — visited **${mb.count} separate times** (${formatShortHm(mb.totalSec)} total)`
        );
      }
    }

    // Chronological Activity Sample (up to 16 merged blocks on most recent active day)
    const latestDayIso = formatLocalDateIso(lastTs, tz);
    const latestDayIvs = empAll.filter((iv) => formatLocalDateIso(iv.startedAt, tz) === latestDayIso);
    if (latestDayIvs.length > 0) {
      const mergedFlow: Array<{ startHm: string; endHm: string; sec: number; desc: string }> = [];
      for (const iv of latestDayIvs) {
        const desc =
          iv.state === "idle"
            ? "Idle / Away from keyboard"
            : `${readableToolName(iv, rules)}${iv.windowTitle ? ` — "${iv.windowTitle.slice(0, 70)}"` : ""}`;
        const startHm = formatHm(iv.startedAt, tz);
        const endHm = formatHm(iv.startedAt + iv.durationSec, tz);
        const last = mergedFlow[mergedFlow.length - 1];
        if (last && last.desc === desc) {
          last.endHm = endHm;
          last.sec += iv.durationSec;
        } else {
          mergedFlow.push({ startHm, endHm, sec: iv.durationSec, desc });
        }
      }
      lines.push(`- **Chronological Workflow Sample (${latestDayIso})**:`);
      for (const blk of mergedFlow.slice(-16)) {
        lines.push(`  - \`${blk.startHm}–${blk.endHm}\` (${formatShortHm(blk.sec)}): ${blk.desc}`);
      }
    }
  }

  // Unclassified items section so external AI can recommend custom domain/app classification rules
  const unclassified = findUnclassifiedItems(normalizedAll, rules).slice(0, 15);
  if (unclassified.length > 0) {
    lines.push("");
    lines.push(pack.unclassifiedHeader);
    for (const u of unclassified) {
      lines.push(
        `- \`${u.identifier}\` (${u.kind}) — logged **${formatShortHm(u.totalSec)}** across ${u.intervalCount} intervals`
      );
    }
  }

  lines.push("");
  lines.push(pack.rubricHeader);
  for (const pt of pack.rubricPoints) {
    lines.push(pt);
  }
  lines.push("");
  lines.push(pack.closingDirective);

  return lines.join("\n");
}
