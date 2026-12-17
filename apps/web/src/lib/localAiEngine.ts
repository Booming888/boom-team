"use client";

import type {
  ChatCompletionMessageParam,
  InitProgressReport,
  MLCEngineInterface,
} from "@mlc-ai/web-llm";
import {
  AiLang,
  WorkspaceAiDigest,
  generateDeterministicAiResponse,
  serializeDigestForLlmPrompt,
} from "@pulselite/protocol";
import type { OrgMember } from "@pulselite/protocol";

export type LocalAiRuntimeMode = "webllm" | "ollama" | "instant";

export interface OpenSourceWebLlmModelSpec {
  id: string;
  name: string;
  license: string;
  approxDownloadLabel: string;
  vramMb: number;
  badgeEn: string;
  badgeZhCn: string;
  badgeZhTw: string;
  recommended?: boolean;
}

export const FREE_OPEN_SOURCE_WEBLLM_MODELS: ReadonlyArray<OpenSourceWebLlmModelSpec> = [
  {
    id: "Qwen2.5-1.5B-Instruct-q4f16_1-MLC",
    name: "Qwen 2.5 1.5B Instruct",
    license: "Apache-2.0",
    approxDownloadLabel: "~950 MB",
    vramMb: 1630,
    badgeEn: "Recommended · Best EN + 中文 accuracy",
    badgeZhCn: "推荐 · 中英文总结最准确",
    badgeZhTw: "推薦 · 中英文總結最準確",
    recommended: true,
  },
  {
    id: "Llama-3.2-1B-Instruct-q4f16_1-MLC",
    name: "Meta Llama 3.2 1B Instruct",
    license: "Llama 3.2 Open",
    approxDownloadLabel: "~720 MB",
    vramMb: 880,
    badgeEn: "Fast · Low memory executive summaries",
    badgeZhCn: "快速 · 低显存高响应速度",
    badgeZhTw: "快速 · 低顯存高回應速度",
  },
  {
    id: "Qwen2.5-0.5B-Instruct-q4f16_1-MLC",
    name: "Qwen 2.5 0.5B Instruct",
    license: "Apache-2.0",
    approxDownloadLabel: "~380 MB",
    vramMb: 945,
    badgeEn: "Compact · Quick first-time download",
    badgeZhCn: "轻量 · 首次下载极快（支持中文）",
    badgeZhTw: "輕量 · 首次下載極快（支援中文）",
  },
  {
    id: "SmolLM2-360M-Instruct-q4f16_1-MLC",
    name: "SmolLM2 360M Instruct",
    license: "Apache-2.0",
    approxDownloadLabel: "~250 MB",
    vramMb: 376,
    badgeEn: "Featherweight · Integrated GPUs",
    badgeZhCn: "超轻量 · 核显笔记本流畅运行",
    badgeZhTw: "超輕量 · 內顯筆電流暢執行",
  },
  {
    id: "gemma-2-2b-it-q4f16_1-MLC",
    name: "Google Gemma 2 2B Instruct",
    license: "Gemma Open",
    approxDownloadLabel: "~1.4 GB",
    vramMb: 1895,
    badgeEn: "Balanced · Crisp structured Markdown",
    badgeZhCn: "均衡 · 结构化报告清晰",
    badgeZhTw: "均衡 · 結構化報告清晰",
  },
  {
    id: "Llama-3.2-3B-Instruct-q4f16_1-MLC",
    name: "Meta Llama 3.2 3B Instruct",
    license: "Llama 3.2 Open",
    approxDownloadLabel: "~1.8 GB",
    vramMb: 2264,
    badgeEn: "Pro Depth · For 8GB+ workstations",
    badgeZhCn: "深度分析 · 适合 8GB+ 电脑",
    badgeZhTw: "深度分析 · 適合 8GB+ 電腦",
  },
];

export const DEFAULT_WEBLLM_MODEL_ID = FREE_OPEN_SOURCE_WEBLLM_MODELS[0].id;
export const DEFAULT_OLLAMA_BASE_URL = "http://127.0.0.1:11434";

export interface WebGpuSupportInfo {
  supported: boolean;
  adapterLabel: string;
  reason: string | null;
}

export interface ChatTurnHistoryItem {
  role: "user" | "assistant";
  content: string;
}

export interface StreamGenerationResult {
  content: string;
  engineLabel: string;
  tokensPerSec: number | null;
  elapsedMs: number;
}

interface MinimalGpuAdapter {
  info?: {
    vendor?: string;
    architecture?: string;
    device?: string;
    description?: string;
  };
}

interface MinimalNavigatorGpu {
  requestAdapter: () => Promise<MinimalGpuAdapter | null>;
}

let activeEngine: MLCEngineInterface | null = null;
let activeWorker: Worker | null = null;
let loadedModelId: string | null = null;
let loadingPromise: Promise<MLCEngineInterface> | null = null;
let loadingTargetModelId: string | null = null;

export function getLoadedWebLlmModelId(): string | null {
  return loadedModelId;
}

export async function probeWebGpuSupport(): Promise<WebGpuSupportInfo> {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return {
      supported: false,
      adapterLabel: "SSR",
      reason: "Browser environment not initialized.",
    };
  }
  const navWithGpu = navigator as Navigator & { gpu?: MinimalNavigatorGpu };
  if (!navWithGpu.gpu || typeof navWithGpu.gpu.requestAdapter !== "function") {
    return {
      supported: false,
      adapterLabel: "Unavailable",
      reason:
        "WebGPU is not exposed in this browser. Use Chrome 113+, Edge 113+, Brave, or Safari 18+, or use Instant Local Digest / Local Ollama.",
    };
  }
  try {
    const adapter = await navWithGpu.gpu.requestAdapter();
    if (!adapter) {
      return {
        supported: false,
        adapterLabel: "No GPU Adapter",
        reason:
          "No compatible WebGPU hardware adapter was found. Hardware acceleration may be disabled in browser settings.",
      };
    }
    const info = adapter.info;
    const parts = [info?.description, info?.device, info?.vendor, info?.architecture].filter(
      (x): x is string => typeof x === "string" && x.trim().length > 0
    );
    return {
      supported: true,
      adapterLabel: parts[0] || "WebGPU Ready",
      reason: null,
    };
  } catch (err) {
    return {
      supported: false,
      adapterLabel: "WebGPU Error",
      reason: err instanceof Error ? err.message : "Failed to initialize WebGPU adapter.",
    };
  }
}

export async function checkWebLlmModelCached(modelId: string): Promise<boolean> {
  if (typeof window === "undefined" || typeof caches === "undefined") return false;
  try {
    const webllm = await import("@mlc-ai/web-llm");
    return await webllm.hasModelInCache(modelId);
  } catch {
    return false;
  }
}

export async function clearWebLlmModelCache(modelId: string): Promise<void> {
  if (typeof window === "undefined") return;
  if (loadedModelId === modelId) {
    await unloadWebLlmModel();
  }
  const webllm = await import("@mlc-ai/web-llm");
  await webllm.deleteModelAllInfoInCache(modelId);
}

export async function unloadWebLlmModel(): Promise<void> {
  const eng = activeEngine;
  const wrk = activeWorker;
  activeEngine = null;
  activeWorker = null;
  loadedModelId = null;
  loadingPromise = null;
  loadingTargetModelId = null;
  try {
    if (eng) {
      await eng.unload();
    }
  } catch {
    // Ignore unload teardown errors
  }
  try {
    if (wrk) {
      wrk.terminate();
    }
  } catch {
    // Ignore worker termination errors
  }
}

export async function loadWebLlmModel(
  modelId: string,
  onProgress?: (report: InitProgressReport) => void
): Promise<MLCEngineInterface> {
  if (activeEngine && loadedModelId === modelId) {
    onProgress?.({ progress: 1, timeElapsed: 0, text: `Ready (${modelId})` });
    return activeEngine;
  }

  if (loadingPromise && loadingTargetModelId === modelId) {
    if (activeEngine && onProgress) {
      activeEngine.setInitProgressCallback(onProgress);
    }
    return loadingPromise;
  }

  const gpuInfo = await probeWebGpuSupport();
  if (!gpuInfo.supported) {
    throw new Error(
      gpuInfo.reason ||
        "WebGPU is not available in this browser. Switch to Instant Local Engine or Local Ollama."
    );
  }

  if (activeEngine && loadedModelId !== modelId) {
    await unloadWebLlmModel();
  }

  loadingTargetModelId = modelId;
  loadingPromise = (async () => {
    const webllm = await import("@mlc-ai/web-llm");
    const progressCb = (report: InitProgressReport) => {
      onProgress?.(report);
    };

    try {
      const worker = new Worker(new URL("./webllm.worker.ts", import.meta.url), {
        type: "module",
      });
      const workerEngine = await webllm.CreateWebWorkerMLCEngine(worker, modelId, {
        initProgressCallback: progressCb,
      });
      activeWorker = worker;
      activeEngine = workerEngine;
      loadedModelId = modelId;
      return workerEngine;
    } catch {
      // Fallback to main-thread WebGPU engine if module WebWorker initialization is restricted
      if (activeWorker) {
        try {
          activeWorker.terminate();
        } catch {
          // Ignore worker cleanup
        }
        activeWorker = null;
      }
      const directEngine = await webllm.CreateMLCEngine(modelId, {
        initProgressCallback: progressCb,
      });
      activeEngine = directEngine;
      loadedModelId = modelId;
      return directEngine;
    } finally {
      loadingPromise = null;
      loadingTargetModelId = null;
    }
  })();

  return loadingPromise;
}

export function interruptWebLlmGeneration(): void {
  if (activeEngine) {
    try {
      activeEngine.interruptGenerate();
    } catch {
      // Ignore interrupt race
    }
  }
}

/**
 * Enforces the Zero-Cloud-Storage invariant for Ollama endpoints:
 * Only loopback / LAN / private network addresses are permitted so employee
 * telemetry can never be transmitted to third-party remote cloud servers.
 */
export function validateLocalOllamaUrl(rawUrl: string): { ok: true; baseUrl: string } | { ok: false; error: string } {
  const trimmed = rawUrl.trim().replace(/\/+$/, "");
  if (!trimmed) {
    return { ok: false, error: "Enter a local Ollama URL such as http://127.0.0.1:11434." };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return { ok: false, error: "Ollama URL must use http:// or https://." };
    }
    const host = parsed.hostname.toLowerCase();
    const isLocalhost =
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "::1" ||
      host === "[::1]" ||
      host.endsWith(".local");
    const isPrivateLan =
      /^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host) ||
      /^192\.168\.\d{1,3}\.\d{1,3}$/.test(host) ||
      /^172\.(1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3}$/.test(host);

    if (!isLocalhost && !isPrivateLan) {
      return {
        ok: false,
        error:
          "Zero-Cloud Privacy Guard: Ollama endpoint must be on localhost (127.0.0.1) or your private LAN so telemetry never leaves your network.",
      };
    }
    return { ok: true, baseUrl: `${parsed.protocol}//${parsed.host}` };
  } catch {
    return { ok: false, error: "Invalid local Ollama URL format." };
  }
}

export async function probeOllamaModels(
  rawBaseUrl: string
): Promise<{ ok: true; models: string[]; baseUrl: string } | { ok: false; error: string }> {
  const check = validateLocalOllamaUrl(rawBaseUrl);
  if (!check.ok) return check;
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 3500);
    const res = await fetch(`${check.baseUrl}/api/tags`, {
      method: "GET",
      signal: ctrl.signal,
    });
    clearTimeout(timer);
    if (!res.ok) {
      return { ok: false, error: `Ollama returned HTTP ${res.status}.` };
    }
    const payload = (await res.json()) as { models?: Array<{ name?: string }> };
    const names = (payload.models ?? [])
      .map((m) => (typeof m.name === "string" ? m.name.trim() : ""))
      .filter(Boolean);
    return { ok: true, models: names, baseUrl: check.baseUrl };
  } catch {
    return {
      ok: false,
      error:
        "Could not reach local Ollama at 127.0.0.1:11434. Ensure Ollama is running with OLLAMA_ORIGINS=\"*\" or use the built-in Browser WebGPU Open-Source LLM.",
    };
  }
}

export interface RunLocalAiChatOptions {
  mode: LocalAiRuntimeMode;
  webllmModelId: string;
  ollamaBaseUrl: string;
  ollamaModelName: string;
  digest: WorkspaceAiDigest;
  userPrompt: string;
  history: ReadonlyArray<ChatTurnHistoryItem>;
  lang: AiLang;
  membersForIntent?: ReadonlyArray<OrgMember>;
  signal?: AbortSignal;
  onModelLoadProgress?: (report: InitProgressReport) => void;
  onTokenDelta?: (accumulatedText: string) => void;
}

export async function runLocalAiChatTurn(
  opts: RunLocalAiChatOptions
): Promise<StreamGenerationResult> {
  const startedMs = performance.now();

  if (opts.mode === "instant") {
    const deterministic = generateDeterministicAiResponse(
      opts.digest,
      opts.userPrompt,
      opts.lang,
      opts.membersForIntent
    );
    opts.onTokenDelta?.(deterministic);
    return {
      content: deterministic,
      engineLabel: "Instant Local Digest (0 MB · Offline)",
      tokensPerSec: null,
      elapsedMs: Math.max(1, Math.round(performance.now() - startedMs)),
    };
  }

  const { systemPrompt, contextBlock } = serializeDigestForLlmPrompt(opts.digest, opts.lang);
  const recentTurns = opts.history.slice(-4);
  const groundedUserMessage = [
    contextBlock,
    "",
    `MANAGER_REQUEST: ${opts.userPrompt}`,
  ].join("\n");

  if (opts.mode === "ollama") {
    const valid = validateLocalOllamaUrl(opts.ollamaBaseUrl);
    if (!valid.ok) {
      throw new Error(valid.error);
    }
    const model = opts.ollamaModelName.trim() || "llama3.2";
    const ollamaMessages = [
      { role: "system", content: systemPrompt },
      ...recentTurns.map((t) => ({ role: t.role, content: t.content })),
      { role: "user", content: groundedUserMessage },
    ];

    const res = await fetch(`${valid.baseUrl}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        messages: ollamaMessages,
        stream: true,
        options: {
          temperature: 0.2,
          num_predict: 950,
        },
      }),
      signal: opts.signal,
    });

    if (!res.ok || !res.body) {
      throw new Error(`Local Ollama HTTP ${res.status}. Verify model "${model}" is pulled.`);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let fullText = "";
    let evalCount = 0;

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        try {
          const parsed = JSON.parse(trimmed) as {
            message?: { content?: string };
            eval_count?: number;
          };
          const delta = parsed.message?.content ?? "";
          if (delta) {
            fullText += delta;
            opts.onTokenDelta?.(fullText);
          }
          if (typeof parsed.eval_count === "number") {
            evalCount = parsed.eval_count;
          }
        } catch {
          // Ignore partial NDJSON frame
        }
      }
    }

    const elapsedMs = Math.max(1, Math.round(performance.now() - startedMs));
    const tps = evalCount > 0 ? +(evalCount / (elapsedMs / 1000)).toFixed(1) : null;
    return {
      content:
        fullText.trim() ||
        generateDeterministicAiResponse(
          opts.digest,
          opts.userPrompt,
          opts.lang,
          opts.membersForIntent
        ),
      engineLabel: `Local Ollama · ${model}`,
      tokensPerSec: tps,
      elapsedMs,
    };
  }

  // Primary: In-Browser Open-Source WebLLM (WebGPU)
  const engine = await loadWebLlmModel(opts.webllmModelId, opts.onModelLoadProgress);
  const genStartMs = performance.now();

  const messages: ChatCompletionMessageParam[] = [
    { role: "system", content: systemPrompt },
    ...recentTurns.map(
      (t): ChatCompletionMessageParam => ({
        role: t.role,
        content: t.content,
      })
    ),
    { role: "user", content: groundedUserMessage },
  ];

  const onAbort = () => {
    interruptWebLlmGeneration();
  };
  opts.signal?.addEventListener("abort", onAbort, { once: true });

  let fullText = "";
  let approxChunks = 0;
  try {
    const stream = await engine.chat.completions.create({
      messages,
      stream: true,
      temperature: 0.25,
      top_p: 0.9,
      max_tokens: 950,
    });

    for await (const chunk of stream) {
      if (opts.signal?.aborted) break;
      const delta = chunk.choices[0]?.delta?.content ?? "";
      if (delta) {
        fullText += delta;
        approxChunks += 1;
        opts.onTokenDelta?.(fullText);
      }
    }
  } finally {
    opts.signal?.removeEventListener("abort", onAbort);
  }

  // Strip any accidental <think>...</think> empty tags emitted by reasoning-tuned weights
  const cleanedText = fullText.replace(/<think>\s*<\/think>/gi, "").trim();
  const genElapsedMs = Math.max(1, Math.round(performance.now() - genStartMs));
  const tps = approxChunks > 2 ? +(approxChunks / (genElapsedMs / 1000)).toFixed(1) : null;
  const spec = FREE_OPEN_SOURCE_WEBLLM_MODELS.find((m) => m.id === opts.webllmModelId);

  return {
    content:
      cleanedText ||
      generateDeterministicAiResponse(
        opts.digest,
        opts.userPrompt,
        opts.lang,
        opts.membersForIntent
      ),
    engineLabel: `WebGPU · ${spec?.name ?? opts.webllmModelId}`,
    tokensPerSec: tps,
    elapsedMs: Math.max(1, Math.round(performance.now() - startedMs)),
  };
}
