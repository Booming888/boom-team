import { AppLang } from "./i18n";

export type GlossaryLocalizedMap = {
  en: string;
  "zh-CN": string;
  "zh-TW": string;
  es?: string;
  fr?: string;
  ja?: string;
  th?: string;
  vi?: string;
};

export interface GlossaryEntry {
  id: string;
  category: "metrics" | "charts" | "setup" | "licensing";
  title: GlossaryLocalizedMap;
  summary: GlossaryLocalizedMap;
  howItWorks: GlossaryLocalizedMap;
}

export function getGlossaryText(map: GlossaryLocalizedMap, lang: AppLang): string {
  return map[lang] ?? map.en;
}

export const GLOSSARY_ENTRIES: GlossaryEntry[] = [
  {
    id: "active_now",
    category: "metrics",
    title: {
      en: "Active Now",
      "zh-CN": "正在工作人数",
      "zh-TW": "正在工作人數",
    },
    summary: {
      en: "Employees whose mouse or keyboard moved recently within the idle limit.",
      "zh-CN": "鼠标或键盘处于活跃状态、未超出空闲阈值的在线员工人数。",
      "zh-TW": "滑鼠或鍵盤處於活躍狀態、未超出閒置閾值的在線員工數。",
    },
    howItWorks: {
      en: "Checked every 5 seconds via OS hardware input timers (no keystrokes are recorded). Grouped into 1-minute logs.",
      "zh-CN": "每 5 秒检测一次系统键鼠无操作时间（绝不记录按键内容），按每分钟合并统计。",
      "zh-TW": "每 5 秒檢測一次系統鍵鼠無操作時間（絕不記錄按鍵內容），按每分鐘合併統計。",
    },
  },
  {
    id: "in_meeting",
    category: "metrics",
    title: {
      en: "In Meeting (Smart Call Detection)",
      "zh-CN": "会议中（通话自动识别）",
      "zh-TW": "會議中（通話自動識別）",
    },
    summary: {
      en: "Employees on Zoom, Google Meet, Teams, WeCom, Feishu, or active mic/audio calls.",
      "zh-CN": "正在使用 Zoom、Teams、Google Meet、企业微信、飞书/钉钉或占用麦克风通话的员工。",
      "zh-TW": "正在使用 Zoom、Teams、Google Meet、企業微信、飛書或佔用麥克風通話的員工。",
    },
    howItWorks: {
      en: "Even when the mouse sits still during a video call, active mic/speaker sessions prevent false Idle flags and count toward Productive work.",
      "zh-CN": "即使开会观看演示时鼠标未移动，只要检测到活跃语音会话或会议软件，系统会自动记为有效工作而非摸鱼/空闲。",
      "zh-TW": "即使開會觀看簡報時滑鼠未移動，只要偵測到活躍語音會話或會議軟件，系統會自動記為有效工作而非閒置。",
    },
  },
  {
    id: "idle",
    category: "metrics",
    title: {
      en: "Idle Time",
      "zh-CN": "空闲 / 无操作时间",
      "zh-TW": "閒置 / 無操作時間",
    },
    summary: {
      en: "No mouse or keyboard movement beyond your configured threshold (default 5 minutes) and no active meeting audio.",
      "zh-CN": "键鼠无任何操作超过设定时长（默认 5 分钟）且无语音会议在进行。",
      "zh-TW": "鍵鼠無任何操作超過設定時長（預設 5 分鐘）且無語音會議進行。",
    },
    howItWorks: {
      en: "Shown in Amber (#F59E0B) on timelines. Screen-lock or PC sleep stops tracking immediately as Offline.",
      "zh-CN": "在时间轴显示为琥珀黄色。若电脑锁屏或休眠，状态会立刻转为离线不再累计。",
      "zh-TW": "在時間軸顯示為琥珀黃色。若電腦鎖屏或休眠，狀態會立刻轉為離線不再累計。",
    },
  },
  {
    id: "unproductive",
    category: "metrics",
    title: {
      en: "Unproductive Time",
      "zh-CN": "分心 / 低效软件与网站",
      "zh-TW": "分心 / 無效軟件與網站",
    },
    summary: {
      en: "Time spent in apps or websites labeled -1 (such as YouTube entertainment, gaming, shopping, or social feeds).",
      "zh-CN": "打开被标记为「分心 (-1)」软件或网页的时间（如娱乐视频、游戏、购物等）。",
      "zh-TW": "開啟被標記為「分心 (-1)」軟件或網頁的時間（如娛樂影片、遊戲、購物等）。",
    },
    howItWorks: {
      en: "You control every app/website label in Settings & Rules, or classify unknown items in batches using the built-in AI assistant.",
      "zh-CN": "您可以在「设置与分类规则」随时新增/修改标签，也可一键导出未分类项让 AI 批量分类。",
      "zh-TW": "您可在「設定與分類規則」隨時新增或修改標籤，也可一鍵匯出未分類項目交由 AI 批次分類。",
    },
  },
  {
    id: "neutral",
    category: "metrics",
    title: {
      en: "Neutral / Unclassified",
      "zh-CN": "中立 / 尚未分类",
      "zh-TW": "中立 / 尚未分類",
    },
    summary: {
      en: "System tools, utility apps, or newly seen websites/apps that do not yet have a Productive or Unproductive rule.",
      "zh-CN": "系统常用工具，或团队首次访问、暂未分配高效/分心标签的软件与网站。",
      "zh-TW": "系統常用工具，或團隊首次造訪、尚未設定高效或分心標籤的軟件與網站。",
    },
    howItWorks: {
      en: "Open Settings & Rules -> Unclassified Discovery to copy new domains/apps to AI and auto-classify them retroactively.",
      "zh-CN": "可在「设置 -> 未分类发现」中把新增网站/软件复制给 AI 自动分类，并回溯更新历史记录。",
      "zh-TW": "可在「設定 -> 未分類發現」將新網站/軟件複製給 AI 自動分類，並自動更新所有歷史紀錄。",
    },
  },
  {
    id: "productive_pct",
    category: "metrics",
    title: {
      en: "Team Productive %",
      "zh-CN": "团队高效占比 (%)",
      "zh-TW": "團隊高效佔比 (%)",
    },
    summary: {
      en: "Share of tracked hours spent in Productive (+1) apps/websites, active Meetings, or Manager-Approved Manual time.",
      "zh-CN": "在已记录的总工作时长中，「高效 (+1)」「会议」「已审批外勤」合计占用的百分比。",
      "zh-TW": "在已記錄的總時長中，「高效 (+1)」「會議」「已審核外勤」合計佔比的百分比。",
    },
    howItWorks: {
      en: "Formula: (Productive + Meeting + Manual Approved) / Total Tracked Hours * 100%.",
      "zh-CN": "计算公式：(高效专注时长 + 会议时长 + 审批外勤) / 总追踪时长 × 100%。",
      "zh-TW": "計算公式：(高效專注時長 + 會議時長 + 審核外勤) / 總追蹤時長 × 100%。",
    },
  },
  {
    id: "procrastination_alert",
    category: "metrics",
    title: {
      en: "Procrastination & Distraction Alerts",
      "zh-CN": "摸鱼与分心预警",
      "zh-TW": "摸魚與分心預警",
    },
    summary: {
      en: "Automatically highlights employees with unusually high distraction (-1) or idle duration today, showing exact software/domain proof.",
      "zh-CN": "自动识别当日「分心 (-1) + 空闲」过高的员工，并列出具体打开的网站域名与耗时作为依据。",
      "zh-TW": "自動識別當日「分心 (-1) + 閒置」過高的員工，並列出具體網站網域與耗時作為客觀依據。",
    },
    howItWorks: {
      en: "High Alert triggers at >= 45 min unproductive/idle or >= 40% share; Medium Watch triggers at >= 20 min or >= 25% share.",
      "zh-CN": "高风险预警：分心+空闲 ≥ 45 分钟或占比 ≥ 40%；中度关注：≥ 20 分钟或占比 ≥ 25%。",
      "zh-TW": "高風險預警：分心+閒置 ≥ 45 分鐘或佔比 ≥ 40%；中度關注：≥ 20 分鐘或佔比 ≥ 25%。",
    },
  },
  {
    id: "timeline_24h",
    category: "charts",
    title: {
      en: "How to Read the 24-Hour Timeline",
      "zh-CN": "如何看懂 24 小时工作轨迹图",
      "zh-TW": "如何看懂 24 小時工作軌跡圖",
    },
    summary: {
      en: "Each horizontal row is one employee across 00:00 to 24:00. Colors show work type minute by minute.",
      "zh-CN": "每一横行代表一位员工从 00:00 到 24:00 的全天电脑使用轨迹，不同颜色代表工作性质。",
      "zh-TW": "每一橫列代表一位員工從 00:00 到 24:00 的全天使用軌跡，不同顏色代表工作狀態。",
    },
    howItWorks: {
      en: "Green = Productive, Sky Blue = Meeting, Purple = Approved Offline, Gray = Neutral, Amber = Idle, Red = Unproductive. Hover any bar for exact app & website.",
      "zh-CN": "绿=高效专注，蓝=会议通话，紫=批准外勤，灰=中立未分类，黄=键鼠空闲，红=娱乐分心。鼠标悬停即可看具体应用和域名。",
      "zh-TW": "綠=高效專注，藍=會議通話，紫=核准外勤，灰=中立未分類，黃=鍵鼠閒置，紅=娛樂分心。滑鼠移上即可看具體應用和網址。",
    },
  },
  {
    id: "rules_ai",
    category: "setup",
    title: {
      en: "Rule Matrix & AI Auto-Classification",
      "zh-CN": "软件分类库与 AI 自动识别",
      "zh-TW": "軟件分類庫與 AI 自動識別",
    },
    summary: {
      en: "Starts with 200 built-in work/distraction rules. Newly discovered employee apps/websites appear automatically for 1-click AI batch classification.",
      "zh-CN": "内置 200 条常用规则；员工电脑出现新软件或网站时会自动汇总，您可一键复制给 AI 批量生成分类再导入。",
      "zh-TW": "內建 200 條常用規則；員工電腦出現新軟件或網站時會自動匯總，您可一鍵複製給 AI 批次生成分類再匯入。",
    },
    howItWorks: {
      en: "Every rule update bumps Rules Version (v2, v3...), syncs to online computers, and re-calculates past dashboard scores automatically.",
      "zh-CN": "每次新增/导入分类都会自动升级规则版本号并同步至电脑端，同时自动重算历史统计结果。",
      "zh-TW": "每次新增或匯入分類都會自動升級規則版本號並同步至電腦端，同時自動重算歷史統計結果。",
    },
  },
  {
    id: "company_employee_id",
    category: "setup",
    title: {
      en: "Company Account ID & Employee ID",
      "zh-CN": "公司账号 ID 与员工编号",
      "zh-TW": "公司帳號 ID 與員工編號",
    },
    summary: {
      en: "Employees do NOT need company email addresses to connect their computer — they just enter your Company ID and their assigned Employee ID.",
      "zh-CN": "员工无需企业邮箱也能绑定电脑！只需输入老板设置的「公司 ID」和「员工编号（如 EMP-001）」。",
      "zh-TW": "員工無需企業信箱也能綁定電腦！只需輸入老闆設定的「公司 ID」和「員工編號（如 EMP-001）」。",
    },
    howItWorks: {
      en: "Create employees in Team & Employees, assign IDs like EMP-001, and share the installer + IDs or 1-click link.",
      "zh-CN": "在「团队与员工」页面设置好员工编号后，把安装包和两个编号发给员工即可完成配对。",
      "zh-TW": "在「團隊與員工」頁面設定好員工編號後，把安裝檔與兩個編號發給員工即可完成配對。",
    },
  },
  {
    id: "license_key",
    category: "licensing",
    title: {
      en: "Subscription License Key (金鑰ID)",
      "zh-CN": "订阅授权密钥 (金鑰ID)",
      "zh-TW": "訂閱授權金鑰 (金鑰ID)",
    },
    summary: {
      en: "All features are currently Free. When paid plans launch on Gumroad, enter your Gumroad key (金鑰ID) in Team & Employees.",
      "zh-CN": "当前阶段所有功能完全免费开放。后续开通 Gumroad 付费订阅时，在「团队与账号」输入购买的金鑰ID 即可激活。",
      "zh-TW": "目前階段所有功能完全免費開放。日後開通 Gumroad 付費訂閱時，於「團隊與帳號」輸入購買的金鑰ID 即可啟用。",
    },
    howItWorks: {
      en: "Keys follow formats like BOOM-XXXX-XXXX-XXXX or Gumroad purchase license strings.",
      "zh-CN": "密钥格式如 BOOM-XXXX-XXXX-XXXX 或 Gumroad 订单发出的标准授权码。",
      "zh-TW": "金鑰格式如 BOOM-XXXX-XXXX-XXXX 或 Gumroad 訂單發出的標準授權碼。",
    },
  },
];

export function findGlossaryEntry(id: string): GlossaryEntry | undefined {
  return GLOSSARY_ENTRIES.find((g) => g.id === id);
}
