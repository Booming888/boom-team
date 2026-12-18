import { normalizeAppRulePattern, type AppRule, type ProductivityScore } from "./models.js";

type CatalogTuple = readonly [string, string, string, ProductivityScore];

// 200 real-world desktop applications and browser root domains pre-classified
// into Productive (1), Neutral (0), and Unproductive (-1).
const RAW_CATALOG: readonly CatalogTuple[] = [
  // Development & Engineering (Productive) - 35
  ["code.exe", "VS Code", "Development", 1],
  ["cursor.exe", "Cursor IDE", "Development", 1],
  ["windsurf.exe", "Windsurf IDE", "Development", 1],
  ["idea64.exe", "IntelliJ IDEA", "Development", 1],
  ["pycharm64.exe", "PyCharm", "Development", 1],
  ["webstorm64.exe", "WebStorm", "Development", 1],
  ["goland64.exe", "GoLand", "Development", 1],
  ["rustrover64.exe", "RustRover", "Development", 1],
  ["clion64.exe", "CLion", "Development", 1],
  ["devenv.exe", "Visual Studio", "Development", 1],
  ["xcode", "Xcode", "Development", 1],
  ["androidstudio", "Android Studio", "Development", 1],
  ["sublime_text.exe", "Sublime Text", "Development", 1],
  ["zed", "Zed Editor", "Development", 1],
  ["windowsterminal.exe", "Windows Terminal", "Development", 1],
  ["iterm2", "iTerm2", "Development", 1],
  ["warp.exe", "Warp Terminal", "Development", 1],
  ["powershell.exe", "PowerShell", "Development", 1],
  ["pwsh.exe", "PowerShell 7", "Development", 1],
  ["docker desktop.exe", "Docker Desktop", "Development", 1],
  ["postman.exe", "Postman", "Development", 1],
  ["insomnia.exe", "Insomnia", "Development", 1],
  ["dbeaver.exe", "DBeaver", "Development", 1],
  ["datagrip64.exe", "DataGrip", "Development", 1],
  ["pgadmin4.exe", "pgAdmin 4", "Development", 1],
  ["github.com", "GitHub", "Development", 1],
  ["gitlab.com", "GitLab", "Development", 1],
  ["bitbucket.org", "Bitbucket", "Development", 1],
  ["stackoverflow.com", "Stack Overflow", "Development", 1],
  ["npmjs.com", "npm Registry", "Development", 1],
  ["crates.io", "crates.io", "Development", 1],
  ["pypi.org", "PyPI", "Development", 1],
  ["vercel.com", "Vercel", "Development", 1],
  ["dash.cloudflare.com", "Cloudflare Dashboard", "Development", 1],
  ["console.aws.amazon.com", "AWS Console", "Development", 1],

  // Design, Product & Creative Tools (Productive) - 20
  ["figma.exe", "Figma Desktop", "Design", 1],
  ["figma.com", "Figma Web", "Design", 1],
  ["sketch", "Sketch", "Design", 1],
  ["photoshop.exe", "Adobe Photoshop", "Design", 1],
  ["illustrator.exe", "Adobe Illustrator", "Design", 1],
  ["afterfx.exe", "Adobe After Effects", "Design", 1],
  ["premierepro.exe", "Adobe Premiere Pro", "Design", 1],
  ["xd.exe", "Adobe XD", "Design", 1],
  ["blender.exe", "Blender", "Design", 1],
  ["canva.com", "Canva", "Design", 1],
  ["miro.com", "Miro", "Design", 1],
  ["whimsical.com", "Whimsical", "Design", 1],
  ["framer.com", "Framer", "Design", 1],
  ["webflow.com", "Webflow", "Design", 1],
  ["dribbble.com", "Dribbble", "Design", 1],
  ["behance.net", "Behance", "Design", 1],
  ["loom.com", "Loom", "Design", 1],
  ["draw.io", "draw.io", "Design", 1],
  ["lucid.app", "Lucidchart", "Design", 1],
  ["excalidraw.com", "Excalidraw", "Design", 1],

  // Office, Docs & Knowledge Base (Productive) - 25
  ["excel.exe", "Microsoft Excel", "Office & Docs", 1],
  ["winword.exe", "Microsoft Word", "Office & Docs", 1],
  ["powerpnt.exe", "Microsoft PowerPoint", "Office & Docs", 1],
  ["onenote.exe", "Microsoft OneNote", "Office & Docs", 1],
  ["wps.exe", "WPS Office", "Office & Docs", 1],
  ["et.exe", "WPS Spreadsheets", "Office & Docs", 1],
  ["acrobat.exe", "Adobe Acrobat", "Office & Docs", 1],
  ["notion.exe", "Notion Desktop", "Office & Docs", 1],
  ["notion.so", "Notion", "Office & Docs", 1],
  ["obsidian.exe", "Obsidian", "Office & Docs", 1],
  ["docs.google.com", "Google Docs", "Office & Docs", 1],
  ["sheets.google.com", "Google Sheets", "Office & Docs", 1],
  ["slides.google.com", "Google Slides", "Office & Docs", 1],
  ["drive.google.com", "Google Drive", "Office & Docs", 1],
  ["kdocs.cn", "WPS Cloud Docs", "Office & Docs", 1],
  ["airtable.com", "Airtable", "Office & Docs", 1],
  ["coda.io", "Coda", "Office & Docs", 1],
  ["confluence.atlassian.com", "Confluence", "Office & Docs", 1],
  ["atlassian.net", "Atlassian Jira", "Project Management", 1],
  ["linear.app", "Linear", "Project Management", 1],
  ["asana.com", "Asana", "Project Management", 1],
  ["trello.com", "Trello", "Project Management", 1],
  ["monday.com", "monday.com", "Project Management", 1],
  ["clickup.com", "ClickUp", "Project Management", 1],
  ["basecamp.com", "Basecamp", "Project Management", 1],

  // CRM, Sales, ERP & Finance (Productive) - 25
  ["salesforce.com", "Salesforce CRM", "Sales & CRM", 1],
  ["lightning.force.com", "Salesforce Lightning", "Sales & CRM", 1],
  ["hubspot.com", "HubSpot CRM", "Sales & CRM", 1],
  ["pipedrive.com", "Pipedrive", "Sales & CRM", 1],
  ["zoho.com", "Zoho CRM", "Sales & CRM", 1],
  ["zendesk.com", "Zendesk", "Support", 1],
  ["intercom.com", "Intercom", "Support", 1],
  ["freshdesk.com", "Freshdesk", "Support", 1],
  ["stripe.com", "Stripe Dashboard", "Finance", 1],
  ["quickbooks.intuit.com", "QuickBooks", "Finance", 1],
  ["xero.com", "Xero Accounting", "Finance", 1],
  ["netsuite.com", "Oracle NetSuite", "ERP", 1],
  ["sap.com", "SAP ERP", "ERP", 1],
  ["odoo.com", "Odoo ERP", "ERP", 1],
  ["joinf.com", "Foton Trade ERP", "ERP", 1],
  ["foton.com.cn", "Foton Portal", "ERP", 1],
  ["alibaba.com", "Alibaba Trade", "Sales & Sourcing", 1],
  ["1688.com", "1688 Sourcing", "Sales & Sourcing", 1],
  ["made-in-china.com", "Made-in-China", "Sales & Sourcing", 1],
  ["apollo.io", "Apollo.io", "Sales & CRM", 1],
  ["gong.io", "Gong", "Sales & CRM", 1],
  ["outreach.io", "Outreach", "Sales & CRM", 1],
  ["docusign.com", "DocuSign", "Operations", 1],
  ["pandadoc.com", "PandaDoc", "Operations", 1],
  ["calendly.com", "Calendly", "Operations", 1],

  // Work Communication & Conferencing (Productive) - 25
  ["slack.exe", "Slack Desktop", "Communication", 1],
  ["slack.com", "Slack Web", "Communication", 1],
  ["teams.exe", "Microsoft Teams", "Communication", 1],
  ["teams.microsoft.com", "Teams Web", "Communication", 1],
  ["zoom.exe", "Zoom Workplace", "Conferencing", 1],
  ["zoom.us", "Zoom Web", "Conferencing", 1],
  ["meet.google.com", "Google Meet", "Conferencing", 1],
  ["webex.com", "Cisco Webex", "Conferencing", 1],
  ["outlook.exe", "Microsoft Outlook", "Email", 1],
  ["foxmail.exe", "Foxmail", "Email", 1],
  ["thunderbird.exe", "Thunderbird", "Email", 1],
  ["mail.google.com", "Gmail", "Email", 1],
  ["calendar.google.com", "Google Calendar", "Operations", 1],
  ["outlook.office.com", "Outlook Web", "Email", 1],
  ["superhuman.com", "Superhuman", "Email", 1],
  ["wxwork.exe", "WeCom Desktop", "Communication", 1],
  ["work.weixin.qq.com", "WeCom Web", "Communication", 1],
  ["wechat.exe", "WeChat Desktop", "Communication", 1],
  ["web.wechat.com", "WeChat Web", "Communication", 1],
  ["dingtalk.exe", "DingTalk", "Communication", 1],
  ["feishu.exe", "Feishu / Lark", "Communication", 1],
  ["whatsapp.exe", "WhatsApp Business", "Communication", 1],
  ["web.whatsapp.com", "WhatsApp Web", "Communication", 1],
  ["line.exe", "LINE Desktop", "Communication", 1],
  ["linkedin.com", "LinkedIn", "Sales & CRM", 1],

  // AI Assistants & Analytics (Productive) - 10
  ["chatgpt.com", "ChatGPT", "AI Tools", 1],
  ["claude.ai", "Claude", "AI Tools", 1],
  ["gemini.google.com", "Google Gemini", "AI Tools", 1],
  ["perplexity.ai", "Perplexity", "AI Tools", 1],
  ["copilot.microsoft.com", "Microsoft Copilot", "AI Tools", 1],
  ["analytics.google.com", "Google Analytics", "Analytics", 1],
  ["mixpanel.com", "Mixpanel", "Analytics", 1],
  ["amplitude.com", "Amplitude", "Analytics", 1],
  ["tableau.com", "Tableau", "Analytics", 1],
  ["powerbi.microsoft.com", "Power BI", "Analytics", 1],

  // Browsers, Utilities & Search (Neutral) - 25
  ["chrome.exe", "Google Chrome", "Browser", 0],
  ["msedge.exe", "Microsoft Edge", "Browser", 0],
  ["firefox.exe", "Mozilla Firefox", "Browser", 0],
  ["brave.exe", "Brave Browser", "Browser", 0],
  ["arc.exe", "Arc Browser", "Browser", 0],
  ["safari", "Safari", "Browser", 0],
  ["opera.exe", "Opera", "Browser", 0],
  ["360se.exe", "360 Browser", "Browser", 0],
  ["qqbrowser.exe", "QQ Browser", "Browser", 0],
  ["google.com", "Google Search", "Search", 0],
  ["bing.com", "Bing Search", "Search", 0],
  ["duckduckgo.com", "DuckDuckGo", "Search", 0],
  ["baidu.com", "Baidu Search", "Search", 0],
  ["wikipedia.org", "Wikipedia", "Reference", 0],
  ["translate.google.com", "Google Translate", "Reference", 0],
  ["deepl.com", "DeepL Translator", "Reference", 0],
  ["1password.exe", "1Password", "Utilities", 0],
  ["bitwarden.exe", "Bitwarden", "Utilities", 0],
  ["dropbox.exe", "Dropbox Sync", "Utilities", 0],
  ["onedrive.exe", "OneDrive Sync", "Utilities", 0],
  ["explorer.exe", "Windows Explorer", "System Utilities", 0],
  ["finder", "macOS Finder", "System Utilities", 0],
  ["calculator.exe", "Calculator", "Utilities", 0],
  ["snippingtool.exe", "Snipping Tool", "Utilities", 0],
  ["spotify.exe", "Spotify Desktop", "Audio", 0],

  // Video, Social Media, Gaming & Shopping (Unproductive) - 35
  ["youtube.com", "YouTube", "Video Streaming", -1],
  ["youtu.be", "YouTube Shortlink", "Video Streaming", -1],
  ["netflix.com", "Netflix", "Video Streaming", -1],
  ["twitch.tv", "Twitch", "Video Streaming", -1],
  ["hulu.com", "Hulu", "Video Streaming", -1],
  ["disneyplus.com", "Disney+", "Video Streaming", -1],
  ["primevideo.com", "Prime Video", "Video Streaming", -1],
  ["bilibili.com", "Bilibili", "Video Streaming", -1],
  ["iqiyi.com", "iQIYI", "Video Streaming", -1],
  ["youku.com", "Youku", "Video Streaming", -1],
  ["v.qq.com", "Tencent Video", "Video Streaming", -1],
  ["douyin.com", "Douyin", "Short Video", -1],
  ["tiktok.com", "TikTok", "Short Video", -1],
  ["instagram.com", "Instagram", "Social Media", -1],
  ["facebook.com", "Facebook", "Social Media", -1],
  ["x.com", "X (Twitter)", "Social Media", -1],
  ["twitter.com", "Twitter", "Social Media", -1],
  ["reddit.com", "Reddit", "Social Media", -1],
  ["threads.net", "Threads", "Social Media", -1],
  ["pinterest.com", "Pinterest", "Social Media", -1],
  ["xiaohongshu.com", "Xiaohongshu", "Social Media", -1],
  ["weibo.com", "Weibo", "Social Media", -1],
  ["zhihu.com", "Zhihu", "Social Media", -1],
  ["vlc.exe", "VLC Media Player", "Media Player", -1],
  ["potplayermini64.exe", "PotPlayer", "Media Player", -1],
  ["steam.exe", "Steam", "Gaming", -1],
  ["epicgameslauncher.exe", "Epic Games", "Gaming", -1],
  ["discord.com", "Discord Web", "Chat & Gaming", -1],
  ["store.steampowered.com", "Steam Store", "Gaming", -1],
  ["roblox.com", "Roblox", "Gaming", -1],
  ["amazon.com", "Amazon Shopping", "Shopping", -1],
  ["ebay.com", "eBay", "Shopping", -1],
  ["taobao.com", "Taobao", "Shopping", -1],
  ["jd.com", "JD.com", "Shopping", -1],
  ["shein.com", "SHEIN", "Shopping", -1],
];

export const DEFAULT_APP_CATALOG: AppRule[] = RAW_CATALOG.map(
  ([pattern, displayName, category, productivityScore]) => ({
    pattern,
    displayName,
    category,
    productivityScore,
  })
);

export function classifyByCatalog(
  processName: string | null,
  domain: string | null,
  customRules: AppRule[] = DEFAULT_APP_CATALOG
): { displayName: string; category: string; productivityScore: ProductivityScore } {
  const dom = (domain || "").trim().toLowerCase();
  const proc = (processName || "").trim().toLowerCase();

  if (dom) {
    const exactDom = customRules.find((r) => dom === r.pattern.toLowerCase());
    if (exactDom) return exactDom;
    const suffixDom = customRules.find((r) =>
      dom.endsWith("." + r.pattern.toLowerCase())
    );
    if (suffixDom) return suffixDom;
  }

  if (proc) {
    const exactProc = customRules.find((r) => proc === r.pattern.toLowerCase());
    if (exactProc) return exactProc;
    const subProc = customRules.find((r) => proc.includes(r.pattern.toLowerCase()));
    if (subProc) return subProc;
  }

  return {
    displayName: dom || processName || "Unknown",
    category: dom ? "Web Browsing" : "Other Applications",
    productivityScore: 0,
  };
}

const DEFAULT_CATALOG_MAP: ReadonlyMap<string, AppRule> = new Map(
  DEFAULT_APP_CATALOG.map((r) => [r.pattern.trim().toLowerCase(), r])
);

export function isCustomOrModifiedAppRule(rule: AppRule): boolean {
  const key = normalizeAppRulePattern(rule.pattern);
  const def = DEFAULT_CATALOG_MAP.get(key);
  if (!def) return true;
  return (
    def.productivityScore !== rule.productivityScore ||
    def.category !== rule.category ||
    def.displayName !== rule.displayName
  );
}

/**
 * Indestructible merge across deployments & updates:
 * 1. Starts from all owner-saved remote rules (`remoteRules`), normalized by pattern.
 * 2. Overlays any locally journaled owner custom/modified rules (`localCustomOverrides`) so even offline edits are never lost.
 * 3. Appends any newly shipped `DEFAULT_APP_CATALOG` entries from newer software versions that the owner has neither customized nor explicitly deleted.
 * 4. Places custom/modified owner rules first so custom domain/wildcard rules always win precedence.
 */
export function mergeAppRulesPreservingCustom(
  remoteRules: ReadonlyArray<AppRule>,
  localCustomOverrides: ReadonlyArray<AppRule> = [],
  deletedPatterns: ReadonlyArray<string> = [],
  defaultCatalog: ReadonlyArray<AppRule> = DEFAULT_APP_CATALOG
): AppRule[] {
  const deletedSet = new Set(
    deletedPatterns.map((p) => normalizeAppRulePattern(p)).filter(Boolean)
  );
  const byPattern = new Map<string, AppRule>();
  const customPriorityKeys: string[] = [];

  // 1. Local owner journal overrides take highest precedence
  for (const r of localCustomOverrides) {
    const pat = normalizeAppRulePattern(r.pattern);
    if (!pat || deletedSet.has(pat)) continue;
    if (!byPattern.has(pat)) {
      byPattern.set(pat, { ...r, pattern: pat });
      customPriorityKeys.push(pat);
    }
  }

  // 2. Remote saved org rules (includes owner customizations persisted in Cloud KV)
  const regularKeys: string[] = [];
  for (const r of remoteRules) {
    const pat = normalizeAppRulePattern(r.pattern);
    if (!pat || deletedSet.has(pat) || byPattern.has(pat)) continue;
    const normalizedRule: AppRule = { ...r, pattern: pat };
    byPattern.set(pat, normalizedRule);
    if (isCustomOrModifiedAppRule(normalizedRule)) {
      customPriorityKeys.push(pat);
    } else {
      regularKeys.push(pat);
    }
  }

  // 3. Any new built-in rules added to DEFAULT_APP_CATALOG in newer app releases
  for (const def of defaultCatalog) {
    const pat = normalizeAppRulePattern(def.pattern);
    if (!pat || deletedSet.has(pat) || byPattern.has(pat)) continue;
    byPattern.set(pat, { ...def, pattern: pat });
    regularKeys.push(pat);
  }

  const ordered: AppRule[] = [];
  for (const k of customPriorityKeys) {
    const item = byPattern.get(k);
    if (item) ordered.push(item);
  }
  for (const k of regularKeys) {
    const item = byPattern.get(k);
    if (item) ordered.push(item);
  }
  return ordered;
}
