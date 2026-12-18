"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Bot,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Cpu,
  Download,
  Eraser,
  HardDriveDownload,
  Loader2,
  Send,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  Users,
  X,
  Zap,
} from "lucide-react";
import {
  AiSummaryHorizon,
  buildWorkspaceAiDigest,
  detectAiPromptIntent,
  formatShortHm,
} from "@/lib/db";
import { useI18n } from "@/lib/i18n";
import {
  ChatTurnHistoryItem,
  DEFAULT_OLLAMA_BASE_URL,
  DEFAULT_WEBLLM_MODEL_ID,
  FREE_OPEN_SOURCE_WEBLLM_MODELS,
  LocalAiRuntimeMode,
  WebGpuSupportInfo,
  checkWebLlmModelCached,
  clearWebLlmModelCache,
  getLoadedWebLlmModelId,
  interruptWebLlmGeneration,
  loadWebLlmModel,
  probeOllamaModels,
  probeWebGpuSupport,
  runLocalAiChatTurn,
  unloadWebLlmModel,
} from "@/lib/localAiEngine";
import { useTelemetryData } from "@/lib/useTelemetryData";
import { useWorkspace } from "@/lib/workspaceContext";
import { useToast } from "./ToastProvider";

interface StoredChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: number;
  horizon?: AiSummaryHorizon;
  windowRange?: string;
  engineLabel?: string;
  elapsedMs?: number;
  tokensPerSec?: number | null;
}

interface PersistedAiPrefs {
  mode: LocalAiRuntimeMode;
  webllmModelId: string;
  ollamaBaseUrl: string;
  ollamaModelName: string;
  horizon: AiSummaryHorizon;
}

const AI_PREFS_STORAGE_KEY = "boomteam_local_ai_prefs_v1";
const AI_HISTORY_STORAGE_KEY = "boomteam_local_ai_chat_v1";

/**
 * Safe pure-React inline Markdown tokenizer (**bold**, *italic*, `code`)
 * avoiding dangerouslySetInnerHTML 100%.
 */
function renderInlineMarkdown(text: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*\n]+\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null = pattern.exec(text);
  let keySeq = 0;

  while (match !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    keySeq += 1;
    if (token.startsWith("**") && token.endsWith("**")) {
      nodes.push(
        <strong key={`b-${keySeq}`} className="font-bold text-[#09090B]">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith("`") && token.endsWith("`")) {
      nodes.push(
        <code
          key={`c-${keySeq}`}
          className="px-1.5 py-0.5 rounded bg-zinc-100 border border-zinc-200 font-mono text-[11px] text-[#09090B] tabular-nums"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith("*") && token.endsWith("*")) {
      nodes.push(
        <em key={`i-${keySeq}`} className="italic text-zinc-600">
          {token.slice(1, -1)}
        </em>
      );
    } else {
      nodes.push(token);
    }
    lastIndex = match.index + token.length;
    match = pattern.exec(text);
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

/**
 * Safe pure-React block Markdown renderer for headings, callouts, and nested lists.
 */
function SafeMarkdownContent({ markdown }: { markdown: string }) {
  const lines = markdown.split(/\r?\n/);
  const blocks: React.ReactNode[] = [];
  let listItems: Array<{ main: string; sublines: string[] }> = [];
  let blockKey = 0;

  const flushList = () => {
    if (listItems.length === 0) return;
    blockKey += 1;
    const currentItems = listItems;
    listItems = [];
    blocks.push(
      <ul key={`ul-${blockKey}`} className="space-y-1.5 pl-4 list-disc marker:text-[#FF6600]">
        {currentItems.map((item, idx) => (
          <li key={`li-${idx}`} className="text-xs leading-relaxed text-zinc-800 tabular-nums">
            <div>{renderInlineMarkdown(item.main)}</div>
            {item.sublines.map((sub, sIdx) => (
              <div key={`sub-${sIdx}`} className="mt-0.5 text-[11px] text-zinc-600">
                {renderInlineMarkdown(sub)}
              </div>
            ))}
          </li>
        ))}
      </ul>
    );
  };

  for (const rawLine of lines) {
    const trimmedRight = rawLine.replace(/\s+$/, "");
    const trimmed = trimmedRight.trim();

    if (!trimmed) {
      flushList();
      continue;
    }

    if (/^#{1,4}\s+/.test(trimmed)) {
      flushList();
      blockKey += 1;
      const headingText = trimmed.replace(/^#{1,4}\s+/, "");
      blocks.push(
        <h4
          key={`h-${blockKey}`}
          className="text-xs font-extrabold text-[#09090B] pt-1.5 pb-0.5 border-b border-zinc-100 flex items-center gap-1.5"
        >
          <span className="w-1.5 h-1.5 rounded-full bg-[#FF6600] shrink-0" />
          <span>{renderInlineMarkdown(headingText)}</span>
        </h4>
      );
      continue;
    }

    if (trimmed.startsWith("> ")) {
      flushList();
      blockKey += 1;
      blocks.push(
        <div
          key={`q-${blockKey}`}
          className="px-3 py-2 rounded-lg bg-[#FFF3EB] border border-[#FFD5B8] text-[11px] text-[#9A3412] leading-relaxed tabular-nums"
        >
          {renderInlineMarkdown(trimmed.slice(2))}
        </div>
      );
      continue;
    }

    const bulletMatch = /^([-*•]|\d+\.)\s+(.*)$/.exec(trimmed);
    if (bulletMatch) {
      listItems.push({ main: bulletMatch[2], sublines: [] });
      continue;
    }

    if (/^\s{2,}\S/.test(trimmedRight) && listItems.length > 0) {
      listItems[listItems.length - 1].sublines.push(trimmed);
      continue;
    }

    flushList();
    blockKey += 1;
    blocks.push(
      <p key={`p-${blockKey}`} className="text-xs leading-relaxed text-zinc-800 tabular-nums">
        {renderInlineMarkdown(trimmed)}
      </p>
    );
  }

  flushList();
  return <div className="space-y-2.5">{blocks}</div>;
}

export function AiSummaryChatbot() {
  const { lang, tx } = useI18n();
  const { pushToast } = useToast();
  const {
    session,
    scopedMembers,
    livePeers,
    simulatorActive,
    analyticsUnlocked,
    selectedDate,
    dateFrom,
    dateTo,
    selectedEmployeeId,
    workSchedule,
    aiChatOpen,
    aiQuickRequest,
    setAiChatOpen,
    openAiSummaryChat,
  } = useWorkspace();

  const { intervals, projects, tasks, manualRequests, appRules } = useTelemetryData();

  const [mode, setMode] = useState<LocalAiRuntimeMode>("webllm");
  const [webllmModelId, setWebllmModelId] = useState<string>(DEFAULT_WEBLLM_MODEL_ID);
  const [ollamaBaseUrl, setOllamaBaseUrl] = useState<string>(DEFAULT_OLLAMA_BASE_URL);
  const [ollamaModelName, setOllamaModelName] = useState<string>("llama3.2");
  const [ollamaModels, setOllamaModels] = useState<string[]>([]);
  const [ollamaProbing, setOllamaProbing] = useState<boolean>(false);

  const [horizon, setHorizon] = useState<AiSummaryHorizon>("daily");
  const [focusEmpId, setFocusEmpId] = useState<string>("ALL");
  const [enginePanelOpen, setEnginePanelOpen] = useState<boolean>(false);

  const [gpuInfo, setGpuInfo] = useState<WebGpuSupportInfo | null>(null);
  const [modelCached, setModelCached] = useState<boolean>(false);
  const [loadedModel, setLoadedModel] = useState<string | null>(null);
  const [modelLoading, setModelLoading] = useState<boolean>(false);
  const [loadProgressPct, setLoadProgressPct] = useState<number>(0);
  const [loadProgressText, setLoadProgressText] = useState<string>("");

  const [messages, setMessages] = useState<StoredChatMessage[]>([]);
  const [inputPrompt, setInputPrompt] = useState<string>("");
  const [generating, setGenerating] = useState<boolean>(false);
  const [streamingText, setStreamingText] = useState<string>("");
  const [copiedMsgId, setCopiedMsgId] = useState<string>("");

  const abortRef = useRef<AbortController | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const handledRequestIdRef = useRef<number>(0);

  // Sync default employee scope when dashboard employee filter changes
  useEffect(() => {
    setFocusEmpId(selectedEmployeeId || "ALL");
  }, [selectedEmployeeId]);

  // Hydrate persisted preferences & local-only chat history (zero cloud storage)
  useEffect(() => {
    try {
      const savedPrefs = localStorage.getItem(AI_PREFS_STORAGE_KEY);
      if (savedPrefs) {
        const p = JSON.parse(savedPrefs) as Partial<PersistedAiPrefs>;
        if (p.mode === "webllm" || p.mode === "ollama" || p.mode === "instant") {
          setMode(p.mode);
        }
        if (
          typeof p.webllmModelId === "string" &&
          FREE_OPEN_SOURCE_WEBLLM_MODELS.some((m) => m.id === p.webllmModelId)
        ) {
          setWebllmModelId(p.webllmModelId);
        }
        if (typeof p.ollamaBaseUrl === "string" && p.ollamaBaseUrl.trim()) {
          setOllamaBaseUrl(p.ollamaBaseUrl.trim());
        }
        if (typeof p.ollamaModelName === "string" && p.ollamaModelName.trim()) {
          setOllamaModelName(p.ollamaModelName.trim());
        }
        if (p.horizon) {
          setHorizon(p.horizon);
        }
      }

      const savedHist = localStorage.getItem(AI_HISTORY_STORAGE_KEY);
      if (savedHist) {
        const parsed = JSON.parse(savedHist) as StoredChatMessage[];
        if (Array.isArray(parsed)) {
          setMessages(parsed.slice(-24));
        }
      }
    } catch {
      // Ignore storage access errors
    }
  }, []);

  // Persist prefs locally
  useEffect(() => {
    try {
      const prefs: PersistedAiPrefs = {
        mode,
        webllmModelId,
        ollamaBaseUrl,
        ollamaModelName,
        horizon,
      };
      localStorage.setItem(AI_PREFS_STORAGE_KEY, JSON.stringify(prefs));
    } catch {
      // Ignore storage errors
    }
  }, [mode, webllmModelId, ollamaBaseUrl, ollamaModelName, horizon]);

  // Persist local chat messages (capped at 24 messages so localStorage stays tiny)
  useEffect(() => {
    try {
      localStorage.setItem(AI_HISTORY_STORAGE_KEY, JSON.stringify(messages.slice(-24)));
    } catch {
      // Ignore storage errors
    }
  }, [messages]);

  // Probe WebGPU hardware + Cache status when drawer opens or model changes
  useEffect(() => {
    if (!aiChatOpen) return;
    let active = true;
    setLoadedModel(getLoadedWebLlmModelId());

    void (async () => {
      const [gpu, cached] = await Promise.all([
        probeWebGpuSupport(),
        checkWebLlmModelCached(webllmModelId),
      ]);
      if (!active) return;
      setGpuInfo(gpu);
      setModelCached(cached);
      // If WebGPU is unsupported on this browser and user hasn't picked Ollama, default gracefully to Instant mode
      if (!gpu.supported && mode === "webllm") {
        setMode("instant");
      }
    })();

    return () => {
      active = false;
    };
  }, [aiChatOpen, webllmModelId, mode]);

  // Escape key closes drawer
  useEffect(() => {
    if (!aiChatOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setAiChatOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [aiChatOpen, setAiChatOpen]);

  // Auto-scroll chat log when messages or streaming tokens update
  useEffect(() => {
    if (!aiChatOpen) return;
    scrollEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [aiChatOpen, messages.length, streamingText]);

  // Active live digest preview for the selected horizon & employee scope
  const activeDigest = useMemo(
    () =>
      buildWorkspaceAiDigest({
        orgName: session?.orgName || "BOOM TEAM",
        horizon,
        anchorDateIso: selectedDate,
        customFromIso: dateFrom,
        customToIso: dateTo,
        isDemoMode: simulatorActive,
        focusEmployeeId: focusEmpId,
        members: scopedMembers,
        teams: session?.teams,
        livePeers,
        intervals,
        projects,
        tasks,
        manualRequests,
        appRules,
        schedule: workSchedule,
      }),
    [
      session?.orgName,
      session?.teams,
      horizon,
      selectedDate,
      dateFrom,
      dateTo,
      simulatorActive,
      focusEmpId,
      scopedMembers,
      livePeers,
      intervals,
      projects,
      tasks,
      manualRequests,
      appRules,
      workSchedule,
    ]
  );

  const defaultPromptForHorizon = useCallback(
    (h: AiSummaryHorizon): string => {
      if (h === "4h") {
        return tx(
          "Summarize all employees' productivity in the last 4 hours and concretely what each person has been doing.",
          "总结最近 4 小时全员的工作效率，以及每位员工具体在做什么工作内容。",
          "總結最近 4 小時全員的工作效率，以及每位員工具體在做什麼工作內容。"
        );
      }
      if (h === "1h") {
        return tx(
          "What has everyone been working on over the last 1 hour?",
          "总结最近 1 小时大家都在处理什么任务与软件？",
          "總結最近 1 小時大家都在處理什麼任務與軟體？"
        );
      }
      if (h === "8h") {
        return tx(
          "Summarize the full 8-hour shift productivity and deliverables across all employees.",
          "总结最近 8 小时班次内所有员工的工时产出与具体事项。",
          "總結最近 8 小時班次內所有員工的工時產出與具體事項。"
        );
      }
      if (h === "weekly") {
        return tx(
          "Give me a complete weekly (7-day) productivity summary of all employees, what they worked on, project hours, and daily trends.",
          "生成本周（近 7 天）全员效率周报：包含每人具体工作成果、项目工时分布与每日趋势。",
          "生成本週（近 7 天）全員效率週報：包含每人具體工作成果、專案工時分佈與每日趨勢。"
        );
      }
      if (h === "yesterday") {
        return tx(
          "Summarize yesterday's productivity across all employees and what they accomplished.",
          "总结昨天全天所有员工的工作效率与完成内容。",
          "總結昨天全天所有員工的工作效率與完成內容。"
        );
      }
      if (h === "monthly") {
        return tx(
          "Provide a 30-day executive productivity summary across employees, projects, and focus risks.",
          "生成近 30 天团队整体效率、项目投入与专注度月报。",
          "生成近 30 天團隊整體效率、專案投入與專注度月報。"
        );
      }
      if (h === "custom") {
        return tx(
          `Summarize employee productivity and activities for the active filter range (${dateFrom} to ${dateTo}).`,
          `总结当前筛选日期区间（${dateFrom} 至 ${dateTo}）的全员效率与工作明细。`,
          `總結目前篩選日期區間（${dateFrom} 至 ${dateTo}）的全員效率與工作明細。`
        );
      }
      return tx(
        "Summarize today's daily productivity of all employees and concretely what each employee has been doing.",
        "总结今天全员的每日生产力表现，以及每位员工具体都在做什么工作。",
        "總結今天全員的每日生產力表現，以及每位員工具體都在做什麼工作。"
      );
    },
    [tx, dateFrom, dateTo]
  );

  const sendPrompt = useCallback(
    async (
      rawPrompt: string,
      opts?: {
        explicitHorizon?: AiSummaryHorizon;
        explicitEmployeeId?: string;
        forceMode?: LocalAiRuntimeMode;
      }
    ) => {
      const promptText = rawPrompt.trim();
      if (!promptText || generating) return;

      const intent = detectAiPromptIntent(promptText, scopedMembers);
      const effectiveHorizon =
        opts?.explicitHorizon ?? intent.horizonOverride ?? horizon;
      const effectiveEmpId =
        opts?.explicitEmployeeId ??
        (intent.matchedEmployeeId && focusEmpId === "ALL"
          ? intent.matchedEmployeeId
          : focusEmpId);

      if (opts?.explicitHorizon || intent.horizonOverride) {
        setHorizon(effectiveHorizon);
      }

      const turnDigest = buildWorkspaceAiDigest({
        orgName: session?.orgName || "BOOM TEAM",
        horizon: effectiveHorizon,
        anchorDateIso: selectedDate,
        customFromIso: dateFrom,
        customToIso: dateTo,
        isDemoMode: simulatorActive,
        focusEmployeeId: effectiveEmpId,
        members: scopedMembers,
        teams: session?.teams,
        livePeers,
        intervals,
        projects,
        tasks,
        manualRequests,
        appRules,
        schedule: workSchedule,
      });

      const userMsg: StoredChatMessage = {
        id: `u_${Date.now()}`,
        role: "user",
        content: promptText,
        createdAt: Date.now(),
        horizon: effectiveHorizon,
        windowRange: turnDigest.window.rangeText,
      };

      const historySnapshot: ChatTurnHistoryItem[] = messages
        .slice(-4)
        .map((m) => ({ role: m.role, content: m.content }));

      setMessages((prev) => [...prev, userMsg]);
      setInputPrompt("");
      setGenerating(true);
      setStreamingText("");

      const ctrl = new AbortController();
      abortRef.current = ctrl;
      const chosenMode = opts?.forceMode ?? mode;

      try {
        if (chosenMode === "webllm" && getLoadedWebLlmModelId() !== webllmModelId) {
          setModelLoading(true);
        }

        const result = await runLocalAiChatTurn({
          mode: chosenMode,
          webllmModelId,
          ollamaBaseUrl,
          ollamaModelName,
          digest: turnDigest,
          userPrompt: promptText,
          history: historySnapshot,
          lang,
          membersForIntent: scopedMembers,
          signal: ctrl.signal,
          onModelLoadProgress: (rep) => {
            setModelLoading(rep.progress < 1);
            setLoadProgressPct(Math.round(rep.progress * 100));
            setLoadProgressText(rep.text);
          },
          onTokenDelta: (partial) => {
            setModelLoading(false);
            setStreamingText(partial);
          },
        });

        setModelLoading(false);
        setLoadedModel(getLoadedWebLlmModelId());
        if (chosenMode === "webllm") {
          setModelCached(true);
        }

        const assistantMsg: StoredChatMessage = {
          id: `a_${Date.now()}`,
          role: "assistant",
          content: result.content,
          createdAt: Date.now(),
          horizon: effectiveHorizon,
          windowRange: turnDigest.window.rangeText,
          engineLabel: result.engineLabel,
          elapsedMs: result.elapsedMs,
          tokensPerSec: result.tokensPerSec,
        };
        setMessages((prev) => [...prev, assistantMsg]);
      } catch (err) {
        setModelLoading(false);
        if (ctrl.signal.aborted) {
          if (streamingText.trim()) {
            setMessages((prev) => [
              ...prev,
              {
                id: `a_${Date.now()}`,
                role: "assistant",
                content: streamingText.trim(),
                createdAt: Date.now(),
                horizon: effectiveHorizon,
                windowRange: turnDigest.window.rangeText,
                engineLabel: tx("Stopped by user", "已手动停止生成", "已手動停止生成"),
              },
            ]);
          }
        } else {
          // Graceful zero-failure fallback to Instant Local Digest if WebGPU/Ollama fails!
          const errText = err instanceof Error ? err.message : "Local LLM runtime error";
          const fallback = await runLocalAiChatTurn({
            mode: "instant",
            webllmModelId,
            ollamaBaseUrl,
            ollamaModelName,
            digest: turnDigest,
            userPrompt: promptText,
            history: historySnapshot,
            lang,
            membersForIntent: scopedMembers,
          });
          setMessages((prev) => [
            ...prev,
            {
              id: `a_${Date.now()}`,
              role: "assistant",
              content: `> **${tx("Local Fallback Activated", "已自动切换至本地极速引擎", "已自動切換至本地極速引擎")}**: ${errText}\n\n${fallback.content}`,
              createdAt: Date.now(),
              horizon: effectiveHorizon,
              windowRange: turnDigest.window.rangeText,
              engineLabel: fallback.engineLabel,
              elapsedMs: fallback.elapsedMs,
            },
          ]);
        }
      } finally {
        setGenerating(false);
        setStreamingText("");
        abortRef.current = null;
      }
    },
    [
      generating,
      scopedMembers,
      horizon,
      focusEmpId,
      session?.orgName,
      session?.teams,
      selectedDate,
      dateFrom,
      dateTo,
      simulatorActive,
      livePeers,
      intervals,
      projects,
      tasks,
      manualRequests,
      appRules,
      messages,
      mode,
      webllmModelId,
      ollamaBaseUrl,
      ollamaModelName,
      lang,
      streamingText,
      tx,
    ]
  );

  // Handle external 1-click requests from Dashboard / TopFilterBar / CommandPalette
  useEffect(() => {
    if (!aiChatOpen || !aiQuickRequest) return;
    if (handledRequestIdRef.current === aiQuickRequest.id) return;
    handledRequestIdRef.current = aiQuickRequest.id;

    const targetHorizon = aiQuickRequest.horizon ?? horizon;
    if (aiQuickRequest.horizon) {
      setHorizon(aiQuickRequest.horizon);
    }
    if (aiQuickRequest.employeeId) {
      setFocusEmpId(aiQuickRequest.employeeId);
    }

    if (aiQuickRequest.autoSend !== false) {
      const promptToUse =
        aiQuickRequest.prompt?.trim() || defaultPromptForHorizon(targetHorizon);
      void sendPrompt(promptToUse, {
        explicitHorizon: targetHorizon,
        explicitEmployeeId: aiQuickRequest.employeeId,
      });
    }
  }, [aiChatOpen, aiQuickRequest, horizon, defaultPromptForHorizon, sendPrompt]);

  async function handlePreloadWebLlm() {
    if (modelLoading || generating) return;
    setModelLoading(true);
    setLoadProgressPct(1);
    setLoadProgressText(
      tx(
        "Initializing WebGPU & checking Hugging Face browser cache...",
        "正在初始化 WebGPU 并检查浏览器本地模型缓存...",
        "正在初始化 WebGPU 並檢查瀏覽器本地模型快取..."
      )
    );
    try {
      await loadWebLlmModel(webllmModelId, (rep) => {
        setLoadProgressPct(Math.round(rep.progress * 100));
        setLoadProgressText(rep.text);
      });
      setLoadedModel(getLoadedWebLlmModelId());
      setModelCached(true);
      setMode("webllm");
      pushToast(
        tx(
          "Open-source LLM loaded in browser WebGPU — 100% free & offline ready!",
          "开源大模型已加载至浏览器显卡缓存 — 完全免费且支持离线运行！",
          "開源大模型已載入至瀏覽器顯卡快取 — 完全免費且支援離線執行！"
        ),
        "success"
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : "WebGPU initialization failed";
      pushToast(msg, "warning");
    } finally {
      setModelLoading(false);
    }
  }

  async function handleUnloadModel() {
    await unloadWebLlmModel();
    setLoadedModel(null);
    pushToast(
      tx("Released GPU memory.", "已释放浏览器 GPU 显存。", "已釋放瀏覽器 GPU 顯存。"),
      "info"
    );
  }

  async function handleClearModelCache() {
    await clearWebLlmModelCache(webllmModelId);
    setLoadedModel(null);
    setModelCached(false);
    pushToast(
      tx(
        "Cleared cached model weights from browser storage.",
        "已从浏览器本地存储清除该模型权重缓存。",
        "已從瀏覽器本地儲存清除該模型權重快取。"
      ),
      "info"
    );
  }

  async function handleProbeOllama() {
    setOllamaProbing(true);
    const res = await probeOllamaModels(ollamaBaseUrl);
    setOllamaProbing(false);
    if (!res.ok) {
      pushToast(res.error, "warning");
      return;
    }
    setOllamaBaseUrl(res.baseUrl);
    setOllamaModels(res.models);
    if (res.models.length > 0 && !res.models.includes(ollamaModelName)) {
      setOllamaModelName(res.models[0]);
    }
    setMode("ollama");
    pushToast(
      tx(
        `Connected to local Ollama (${res.models.length} model(s) detected).`,
        `已连接本地 Ollama（检测到 ${res.models.length} 个开源模型）。`,
        `已連線本地 Ollama（偵測到 ${res.models.length} 個開源模型）。`
      ),
      "success"
    );
  }

  function handleStopGeneration() {
    abortRef.current?.abort();
    interruptWebLlmGeneration();
  }

  function handleCopyMessage(msg: StoredChatMessage) {
    void navigator.clipboard.writeText(msg.content);
    setCopiedMsgId(msg.id);
    pushToast(
      tx("Copied AI summary to clipboard.", "已复制 AI 总结内容。", "已複製 AI 總結內容。"),
      "success"
    );
    setTimeout(() => setCopiedMsgId(""), 2000);
  }

  function handleExportMarkdown() {
    const assistantMsgs = messages.filter((m) => m.role === "assistant");
    const body =
      assistantMsgs.length > 0
        ? assistantMsgs
            .map(
              (m) =>
                `## ${m.windowRange ?? ""} (${m.engineLabel ?? "Local AI"})\n\n${m.content}`
            )
            .join("\n\n---\n\n")
        : "";
    if (!body) {
      pushToast(
        tx("Generate a summary first before exporting.", "请先生成一条 AI 总结再导出。", "請先生成一則 AI 總結再匯出。"),
        "warning"
      );
      return;
    }
    const blob = new Blob([`# BOOM TEAM — Local AI Productivity Summary\n\n${body}\n`], {
      type: "text/markdown;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `BOOMTEAM_AI_Summary_${selectedDate}.md`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast(
      tx("Downloaded Markdown AI report.", "已导出 Markdown 格式 AI 总结报告。", "已匯出 Markdown 格式 AI 總結報告。"),
      "success"
    );
  }

  if (!analyticsUnlocked) return null;

  const horizonOptions: Array<{ id: AiSummaryHorizon; label: string }> = [
    { id: "4h", label: tx("Last 4h", "最近4小时", "最近4小時") },
    { id: "daily", label: tx("Daily", "今日日报", "今日日報") },
    { id: "weekly", label: tx("Weekly (7d)", "本周周报", "本週週報") },
    { id: "1h", label: tx("Last 1h", "最近1小时", "最近1小時") },
    { id: "8h", label: tx("Last 8h", "最近8小时", "最近8小時") },
    { id: "yesterday", label: tx("Yesterday", "昨天", "昨天") },
    { id: "monthly", label: tx("30 Days", "近30天", "近30天") },
    { id: "custom", label: tx("Active Filter", "当前筛选", "目前篩選") },
  ];

  const quickPrompts: Array<{ label: string; horizon: AiSummaryHorizon; prompt: string }> = [
    {
      label: tx("⚡ Last 4 Hours", "⚡ 最近 4 小时总结", "⚡ 最近 4 小時總結"),
      horizon: "4h",
      prompt: defaultPromptForHorizon("4h"),
    },
    {
      label: tx("📅 Daily Standup", "📅 今日全员日报", "📅 今日全員日報"),
      horizon: "daily",
      prompt: defaultPromptForHorizon("daily"),
    },
    {
      label: tx("📊 Weekly Rollup", "📊 近 7 天周报", "📊 近 7 天週報"),
      horizon: "weekly",
      prompt: defaultPromptForHorizon("weekly"),
    },
    {
      label: tx("🔍 What Staff Are Doing", "🔍 大家具体在做什么", "🔍 大家具體在做什麼"),
      horizon: horizon,
      prompt: tx(
        "Detail concretely what apps, documents, websites, and projects every employee has been working on.",
        "详细列出每位员工具体在使用的软件、文档标题、网站域名以及对应项目。",
        "詳細列出每位員工具體在使用的軟體、文件標題、網站網域以及對應專案。"
      ),
    },
    {
      label: tx("⚠️ Idle & Distractions", "⚠️ 摸鱼分心排查", "⚠️ 摸魚分心排查"),
      horizon: horizon,
      prompt: tx(
        "Audit idle time, unproductive websites/apps, and procrastination risks across all employees.",
        "排查所有员工的空闲时间、分心娱乐网站/软件以及高风险摸鱼预警。",
        "排查所有員工的閒置時間、分心娛樂網站/軟體以及高風險摸魚預警。"
      ),
    },
  ];

  const selectedModelSpec =
    FREE_OPEN_SOURCE_WEBLLM_MODELS.find((m) => m.id === webllmModelId) ??
    FREE_OPEN_SOURCE_WEBLLM_MODELS[0];

  const activeModeBadge =
    mode === "webllm"
      ? loadedModel === webllmModelId
        ? tx(
            `WebGPU Ready · ${selectedModelSpec.name}`,
            `WebGPU 已就绪 · ${selectedModelSpec.name}`,
            `WebGPU 已就緒 · ${selectedModelSpec.name}`
          )
        : tx(
            `Browser LLM · ${selectedModelSpec.name}`,
            `浏览器开源模型 · ${selectedModelSpec.name}`,
            `瀏覽器開源模型 · ${selectedModelSpec.name}`
          )
      : mode === "ollama"
        ? `Local Ollama · ${ollamaModelName}`
        : tx("Instant Local Engine · 0 MB", "本地极速引擎 · 0 MB 免下载", "本地極速引擎 · 0 MB 免下載");

  return (
    <>
      {/* Floating Launcher Pill (visible across workspace when drawer is closed) */}
      {!aiChatOpen && (
        <button
          type="button"
          data-testid="ai-chatbot-floating-btn"
          onClick={() => openAiSummaryChat({ autoSend: false })}
          aria-label={tx("Open Free Local AI Summary Chatbot", "打开免费本地 AI 效率总结助手", "開啟免費本地 AI 效率總結助手")}
          className="fixed bottom-20 lg:bottom-6 right-4 lg:right-6 z-40 min-h-[48px] px-4 py-2.5 rounded-2xl bg-[#09090B] text-white border border-zinc-700/90 shadow-2xl hover:border-[#FF6600] hover:bg-zinc-900 transition-all flex items-center gap-2.5 no-print group"
        >
          <span className="w-7 h-7 rounded-xl bg-[#FF6600] text-white grid place-items-center shrink-0 shadow-sm shadow-orange-500/30">
            <Sparkles className="w-4 h-4" />
          </span>
          <div className="text-left">
            <div className="text-xs font-extrabold tracking-tight flex items-center gap-1.5">
              <span>{tx("AI Summary Copilot", "AI 效率总结助手", "AI 效率總結助手")}</span>
              <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[10px] font-mono">
                {tx("FREE", "免费开源", "免費開源")}
              </span>
            </div>
            <div className="text-[10px] text-zinc-400 font-medium hidden sm:block">
              {tx("4h · Daily · Weekly · 0 Cloud Cost", "4小时 · 日报 · 周报 · 零云端成本", "4小時 · 日報 · 週報 · 零雲端成本")}
            </div>
          </div>
        </button>
      )}

      {/* Slide-Over AI Summary Chatbot Drawer */}
      {aiChatOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-[#09090B]/50 backdrop-blur-[2px] no-print"
          data-testid="ai-chatbot-backdrop"
          onClick={() => setAiChatOpen(false)}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-label={tx("Free Open-Source AI Productivity Summary Chatbot", "免费开源 AI 团队效率总结助手", "免費開源 AI 團隊效率總結助手")}
            data-testid="ai-chatbot-drawer"
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:w-[500px] lg:w-[560px] max-w-full h-dvh-safe bg-[#F8F9FC] border-l border-[#E5E7EB] shadow-2xl flex flex-col overflow-hidden"
          >
            {/* Top Drawer Header */}
            <div className="px-4 py-3 bg-[#09090B] text-white border-b border-zinc-800 shrink-0 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-[#FF6600] text-white grid place-items-center shrink-0">
                    <Bot className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-extrabold tracking-tight truncate flex items-center gap-1.5">
                      <span>{tx("Open-Source AI Summary", "开源 AI 效率总结助手", "開源 AI 效率總結助手")}</span>
                      <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-[10px] font-mono">
                        $0 COST
                      </span>
                    </div>
                    <div className="text-[11px] text-zinc-400 truncate flex items-center gap-1">
                      <ShieldCheck className="w-3 h-3 text-emerald-400 shrink-0" />
                      <span>
                        {tx(
                          "Zero cloud storage · 100% client-side computation",
                          "零云端存储 · 100% 本地设备免费计算",
                          "零雲端儲存 · 100% 本地裝置免費計算"
                        )}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={handleExportMarkdown}
                    title={tx("Download Markdown Report", "导出 Markdown 报告", "匯出 Markdown 報告")}
                    aria-label="Export AI Summary Markdown"
                    className="w-9 h-9 rounded-lg bg-zinc-900 border border-zinc-800 grid place-items-center text-zinc-300 hover:text-white hover:border-zinc-700"
                  >
                    <Download className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMessages([]);
                      pushToast(
                        tx("Cleared local AI chat history.", "已清空本地对话记录。", "已清空本地對話記錄。"),
                        "info"
                      );
                    }}
                    title={tx("Clear Local Chat", "清空本地对话", "清空本地對話")}
                    aria-label="Clear local chat history"
                    className="w-9 h-9 rounded-lg bg-zinc-900 border border-zinc-800 grid place-items-center text-zinc-300 hover:text-white hover:border-zinc-700"
                  >
                    <Eraser className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    data-testid="ai-chatbot-close-btn"
                    onClick={() => setAiChatOpen(false)}
                    aria-label="Close AI Summary Chatbot"
                    className="w-9 h-9 rounded-lg bg-zinc-900 border border-zinc-800 grid place-items-center text-zinc-300 hover:text-white hover:border-[#FF6600]"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Engine Status & Selector Toggle Bar */}
              <div className="flex items-center justify-between gap-2 pt-0.5">
                <button
                  type="button"
                  data-testid="ai-engine-settings-toggle"
                  onClick={() => setEnginePanelOpen((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-zinc-900 border border-zinc-700 text-[11px] font-semibold text-zinc-200 hover:border-[#FF6600] transition-colors min-w-0"
                >
                  <Cpu className="w-3.5 h-3.5 text-[#FF6600] shrink-0" />
                  <span className="truncate">{activeModeBadge}</span>
                  {enginePanelOpen ? (
                    <ChevronUp className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                  )}
                </button>

                {mode === "webllm" && gpuInfo?.supported && loadedModel !== webllmModelId && !modelLoading && (
                  <button
                    type="button"
                    data-testid="ai-preload-webllm-btn"
                    onClick={() => void handlePreloadWebLlm()}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#FF6600] text-white text-[11px] font-bold hover:bg-[#E55A00] shrink-0"
                  >
                    <HardDriveDownload className="w-3.5 h-3.5" />
                    <span>
                      {modelCached
                        ? tx("Activate Cached LLM", "激活已缓存模型", "啟用已快取模型")
                        : tx("Load Free LLM", "加载开源模型", "載入開源模型")}
                    </span>
                  </button>
                )}
              </div>
            </div>

            {/* Collapsible Open-Source Runtime Configuration Panel */}
            {enginePanelOpen && (
              <div
                data-testid="ai-engine-config-panel"
                className="px-4 py-3 bg-white border-b border-[#E5E7EB] space-y-3 text-xs shrink-0 max-h-[48dvh] overflow-y-auto"
              >
                <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB]">
                  <button
                    type="button"
                    data-testid="ai-mode-webllm"
                    onClick={() => setMode("webllm")}
                    className={`px-2 py-2 rounded-lg text-[11px] font-bold transition-colors ${
                      mode === "webllm"
                        ? "bg-[#09090B] text-white"
                        : "text-zinc-700 hover:text-[#09090B]"
                    }`}
                  >
                    {tx("Browser WebGPU LLM", "浏览器 WebGPU 模型", "瀏覽器 WebGPU 模型")}
                  </button>
                  <button
                    type="button"
                    data-testid="ai-mode-ollama"
                    onClick={() => setMode("ollama")}
                    className={`px-2 py-2 rounded-lg text-[11px] font-bold transition-colors ${
                      mode === "ollama"
                        ? "bg-[#09090B] text-white"
                        : "text-zinc-700 hover:text-[#09090B]"
                    }`}
                  >
                    {tx("Local Ollama", "本地 Ollama", "本地 Ollama")}
                  </button>
                  <button
                    type="button"
                    data-testid="ai-mode-instant"
                    onClick={() => setMode("instant")}
                    className={`px-2 py-2 rounded-lg text-[11px] font-bold transition-colors ${
                      mode === "instant"
                        ? "bg-[#09090B] text-white"
                        : "text-zinc-700 hover:text-[#09090B]"
                    }`}
                  >
                    {tx("Instant (0 MB)", "极速免下载 (0 MB)", "極速免下載 (0 MB)")}
                  </button>
                </div>

                {mode === "webllm" && (
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-[11px] font-bold text-[#09090B]">
                        {tx("Open-Source Model (Hugging Face CDN → Browser Cache)", "选择开源大模型（直连 Hugging Face 缓存至浏览器）", "選擇開源大模型（直連 Hugging Face 快取至瀏覽器）")}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          gpuInfo?.supported
                            ? "bg-[#DCFCE7] text-emerald-800"
                            : "bg-[#FEF3C7] text-[#92400E]"
                        }`}
                      >
                        {gpuInfo?.supported
                          ? `WebGPU: ${gpuInfo.adapterLabel}`
                          : tx("WebGPU Unavailable", "当前浏览器未开启 WebGPU", "目前瀏覽器未開啟 WebGPU")}
                      </span>
                    </div>

                    <select
                      aria-label="Open-Source WebLLM Model"
                      value={webllmModelId}
                      onChange={(e) => setWebllmModelId(e.target.value)}
                      className="w-full min-h-[40px] px-3 py-2 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] text-xs font-semibold text-[#09090B] focus:outline-none focus:border-[#FF6600]"
                    >
                      {FREE_OPEN_SOURCE_WEBLLM_MODELS.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name} ({m.approxDownloadLabel} · {m.license}) —{" "}
                          {lang === "zh-CN"
                            ? m.badgeZhCn
                            : lang === "zh-TW"
                              ? m.badgeZhTw
                              : m.badgeEn}
                        </option>
                      ))}
                    </select>

                    {!gpuInfo?.supported && gpuInfo?.reason && (
                      <div className="p-2.5 rounded-xl bg-[#FEF3C7] border border-amber-200 text-[11px] text-[#92400E]">
                        {gpuInfo.reason}
                      </div>
                    )}

                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-1.5 text-[11px] text-zinc-600">
                        <span>
                          {modelCached
                            ? tx("✓ Cached in browser for offline use", "✓ 已缓存至本机浏览器，支持离线秒开", "✓ 已快取至本機瀏覽器，支援離線秒開")
                            : tx("One-time download to browser cache ($0 server cost)", "首次使用将下载并缓存在您的浏览器（零服务器成本）", "首次使用將下載並快存在您的瀏覽器（零伺服器成本）")}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {gpuInfo?.supported && (
                          <button
                            type="button"
                            disabled={modelLoading}
                            onClick={() => void handlePreloadWebLlm()}
                            className="px-3 py-1.5 rounded-lg bg-[#FF6600] text-white text-[11px] font-bold hover:bg-[#E55A00] disabled:opacity-50"
                          >
                            {loadedModel === webllmModelId
                              ? tx("Loaded ✓", "已加载 ✓", "已載入 ✓")
                              : modelCached
                                ? tx("Load from Cache", "从缓存加载", "從快取載入")
                                : tx("Download & Load", "下载并加载", "下載並載入")}
                          </button>
                        )}
                        {loadedModel && (
                          <button
                            type="button"
                            onClick={() => void handleUnloadModel()}
                            className="px-2.5 py-1.5 rounded-lg border border-[#E5E7EB] bg-white text-[11px] font-semibold text-zinc-700 hover:border-zinc-400"
                          >
                            {tx("Free RAM", "释放显存", "釋放顯存")}
                          </button>
                        )}
                        {modelCached && (
                          <button
                            type="button"
                            onClick={() => void handleClearModelCache()}
                            title={tx("Delete cached weights", "删除本地模型缓存", "刪除本地模型快取")}
                            className="p-1.5 rounded-lg border border-[#E5E7EB] bg-white text-zinc-500 hover:text-rose-600"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {mode === "ollama" && (
                  <div className="space-y-2.5">
                    <div className="text-[11px] text-zinc-600 leading-relaxed">
                      {tx(
                        "Connect directly from your browser to a local open-source Ollama server (localhost / private LAN only — zero cloud exposure).",
                        "直接从浏览器连接您电脑本地运行的 Ollama 开源模型（仅限 localhost 或内网，数据绝不上云）。",
                        "直接從瀏覽器連線您電腦本地執行的 Ollama 開源模型（僅限 localhost 或內網，資料絕不上雲）。"
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="url"
                        value={ollamaBaseUrl}
                        onChange={(e) => setOllamaBaseUrl(e.target.value)}
                        placeholder="http://127.0.0.1:11434"
                        aria-label="Local Ollama URL"
                        className="flex-1 min-h-[38px] px-3 py-1.5 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] text-xs font-mono"
                      />
                      <button
                        type="button"
                        disabled={ollamaProbing}
                        onClick={() => void handleProbeOllama()}
                        className="px-3 min-h-[38px] rounded-xl bg-[#09090B] text-white text-[11px] font-bold hover:bg-zinc-800"
                      >
                        {ollamaProbing
                          ? tx("Checking...", "检测中...", "偵測中...")
                          : tx("Detect Models", "检测模型", "偵測模型")}
                      </button>
                    </div>
                    <div className="flex items-center gap-2">
                      {ollamaModels.length > 0 ? (
                        <select
                          aria-label="Ollama Model"
                          value={ollamaModelName}
                          onChange={(e) => setOllamaModelName(e.target.value)}
                          className="w-full min-h-[38px] px-3 py-1.5 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] text-xs font-semibold"
                        >
                          {ollamaModels.map((name) => (
                            <option key={name} value={name}>
                              {name}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          type="text"
                          value={ollamaModelName}
                          onChange={(e) => setOllamaModelName(e.target.value)}
                          placeholder="llama3.2, qwen2.5:3b, deepseek-r1..."
                          aria-label="Ollama Model Name"
                          className="w-full min-h-[38px] px-3 py-1.5 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] text-xs font-mono"
                        />
                      )}
                    </div>
                  </div>
                )}

                {mode === "instant" && (
                  <div className="p-2.5 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] text-[11px] text-zinc-700 leading-relaxed">
                    {tx(
                      "Zero-download deterministic local summary engine (< 5 ms, 0 MB RAM). Summarizes 4-hour, daily, and weekly productivity across every employee offline on any phone or laptop.",
                      "零下载本地结构化智能总结引擎（< 5 毫秒响应，0 MB 显存占用），在任何手机或电脑上离线秒出 4 小时、日报与周报分析。",
                      "零下載本地結構化智能總結引擎（< 5 毫秒回應，0 MB 顯存佔用），在任何手機或電腦上離線秒出 4 小時、日報與週報分析。"
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Live WebLLM Model Download / Compilation Progress Banner */}
            {modelLoading && (
              <div
                data-testid="ai-model-loading-bar"
                className="px-4 py-2.5 bg-[#FFF3EB] border-b border-[#FFD5B8] space-y-1.5 shrink-0"
              >
                <div className="flex items-center justify-between gap-2 text-[11px] font-bold text-[#9A3412]">
                  <span className="flex items-center gap-1.5 min-w-0 truncate">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[#FF6600] shrink-0" />
                    <span className="truncate">
                      {loadProgressText ||
                        tx("Loading open-source LLM into browser WebGPU...", "正在加载开源大模型至浏览器...", "正在載入開源大模型至瀏覽器...")}
                    </span>
                  </span>
                  <span className="font-mono tabular-nums shrink-0">{loadProgressPct}%</span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-orange-200/70 overflow-hidden">
                  <div
                    className="h-full bg-[#FF6600] transition-all duration-200"
                    style={{ width: `${Math.max(4, Math.min(100, loadProgressPct))}%` }}
                  />
                </div>
                {generating && (
                  <div className="flex items-center justify-between pt-0.5 text-[10px] text-[#9A3412]">
                    <span>
                      {tx(
                        "Cached locally after first download ($0 cost)",
                        "首次下载后永久缓存在本地浏览器（$0 费用）",
                        "首次下載後永久快存在本地瀏覽器（$0 費用）"
                      )}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        handleStopGeneration();
                        setMode("instant");
                      }}
                      className="font-bold underline hover:text-[#09090B]"
                    >
                      {tx("Switch to Instant 0-MB Mode →", "不等下载，立即秒出总结 →", "不等下載，立即秒出總結 →")}
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Time Horizon Selector + Employee Scope + Live Context Strip */}
            <div className="px-4 py-2.5 bg-white border-b border-[#E5E7EB] space-y-2 shrink-0">
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
                <Clock className="w-3.5 h-3.5 text-[#FF6600] shrink-0" />
                {horizonOptions.map((h) => {
                  const active = horizon === h.id;
                  return (
                    <button
                      key={h.id}
                      type="button"
                      data-testid={`ai-horizon-${h.id}`}
                      onClick={() => setHorizon(h.id)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold whitespace-nowrap transition-colors ${
                        active
                          ? "bg-[#FF6600] text-white"
                          : "bg-[#F8F9FC] border border-[#E5E7EB] text-zinc-700 hover:border-[#FF6600]"
                      }`}
                    >
                      {h.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center justify-between gap-2 flex-wrap text-[11px]">
                <div className="flex items-center gap-1.5 bg-[#F8F9FC] border border-[#E5E7EB] rounded-lg px-2 py-1 min-w-0">
                  <Users className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                  <select
                    aria-label="AI Summary Employee Scope"
                    data-testid="ai-employee-scope-select"
                    value={focusEmpId}
                    onChange={(e) => setFocusEmpId(e.target.value)}
                    className="bg-transparent font-semibold text-zinc-800 focus:outline-none truncate max-w-[170px]"
                  >
                    <option value="ALL">
                      {tx(
                        `All Employees (${scopedMembers.length})`,
                        `全部员工 (${scopedMembers.length}人)`,
                        `全部員工 (${scopedMembers.length}人)`
                      )}
                    </option>
                    {scopedMembers.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.displayName} ({m.employeeCode || m.id})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center gap-2 font-mono text-[11px] text-zinc-600 tabular-nums">
                  <span>
                    {formatShortHm(activeDigest.teamSummary.totalTrackedSec)} ·{" "}
                    <strong className="text-[#09090B]">
                      {activeDigest.teamSummary.productivityPct}%
                    </strong>
                  </span>
                  <button
                    type="button"
                    data-testid="ai-summarize-horizon-btn"
                    disabled={generating}
                    onClick={() =>
                      void sendPrompt(defaultPromptForHorizon(horizon), {
                        explicitHorizon: horizon,
                      })
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#09090B] text-white font-sans font-bold text-[11px] hover:bg-zinc-800 disabled:opacity-40"
                  >
                    <Zap className="w-3 h-3 text-[#FF6600]" />
                    <span>{tx("Summarize Now", "一键总结", "一鍵總結")}</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Chat Messages Scroll Area */}
            <div
              data-testid="ai-chat-messages"
              className="flex-1 overflow-y-auto overscroll-contain p-4 space-y-3.5"
            >
              {messages.length === 0 && !generating && (
                <div className="bg-white border border-[#E5E7EB] rounded-2xl p-4 space-y-3 shadow-sm">
                  <div className="flex items-start gap-3">
                    <div className="w-9 h-9 rounded-xl bg-[#FFF3EB] border border-[#FFD5B8] text-[#FF6600] grid place-items-center shrink-0">
                      <Sparkles className="w-4 h-4" />
                    </div>
                    <div className="space-y-1">
                      <h3 className="text-xs font-extrabold text-[#09090B]">
                        {tx(
                          "Ask Anything About Team Productivity & What Employees Worked On",
                          "随时掌握全员工作效率与每个人具体在做什么",
                          "隨時掌握全員工作效率與每個人具體在做什麼"
                        )}
                      </h3>
                      <p className="text-[11px] text-zinc-600 leading-relaxed">
                        {tx(
                          "Powered by free open-source LLMs running 100% on your own device (WebGPU / Local Ollama / Instant Digest). Zero cloud storage, zero API keys, and $0 data or compute cost.",
                          "采用免费开源大模型在您的本地浏览器或电脑上直接计算（支持 WebGPU / 本地 Ollama / 极速离线引擎）。零云端数据库存储、无需 API Key、零算力与流量成本。",
                          "採用免費開源大模型在您的本地瀏覽器或電腦上直接計算（支援 WebGPU / 本地 Ollama / 極速離線引擎）。零雲端資料庫儲存、無需 API Key、零算力與流量成本。"
                        )}
                      </p>
                    </div>
                  </div>

                  <div className="pt-1 space-y-1.5">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">
                      {tx("1-Click Summary Presets", "一键快捷总结指令", "一鍵快捷總結指令")}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {quickPrompts.map((qp, idx) => (
                        <button
                          key={idx}
                          type="button"
                          data-testid={`ai-preset-${qp.horizon}-${idx}`}
                          onClick={() =>
                            void sendPrompt(qp.prompt, { explicitHorizon: qp.horizon })
                          }
                          className="px-3 py-2 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] text-xs font-semibold text-[#09090B] hover:border-[#FF6600] hover:bg-[#FFF3EB]/60 transition-colors text-left"
                        >
                          {qp.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex flex-col ${
                    msg.role === "user" ? "items-end" : "items-start"
                  }`}
                >
                  <div
                    className={`max-w-[94%] rounded-2xl px-4 py-3 ${
                      msg.role === "user"
                        ? "bg-[#09090B] text-white"
                        : "bg-white border border-[#E5E7EB] text-[#09090B] shadow-sm"
                    }`}
                  >
                    {msg.role === "user" ? (
                      <p className="text-xs leading-relaxed whitespace-pre-wrap">{msg.content}</p>
                    ) : (
                      <div className="space-y-2.5">
                        <SafeMarkdownContent markdown={msg.content} />
                        <div className="pt-2 border-t border-zinc-100 flex items-center justify-between gap-2 flex-wrap text-[10px] text-zinc-500 font-mono tabular-nums">
                          <span className="truncate">
                            {msg.engineLabel || "Local Open-Source AI"}
                            {msg.tokensPerSec ? ` · ${msg.tokensPerSec} tok/s` : ""}
                            {msg.elapsedMs ? ` · ${(msg.elapsedMs / 1000).toFixed(1)}s` : ""}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleCopyMessage(msg)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md hover:bg-zinc-100 text-zinc-700 font-sans font-semibold"
                          >
                            {copiedMsgId === msg.id ? (
                              <>
                                <Check className="w-3 h-3 text-emerald-600" />
                                <span>{tx("Copied", "已复制", "已複製")}</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3" />
                                <span>{tx("Copy", "复制", "複製")}</span>
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              ))}

              {generating && (
                <div className="flex flex-col items-start" data-testid="ai-streaming-bubble">
                  <div className="max-w-[94%] w-full rounded-2xl px-4 py-3 bg-white border border-[#FF6600]/40 shadow-sm space-y-2">
                    {streamingText ? (
                      <SafeMarkdownContent markdown={streamingText} />
                    ) : (
                      <div className="flex items-center gap-2 text-xs text-zinc-600">
                        <Loader2 className="w-4 h-4 animate-spin text-[#FF6600]" />
                        <span>
                          {modelLoading
                            ? tx(
                                "Preparing open-source model weights in browser...",
                                "正在浏览器本地准备开源模型权重...",
                                "正在瀏覽器本地準備開源模型權重..."
                              )
                            : tx(
                                "Analyzing local employee telemetry on your device...",
                                "正在本机分析员工生产力与工作内容...",
                                "正在本機分析員工生產力與工作內容..."
                              )}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              )}

              <div ref={scrollEndRef} />
            </div>

            {/* Quick Prompt Strip Above Input (when conversation already has messages) */}
            {messages.length > 0 && (
              <div className="px-4 py-1.5 bg-[#F8F9FC] border-t border-[#E5E7EB] flex items-center gap-1.5 overflow-x-auto no-scrollbar shrink-0">
                {quickPrompts.map((qp, idx) => (
                  <button
                    key={idx}
                    type="button"
                    disabled={generating}
                    onClick={() => void sendPrompt(qp.prompt, { explicitHorizon: qp.horizon })}
                    className="px-2.5 py-1 rounded-lg bg-white border border-[#E5E7EB] text-[11px] font-semibold text-zinc-700 hover:border-[#FF6600] whitespace-nowrap disabled:opacity-40"
                  >
                    {qp.label}
                  </button>
                ))}
              </div>
            )}

            {/* Chat Input Composer */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void sendPrompt(inputPrompt);
              }}
              className="p-3 bg-white border-t border-[#E5E7EB] pb-safe shrink-0"
            >
              <div className="flex items-end gap-2">
                <textarea
                  rows={2}
                  value={inputPrompt}
                  data-testid="ai-chat-input"
                  onChange={(e) => setInputPrompt(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      void sendPrompt(inputPrompt);
                    }
                  }}
                  placeholder={tx(
                    "Ask e.g. 'Summarize last 4 hours', 'Weekly team output', or 'What did Bob work on today?'...",
                    "输入问题，如：“总结过去4小时大家做了什么”、“本周全员效率周报”、“Alice今天在忙什么？”...",
                    "輸入問題，如：「總結過去4小時大家做了什麼」、「本週全員效率週報」、「Alice今天在忙什麼？」..."
                  )}
                  className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] text-xs text-[#09090B] placeholder:text-zinc-500 focus:outline-none focus:border-[#FF6600] resize-none"
                />
                {generating ? (
                  <button
                    type="button"
                    data-testid="ai-chat-stop-btn"
                    onClick={handleStopGeneration}
                    className="min-h-[44px] px-3.5 rounded-xl bg-rose-600 text-white text-xs font-bold hover:bg-rose-700 inline-flex items-center gap-1.5 shrink-0"
                  >
                    <Square className="w-3.5 h-3.5 fill-current" />
                    <span>{tx("Stop", "停止", "停止")}</span>
                  </button>
                ) : (
                  <button
                    type="submit"
                    data-testid="ai-chat-send-btn"
                    disabled={!inputPrompt.trim()}
                    className="min-h-[44px] px-4 rounded-xl bg-[#FF6600] text-white text-xs font-bold hover:bg-[#E55A00] disabled:opacity-40 inline-flex items-center gap-1.5 shrink-0"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{tx("Ask AI", "发送", "發送")}</span>
                  </button>
                )}
              </div>
            </form>
          </section>
        </div>
      )}
    </>
  );
}
