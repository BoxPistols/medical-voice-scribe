"use client";

import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { createPortal } from "react-dom";
import { useFocusTrap } from "@/hooks/useFocusTrap";
import type { SoapNote, ModelId, TokenUsage } from "./api/analyze/types";
import { AVAILABLE_MODELS, DEFAULT_MODEL } from "./api/analyze/types";
import {
  ArrowDownTrayIcon,
  ArrowLeftIcon,
  ArrowPathIcon,
  ArrowRightIcon,
  ArrowUpTrayIcon,
  Bars3Icon,
  CheckCircleIcon,
  ChevronDownIcon,
  ClipboardDocumentIcon,
  ClockIcon,
  CloudArrowDownIcon,
  Cog6ToothIcon,
  ComputerDesktopIcon,
  CpuChipIcon,
  DocumentChartBarIcon,
  DocumentDuplicateIcon,
  DocumentIcon,
  DocumentTextIcon,
  ExclamationTriangleIcon,
  InformationCircleIcon,
  MicrophoneIcon,
  MoonIcon,
  PauseIcon,
  PlayCircleIcon,
  PlayIcon,
  PuzzlePieceIcon,
  QuestionMarkCircleIcon,
  SparklesIcon,
  SpeakerWaveIcon,
  StopIcon,
  SunIcon,
  SwatchIcon,
  TrashIcon,
  UserCircleIcon,
  XCircleIcon,
  XMarkIcon,
} from "@heroicons/react/24/outline";
import { StopIcon as StopIconSolid } from "@heroicons/react/24/solid";
import ChatSupportWidget from "./components/ChatSupportWidget";
import StatusBadge from "./components/StatusBadge";
import ErrorAlert from "./components/ErrorAlert";
import EmptyState from "./components/EmptyState";
import AnalysisProgress from "./components/AnalysisProgress";
import SummaryCard from "./components/SummaryCard";
import PatientInfoCard from "./components/PatientInfoCard";
import SOAPSectionWrapper from "./components/SOAPSectionWrapper";
import { formatElapsedTime as formatElapsedTimeHelper, buildSpeechText, getVoiceForLanguage } from "@/lib/audioHelpers";
import { buildCsvContent, validateImportFile, validateImportData } from "@/lib/fileHelpers";
import { processRecognizedText } from "@/lib/textProcessor";
import { cycleTheme, getLayoutPresetWidth, buildCopySectionS, buildCopySectionO, buildCopySectionA, buildCopySectionP } from "@/lib/uiHelpers";
import ModeSwitcher, { type AppMode } from "./components/ModeSwitcher";
import ClockMode from "./components/ClockMode";
import VoiceRecorderMode from "./components/VoiceRecorderMode";
import MoodJournalMode from "./components/MoodJournalMode";
import BreatheMode from "./components/BreatheMode";
import SymptomCheckerMode from "./components/SymptomCheckerMode";
import HealthCoachMode from "./components/HealthCoachMode";
import MoveMode from "./components/MoveMode";
import MentoringMode from "./components/MentoringMode";
import SessionDrawer from "./components/SessionDrawer";
import type { RecordStore as RecordStoreType } from "@/lib/recordStore";
import { SAMPLE_INTERVIEWS } from "@/lib/sampleInterviews";
import { THEME_STORAGE_KEY } from "@/lib/theme";
import { STORYBOOK_URL } from "@/lib/siteLinks";
import {
  loadStore,
  addSession,
  updateSession,
  getActiveSession,
  resetToInitialStore,
  isFirstVisit,
  saveStore,
} from "@/lib/recordStore";

// 各モードのヘッダー見出し（タイトル・サブタイトル）— AppMode を網羅
const MODE_HEADER: Record<AppMode, { title: string; subtitle: string }> = {
  medical: { title: "Medical Voice Scribe", subtitle: "AI音声問診・カルテ自動生成" },
  symptom: { title: "症状チェッカー", subtitle: "AI症状トリアージ・受診の目安" },
  coach: { title: "ヘルスコーチ", subtitle: "からだ・こころのAIウェルネスコーチ" },
  mood: { title: "気分ジャーナル", subtitle: "気分・活力の記録とAIふりかえり" },
  breathe: { title: "呼吸・瞑想", subtitle: "ガイド付き呼吸・瞑想タイマー" },
  move: { title: "体を動かす", subtitle: "カメラ姿勢トラッキング・運動" },
  voice: { title: "Voice Memo", subtitle: "録音・整理・要約" },
  mentoring: { title: "Mentoring", subtitle: "ポジティブ心理学メンタルコーチング" },
  clock: { title: "Clock", subtitle: "フルスクリーン時計" },
};

// ヘルプ本文が用意されているモード（新モードはここに無いので medical にフォールバック）
const HELP_TAB_MODES: AppMode[] = ["medical", "clock", "voice"];
const helpTabFor = (mode: AppMode): AppMode =>
  HELP_TAB_MODES.includes(mode) ? mode : "medical";

// Custom Keyboard Icon Component
const KeyboardIcon = ({ className }: { className?: string }) => (
  <svg
    className={className}
    fill="none"
    viewBox="0 0 24 24"
    stroke="currentColor"
    strokeWidth="2"
    aria-hidden="true"
  >
    <rect x="2" y="6" width="20" height="12" rx="2" />
    <path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M6 12h.01M18 12h.01M10 12h.01M14 12h.01M8 15h8" />
  </svg>
);

// Types for Shortcuts
type ActionId =
  | "toggleRecording"
  | "analyze"
  | "clear"
  | "toggleSpeech"
  | "increaseSpeechRate"
  | "decreaseSpeechRate"
  | "import"
  | "exportJson"
  | "exportCsv"
  | "themeLight"
  | "themeDark"
  | "themeSystem"
  | "layoutLeft"
  | "layoutEqual"
  | "layoutRight"
  | "toggleSettings"
  | "toggleHelp"
  | "toggleChat";

interface ShortcutKey {
  key: string;
  ctrl?: boolean; // Ctrl or Cmd on Mac
  alt?: boolean;
  shift?: boolean;
  meta?: boolean; // Windows key on Windows
}

type ShortcutGroup = "basic" | "speech" | "file" | "theme" | "layout" | "other";

interface ShortcutDef {
  id: ActionId;
  label: string;
  default: ShortcutKey;
  modifierDefault?: ShortcutKey;
  group: ShortcutGroup;
}

const SHORTCUT_GROUPS: { id: ShortcutGroup; label: string }[] = [
  { id: "basic", label: "基本操作" },
  { id: "speech", label: "音声読み上げ" },
  { id: "file", label: "ファイル" },
  { id: "theme", label: "テーマ" },
  { id: "layout", label: "レイアウト" },
  { id: "other", label: "その他" },
];

// Tooltip positioning constants
const TOOLTIP_EDGE_PADDING = 60;
const TOOLTIP_VERTICAL_OFFSET = 8;
const TOOLTIP_ESTIMATED_HEIGHT = 32;

// Estimated JSON size for streaming progress calculation (typically 2000-4000 chars)
const ESTIMATED_RESPONSE_SIZE = 3000;

const SHORTCUT_DEFS: ShortcutDef[] = [
  {
    id: "toggleRecording",
    label: "録音開始/停止",
    default: { key: "r" },
    modifierDefault: { key: "r", ctrl: true },
    group: "basic",
  },
  {
    id: "analyze",
    label: "カルテ生成",
    default: { key: "a" },
    modifierDefault: { key: "a", ctrl: true },
    group: "basic",
  },
  { id: "clear", label: "すべてクリア", default: { key: "c" }, group: "basic" },
  {
    id: "toggleSpeech",
    label: "開始/停止",
    default: { key: "p" },
    modifierDefault: { key: "p", ctrl: true },
    group: "speech",
  },
  {
    id: "increaseSpeechRate",
    label: "速度を上げる",
    default: { key: "=" },
    group: "speech",
  },
  {
    id: "decreaseSpeechRate",
    label: "速度を下げる",
    default: { key: "-" },
    group: "speech",
  },
  { id: "import", label: "インポート", default: { key: "i" }, group: "file" },
  { id: "exportJson", label: "JSON", default: { key: "j" }, group: "file" },
  { id: "exportCsv", label: "CSV", default: { key: "e" }, group: "file" },
  { id: "themeLight", label: "ライト", default: { key: "l" }, group: "theme" },
  { id: "themeDark", label: "ダーク", default: { key: "d" }, group: "theme" },
  { id: "themeSystem", label: "自動", default: { key: "m" }, group: "theme" },
  { id: "layoutLeft", label: "左重視", default: { key: "1" }, group: "layout" },
  { id: "layoutEqual", label: "均等", default: { key: "2" }, group: "layout" },
  {
    id: "layoutRight",
    label: "右重視",
    default: { key: "3" },
    group: "layout",
  },
  {
    id: "toggleSettings",
    label: "ショートカット設定",
    default: { key: "k" },
    group: "other",
  },
  { id: "toggleHelp", label: "ヘルプ", default: { key: "h" }, group: "other" },
  {
    id: "toggleChat",
    label: "チャット開閉",
    default: { key: "k", ctrl: true, shift: true },
    group: "other",
  },
];

// Constants
const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10MB

// Helper functions
const getTimestampForFilename = (): string => {
  // Returns format: 2026-02-03T14-30-45
  return new Date().toISOString().split(".")[0].replace(/:/g, "-");
};

const escapeCsvCell = (value: unknown): string => {
  return `"${String(value).replace(/"/g, '""')}"`;
};

// Web Speech API type definitions
interface SpeechRecognitionEvent {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: {
      isFinal: boolean;
      [index: number]: {
        transcript: string;
      };
    };
  };
}

interface SpeechRecognitionInstance {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechRecognitionEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

interface SpeechRecognitionConstructor {
  new (): SpeechRecognitionInstance;
}

interface IWindow extends Window {
  webkitSpeechRecognition: SpeechRecognitionConstructor;
  SpeechRecognition: SpeechRecognitionConstructor;
}

// Helper to detect platform
const isMacPlatform = (): boolean => {
  if (typeof navigator === "undefined") return false;
  // Check both userAgent and platform for better compatibility
  return (
    /Mac|iPod|iPhone|iPad/.test(navigator.platform) ||
    /Mac|iPhone|iPad|iPod/.test(navigator.userAgent)
  );
};

// Helper to get platform-specific defaults
const getPlatformDefaultShortcuts = (
  useModifiers: boolean = false
): Record<ActionId, ShortcutKey> => {
  const isMac = isMacPlatform();

  return SHORTCUT_DEFS.reduce((acc, def) => {
    // If useModifiers is true and a modifierDefault exists, use it. Otherwise use default.
    const sourceKey =
      useModifiers && def.modifierDefault ? def.modifierDefault : def.default;
    const key = { ...sourceKey };

    // Swap Ctrl for Meta on Mac for actions defined with Ctrl
    if (isMac && key.ctrl) {
      key.ctrl = false;
      key.meta = true;
    }
    return { ...acc, [def.id]: key };
  }, {} as Record<ActionId, ShortcutKey>);
};

// Shortcut helper
const formatShortcut = (
  shortcut: ShortcutKey | undefined,
  compact: boolean = false
): string => {
  if (!shortcut) return "-";

  const isMac = isMacPlatform();
  const parts = [];

  if (shortcut.meta) parts.push(isMac ? "Cmd" : "Win");
  if (shortcut.ctrl) parts.push("Ctrl");
  if (shortcut.alt) parts.push(isMac ? "Opt" : "Alt");
  if (shortcut.shift) parts.push("Shift");

  let keyDisplay = shortcut.key.toUpperCase();
  if (keyDisplay === "") keyDisplay = "Space";
  parts.push(keyDisplay);

  return compact ? parts.join("+") : parts.join(" + ");
};

// Sample medical interview texts for quick insertion

// モード切替ショートカット用の順序定義
const MODE_ORDER: AppMode[] = [
  "medical",
  "symptom",
  "coach",
  "mood",
  "breathe",
  "move",
  "voice",
  "mentoring",
  "clock",
];

export default function Home() {
  // App mode
  const [appMode, setAppMode] = useState<AppMode>("medical");

  const [isRecording, setIsRecording] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<SoapNote | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mounted, setMounted] = useState(false);

  // Streaming state
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingText, setStreamingText] = useState("");
  const [analysisProgress, setAnalysisProgress] = useState(0); // 0-100

  // Token usage state
  const [tokenUsage, setTokenUsage] = useState<TokenUsage | null>(null);

  // Resizable layout state (PC)
  const [leftWidth, setLeftWidth] = useState(50); // percentage
  const [isResizing, setIsResizing] = useState(false);
  const [isLargeScreen, setIsLargeScreen] = useState(false);
  const [isTransitioning, setIsTransitioning] = useState(false);

  // Accordion state (Mobile)
  const [activePanel, setActivePanel] = useState<"transcript" | "result">(
    "transcript"
  );

  // Text-to-speech state
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [showSpeechSettings, setShowSpeechSettings] = useState(false);
  const [speechRate, setSpeechRate] = useState(1.0);
  const [availableVoices, setAvailableVoices] = useState<
    SpeechSynthesisVoice[]
  >([]);
  const [selectedVoiceIndex, setSelectedVoiceIndex] = useState<number>(0);

  // Export/Import state
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [showSampleMenu, setShowSampleMenu] = useState(false);
  const [showExportPreview, setShowExportPreview] = useState(false);
  const [exportPreviewData, setExportPreviewData] = useState<{
    type: "json" | "csv";
    content: string;
    filename: string;
  } | null>(null);

  // Help modal state
  const [showHelp, setShowHelp] = useState(false);
  const [helpTab, setHelpTab] = useState<AppMode>("medical");
  const [showOnboardingVideo, setShowOnboardingVideo] = useState(false);

  // Theme and settings state
  const [theme, setTheme] = useState<"light" | "dark" | "system">("system");

  // Clock and timer state
  const [currentTime, setCurrentTime] = useState<Date>(new Date());
  const [showClock, setShowClock] = useState(true);
  const [recordingStartTime, setRecordingStartTime] = useState<Date | null>(null);
  const [recordingElapsed, setRecordingElapsed] = useState(0);

  // AI Model selection state
  const [selectedModel, setSelectedModel] = useState<ModelId>(DEFAULT_MODEL);

  // チャット開閉状態
  const [isChatOpen, setIsChatOpen] = useState(false);

  // セッション管理
  const [recordStore, setRecordStore] = useState<RecordStoreType>(() => loadStore());
  const [isSessionDrawerOpen, setIsSessionDrawerOpen] = useState(false);

  // レート制限の使用状況
  const [usageStatus, setUsageStatus] = useState<Record<string, { count: number; limit: number; remaining: number }>>({});
  // サーバーにキーがあるモデルだけをセレクタに出す。
  // 未設定のモデルを出すと、選んだ瞬間に503になるだけで理由が分からない。
  // 取得前は全部出す(サーバー側でも弾かれるので、選べないよりは選べたほうがまし)
  const [configuredModelIds, setConfiguredModelIds] = useState<string[] | null>(null);

  const selectableModels = useMemo(
    () => (configuredModelIds === null ? AVAILABLE_MODELS : AVAILABLE_MODELS.filter((m) => configuredModelIds.includes(m.id))),
    [configuredModelIds],
  );

  const fetchUsageStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/usage-status');
      if (!res.ok) return;
      const data: { modelId: string; count: number; limit: number; remaining: number; configured?: boolean }[] = await res.json();
      const map: Record<string, { count: number; limit: number; remaining: number }> = {};
      data.forEach((d) => { map[d.modelId] = { count: d.count, limit: d.limit, remaining: d.remaining }; });
      setConfiguredModelIds(data.filter((d) => d.configured !== false).map((d) => d.modelId));
      setUsageStatus(map);
    } catch {
      // 取得失敗時は無視
    }
  }, []);

  // Shortcuts state
  const [useModifiers, setUseModifiers] = useState(true); // Default to true (Command+R etc)
  const [shortcuts, setShortcuts] = useState<Record<ActionId, ShortcutKey>>(
    () => {
      // Initial state will be updated in useEffect
      return SHORTCUT_DEFS.reduce(
        (acc, def) => ({ ...acc, [def.id]: def.default }),
        {} as Record<ActionId, ShortcutKey>
      );
    }
  );
  const [showShortcutsModal, setShowShortcutsModal] = useState(false);
  const [editingShortcutId, setEditingShortcutId] = useState<ActionId | null>(
    null
  );

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const speechCurrentIndexRef = useRef<number>(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const speechSynthesisRef = useRef<SpeechSynthesisUtterance | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const sampleMenuButtonRef = useRef<HTMLDivElement>(null);

  // Portal tooltip state
  const [tooltip, setTooltip] = useState<{
    text: string;
    x: number;
    y: number;
    position: "top" | "bottom";
  } | null>(null);
  const tooltipTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // 前回保存した値を追跡するref（自動保存の変更検知用）
  const lastSavedRef = useRef<{ transcript: string; result: SoapNote | null; tokenUsage: TokenUsage | null }>({
    transcript: "", result: null, tokenUsage: null,
  });

  // Help modal focus trap refs
  const helpModalRef = useRef<HTMLDivElement>(null);
  useFocusTrap(helpModalRef, showHelp);

  const hideTooltip = useCallback(() => {
    if (tooltipTimeoutRef.current) {
      clearTimeout(tooltipTimeoutRef.current);
    }
    tooltipTimeoutRef.current = setTimeout(() => {
      setTooltip(null);
      tooltipTimeoutRef.current = null;
    }, 50);
  }, []);

  // Global tooltip event delegation (Portal-based to escape overflow:hidden)
  useEffect(() => {
    const SELECTOR = "[data-tooltip], [data-tooltip-bottom]";

    const showTooltip = (e: MouseEvent) => {
      const target = (e.target as HTMLElement).closest?.(SELECTOR) as HTMLElement | null;
      if (!target) return;
      if (tooltipTimeoutRef.current) {
        clearTimeout(tooltipTimeoutRef.current);
        tooltipTimeoutRef.current = null;
      }
      const preferBottom = target.hasAttribute("data-tooltip-bottom");
      const text = target.getAttribute(preferBottom ? "data-tooltip-bottom" : "data-tooltip");
      if (!text) return;
      const rect = target.getBoundingClientRect();
      const x = Math.max(TOOLTIP_EDGE_PADDING, Math.min(window.innerWidth - TOOLTIP_EDGE_PADDING, rect.left + rect.width / 2));

      // Determine position with boundary clamping
      const position: "top" | "bottom" = (function() {
        const initial = preferBottom ? "bottom" : "top";
        if (initial === "top" && rect.top - TOOLTIP_VERTICAL_OFFSET - TOOLTIP_ESTIMATED_HEIGHT < TOOLTIP_VERTICAL_OFFSET) {
          return "bottom";
        } else if (initial === "bottom" && rect.bottom + TOOLTIP_VERTICAL_OFFSET + TOOLTIP_ESTIMATED_HEIGHT > window.innerHeight - TOOLTIP_VERTICAL_OFFSET) {
          return "top";
        }
        return initial;
      })();
      const y = position === "bottom" ? rect.bottom + TOOLTIP_VERTICAL_OFFSET : rect.top - TOOLTIP_VERTICAL_OFFSET;

      setTooltip({ text, x, y, position });
    };

    const handleOut = (e: MouseEvent) => {
      const related = e.relatedTarget as HTMLElement | null;
      if (related?.closest?.(SELECTOR)) return;
      hideTooltip();
    };

    const handleScroll = () => setTooltip(null);

    document.addEventListener("mouseover", showTooltip, true);
    document.addEventListener("mouseout", handleOut, true);
    document.addEventListener("scroll", handleScroll, true);
    return () => {
      document.removeEventListener("mouseover", showTooltip, true);
      document.removeEventListener("mouseout", handleOut, true);
      document.removeEventListener("scroll", handleScroll, true);
      if (tooltipTimeoutRef.current) clearTimeout(tooltipTimeoutRef.current);
    };
  }, [hideTooltip]);

  // Theme management - Load from localStorage
  useEffect(() => {
    const savedTheme = localStorage.getItem(THEME_STORAGE_KEY) as
      | "light"
      | "dark"
      | "system"
      | null;
    if (savedTheme) {
      setTheme(savedTheme);
    }

    // Load modifier setting
    const savedUseModifiers = localStorage.getItem(
      "medical-scribe-use-modifiers"
    );
    if (savedUseModifiers !== null) {
      setUseModifiers(savedUseModifiers === "true");
    }

    // Load app mode setting
    const savedMode = localStorage.getItem("medical-scribe-app-mode") as AppMode | null;
    if (savedMode && Object.prototype.hasOwnProperty.call(MODE_HEADER, savedMode)) {
      setAppMode(savedMode);
    }

    // Load AI model setting
    const savedModel = localStorage.getItem(
      "medical-scribe-model"
    ) as ModelId | null;
    if (savedModel && AVAILABLE_MODELS.some((m) => m.id === savedModel)) {
      setSelectedModel(savedModel);
    }
  }, []);

  // Save modifier setting
  useEffect(() => {
    localStorage.setItem("medical-scribe-use-modifiers", String(useModifiers));
  }, [useModifiers]);

  // Save AI model setting
  useEffect(() => {
    localStorage.setItem("medical-scribe-model", selectedModel);
  }, [selectedModel]);

  // recordStore永続化は各操作関数(addSession, updateSession等)内で行われるため、
  // ここでの重複保存は不要（削除済み）

  // アクティブセッションに現在のデータを保存（functional updateでstale closure回避）
  const saveCurrentSession = useCallback(() => {
    setRecordStore((currentStore) => {
      const active = getActiveSession(currentStore);
      if (!active) return currentStore;
      return updateSession(currentStore, active.id, {
        transcript,
        soapNote: result,
        tokenUsage,
      });
    });
  }, [transcript, result, tokenUsage]);

  // セッション初期化
  useEffect(() => {
    // 全削除後などで空になっていたらサンプル入りの初期状態に戻す
    if (recordStore.sessions.length === 0) {
      setRecordStore(resetToInitialStore());
      return;
    }
    // 初回はサンプル入りの状態をそのまま保存する。
    // 保存しないと再読み込みのたびにIDと時刻が作り直され、「5分前」が毎回リセットされる
    if (isFirstVisit()) {
      saveStore(recordStore);
    }
    // アクティブセッションのデータを復元
    const active = getActiveSession(recordStore);
    if (active) {
      if (active.transcript && !transcript) setTranscript(active.transcript);
      if (active.soapNote && !result) setResult(active.soapNote);
      if (active.tokenUsage && !tokenUsage) setTokenUsage(active.tokenUsage);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []); // mount時のみ

  // 自動保存: 変更検知にはrefを使い、stale closureを回避
  useEffect(() => {
    const prev = lastSavedRef.current;
    if (prev.transcript === transcript && prev.result === result && prev.tokenUsage === tokenUsage) return;

    const id = setTimeout(() => {
      setRecordStore((currentStore) => {
        const active = getActiveSession(currentStore);
        if (!active) return currentStore;
        const updated = updateSession(currentStore, active.id, {
          transcript,
          soapNote: result,
          tokenUsage,
        });
        lastSavedRef.current = { transcript, result, tokenUsage };
        return updated;
      });
    }, 1000);
    return () => clearTimeout(id);
  }, [transcript, result, tokenUsage]);

  // セッション切り替え時のデータ復元
  // TODO: chatHistoryの保存・復元はChatSupportWidget内部で管理されているため、
  // コンポーネントからメッセージを公開するAPIが必要
  const handleSessionSwitch = useCallback((newStore: RecordStoreType) => {
    setRecordStore(newStore);
    const active = getActiveSession(newStore);
    if (active) {
      setTranscript(active.transcript);
      setResult(active.soapNote);
      setTokenUsage(active.tokenUsage);
      setError(null);
      setStreamingText("");
      // lastSavedRefも更新して不要な自動保存を防止
      lastSavedRef.current = {
        transcript: active.transcript,
        result: active.soapNote,
        tokenUsage: active.tokenUsage,
      };
    } else {
      setTranscript("");
      setResult(null);
      setTokenUsage(null);
      lastSavedRef.current = { transcript: "", result: null, tokenUsage: null };
    }
  }, []);

  // マウント時に使用状況を取得
  useEffect(() => {
    fetchUsageStatus();
  }, [fetchUsageStatus]);

  // Save app mode setting & stop medical recognition when leaving medical mode
  const isRecordingRef = useRef(isRecording);
  isRecordingRef.current = isRecording;

  useEffect(() => {
    localStorage.setItem("medical-scribe-app-mode", appMode);
    if (appMode !== "medical") {
      // Stop medical mode's speech recognition so it doesn't conflict
      if (recognitionRef.current) {
        recognitionRef.current.stop();
      }
      if (isRecordingRef.current) {
        setIsRecording(false);
        setRecordingStartTime(null);
        setRecordingElapsed(0);
      }
      // 診療サポートチャットを閉じる
      setIsChatOpen(false);
    }
  }, [appMode]);

  // Clock update - every second
  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTime(new Date());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Recording elapsed time update
  useEffect(() => {
    let timer: NodeJS.Timeout | null = null;
    if (isRecording && recordingStartTime) {
      timer = setInterval(() => {
        const elapsed = Math.floor((Date.now() - recordingStartTime.getTime()) / 1000);
        setRecordingElapsed(elapsed);
      }, 1000);
    }
    return () => {
      if (timer) clearInterval(timer);
    };
  }, [isRecording, recordingStartTime]);

  // Load/Save clock visibility setting
  useEffect(() => {
    const savedShowClock = localStorage.getItem("medical-scribe-show-clock");
    if (savedShowClock !== null) {
      setShowClock(savedShowClock === "true");
    }
  }, []);

  // Check for first-time user to show onboarding video
  useEffect(() => {
    const onboardingSeen = localStorage.getItem("medical-scribe-onboarding-seen");
    if (!onboardingSeen) {
      localStorage.setItem("medical-scribe-onboarding-seen", "true");
      setShowOnboardingVideo(true);
    }
  }, []);

  useEffect(() => {
    localStorage.setItem("medical-scribe-show-clock", String(showClock));
  }, [showClock]);

  // Theme management - Apply theme
  useEffect(() => {
    const applyTheme = () => {
      const root = document.documentElement;

      if (theme === "system") {
        const prefersDark = window.matchMedia(
          "(prefers-color-scheme: dark)"
        ).matches;
        if (prefersDark) {
          root.setAttribute("data-theme", "dark");
        } else {
          root.removeAttribute("data-theme");
        }
      } else if (theme === "dark") {
        root.setAttribute("data-theme", "dark");
      } else {
        root.removeAttribute("data-theme");
      }

      localStorage.setItem(THEME_STORAGE_KEY, theme);
    };

    applyTheme();

    const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
    const handleChange = () => {
      if (theme === "system") {
        applyTheme();
      }
    };

    mediaQuery.addEventListener("change", handleChange);
    return () => mediaQuery.removeEventListener("change", handleChange);
  }, [theme]);

  // Shortcuts management - Load/Save
  useEffect(() => {
    // Clear old legacy shortcuts
    localStorage.removeItem("medical-scribe-shortcuts");
    localStorage.removeItem("medical-scribe-shortcuts-v2");
    localStorage.removeItem("medical-scribe-shortcuts-v3");

    const savedShortcuts = localStorage.getItem("medical-scribe-shortcuts-v4");
    const defaults = getPlatformDefaultShortcuts(useModifiers);

    if (savedShortcuts) {
      try {
        const parsed = JSON.parse(savedShortcuts);
        // Merge saved shortcuts with defaults to ensure all actions have a shortcut
        // If the saved shortcuts don't match the current mode (modifiers vs simple), we might want to reset
        // For now, we trust the user's saved preferences if they exist, but apply defaults for missing keys
        setShortcuts({ ...defaults, ...parsed });
      } catch (e) {
        console.error("Failed to parse shortcuts:", e);
        setShortcuts(defaults);
      }
    } else {
      setShortcuts(defaults);
    }
  }, [useModifiers]); // Re-load defaults when useModifiers changes

  useEffect(() => {
    localStorage.setItem(
      "medical-scribe-shortcuts-v4",
      JSON.stringify(shortcuts)
    );
  }, [shortcuts]);

  // Close shortcuts modal with Escape key
  useEffect(() => {
    if (!showShortcutsModal) return;

    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setShowShortcutsModal(false);
        setEditingShortcutId(null);
      }
    };

    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, [showShortcutsModal]);

  // Close help modal with Escape key
  useEffect(() => {
    if (!showHelp) return;

    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setShowHelp(false);
      }
    };

    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, [showHelp]);

  useEffect(() => {
    setMounted(true);

    // Check screen size for responsive layout
    const checkScreenSize = () => {
      setIsLargeScreen(window.innerWidth >= 1024);
    };

    checkScreenSize();
    window.addEventListener("resize", checkScreenSize);

    const { webkitSpeechRecognition, SpeechRecognition } =
      window as unknown as IWindow;
    const Recognition = SpeechRecognition || webkitSpeechRecognition;

    if (Recognition) {
      const recognition = new Recognition();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang = "ja-JP";

      recognition.onresult = (event: SpeechRecognitionEvent) => {
        let finalTranscript = "";
        for (let i = event.resultIndex; i < event.results.length; ++i) {
          if (event.results[i].isFinal) {
            finalTranscript += event.results[i][0].transcript;
          }
        }
        if (finalTranscript) {
          const processed = processRecognizedText(finalTranscript);
          setTranscript((prev) => prev + processed + "。\n");
        }
      };

      recognition.onerror = (event) => {
        // "no-speech" and "aborted" are normal during stop/restart cycles
        if (event.error !== "no-speech" && event.error !== "aborted") {
          console.warn("Medical recognition error:", event.error);
        }
      };

      recognition.onend = () => {
        // Auto-restart if we're still supposed to be recording
        // recognitionRef.current === recognition ensures we don't restart a stale instance
        if (recognitionRef.current === recognition) {
          setIsRecording((recording) => {
            if (recording) {
              try {
                recognition.start();
              } catch {
                // already started or being disposed
              }
            }
            return recording;
          });
        }
      };

      recognitionRef.current = recognition;
    }

    // Load available voices for text-to-speech
    const loadVoices = () => {
      const voices = window.speechSynthesis.getVoices();
      const japaneseVoices = voices.filter((voice) =>
        voice.lang.startsWith("ja")
      );
      setAvailableVoices(japaneseVoices);
      if (japaneseVoices.length > 0 && selectedVoiceIndex === 0) {
        setSelectedVoiceIndex(0);
      }
    };

    loadVoices();
    // Voices may load asynchronously
    if (window.speechSynthesis.onvoiceschanged !== undefined) {
      window.speechSynthesis.onvoiceschanged = loadVoices;
    }

    return () => {
      window.removeEventListener("resize", checkScreenSize);
      if (recognitionRef.current) {
        recognitionRef.current.stop();
        recognitionRef.current = null;
      }
      // Stop speech synthesis on unmount
      if (window.speechSynthesis) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  // Close modals on Escape key
  useEffect(() => {
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (showHelp) {
          setShowHelp(false);
        } else if (showExportPreview) {
          setShowExportPreview(false);
          setExportPreviewData(null);
        }
      }
    };

    document.addEventListener("keydown", handleEscape);
    return () => document.removeEventListener("keydown", handleEscape);
  }, [showHelp, showExportPreview]);

  // Close export menu / sample menu when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as HTMLElement;
      if (showExportMenu) {
        if (!target.closest("[data-export-menu]")) {
          setShowExportMenu(false);
        }
      }
      if (showSampleMenu) {
        if (!target.closest("[data-sample-menu]")) {
          setShowSampleMenu(false);
        }
      }
    };

    document.addEventListener("click", handleClickOutside);
    return () => {
      document.removeEventListener("click", handleClickOutside);
    };
  }, [showExportMenu, showSampleMenu]);

  const toggleRecording = () => {
    if (isRecording) {
      recognitionRef.current?.stop();
      setRecordingStartTime(null);
      setRecordingElapsed(0);
    } else {
      recognitionRef.current?.start();
      setRecordingStartTime(new Date());
      setRecordingElapsed(0);
    }
    setIsRecording(!isRecording);
  };

  // Format time as HH:MM:SS
  const formatTime = (date: Date): string => {
    return date.toLocaleTimeString("ja-JP", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    });
  };

  // Format elapsed time as MM:SS or HH:MM:SS
  const formatElapsedTime = formatElapsedTimeHelper;

  const handleAnalyze = async () => {
    if (!transcript) return;
    setLoading(true);
    setIsStreaming(true);
    setStreamingText("");
    setError(null);
    setResult(null);
    setTokenUsage(null);
    setAnalysisProgress(0);

    try {
      const res = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: transcript,
          stream: true,
          model: selectedModel,
        }),
      });

      if (!res.ok) {
        const errorData = await res.json();
        setError(errorData.error || "APIエラーが発生しました");
        setIsStreaming(false);
        setLoading(false);
        setAnalysisProgress(0);
        return;
      }

      // API connection established
      setAnalysisProgress(10);

      const reader = res.body?.getReader();
      if (!reader) {
        setError("ストリーミングレスポンスの取得に失敗しました");
        setIsStreaming(false);
        setLoading(false);
        setAnalysisProgress(0);
        return;
      }

      const decoder = new TextDecoder();
      let accumulatedText = "";
      let buffer = ""; // Buffer for incomplete SSE lines
      let streamCompleted = false;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        const chunk = decoder.decode(value, { stream: true });
        buffer += chunk;

        // Split by double newline (SSE message delimiter)
        const messages = buffer.split("\n\n");
        // Keep the last incomplete message in the buffer
        buffer = messages.pop() || "";

        for (const message of messages) {
          const lines = message.split("\n");
          for (const line of lines) {
            if (line.startsWith("data: ")) {
              try {
                const data = JSON.parse(line.slice(6));

                if (data.error) {
                  setError(data.error);
                  setIsStreaming(false);
                  setLoading(false);
                  setAnalysisProgress(0);
                  return;
                }

                if (data.done) {
                  streamCompleted = true;
                  setAnalysisProgress(100);
                  // Parse the accumulated JSON
                  try {
                    const parsedResult = JSON.parse(accumulatedText);
                    if (!parsedResult.soap) {
                      setError(
                        "AIの応答形式が不正です。もう一度お試しください。"
                      );
                      setAnalysisProgress(0);
                    } else {
                      setResult(parsedResult);
                    }
                  } catch (parseError) {
                    console.error("JSON parse error:", parseError);
                    setError("AIの応答を解析できませんでした。");
                    setAnalysisProgress(0);
                  }
                  // Save token usage if available
                  if (data.usage) {
                    setTokenUsage(data.usage);
                  }
                  setIsStreaming(false);
                  setLoading(false);
                  return;
                }

                if (data.content) {
                  accumulatedText += data.content;
                  setStreamingText(accumulatedText);
                  // Update progress based on received data (10-95%)
                  const progress = Math.min(95, 10 + Math.floor((accumulatedText.length / ESTIMATED_RESPONSE_SIZE) * 85));
                  setAnalysisProgress(progress);
                }
              } catch {
                // Ignore JSON parse errors for incomplete chunks
              }
            }
          }
        }
      }

      // Handle stream termination without explicit data.done
      if (!streamCompleted && accumulatedText) {
        try {
          const parsedResult = JSON.parse(accumulatedText);
          if (parsedResult.soap) {
            setResult(parsedResult);
          } else {
            setError("ストリームが予期せず終了しました。");
          }
        } catch {
          setError("ストリームが予期せず終了しました。");
          setAnalysisProgress(0);
        }
      }
    } catch (e) {
      console.error(e);
      setError(
        "エラーが発生しました。APIキーとネットワーク接続を確認してください。"
      );
      setAnalysisProgress(0);
    } finally {
      setIsStreaming(false);
      setLoading(false);
      fetchUsageStatus();
    }
  };

  const handleClear = () => {
    if (!transcript && !result) return;

    const hasContent = transcript.length > 0 || result !== null;
    if (hasContent) {
      const confirmed = window.confirm(
        "入力内容と生成結果をすべて削除しますか？\nこの操作は取り消せません。"
      );
      if (!confirmed) return;
    }

    // Stop speech if speaking
    if (isSpeaking) {
      window.speechSynthesis.cancel();
      setIsSpeaking(false);
    }

    setTranscript("");
    setResult(null);
    setError(null);
  };

  // Theme and settings functions
  const handleThemeChange = (newTheme: "light" | "dark" | "system") => {
    setTheme(newTheme);
  };

  const handleThemeCycle = () => {
    setTheme((prev) => cycleTheme(prev));
  };

  const handleResetSettings = () => {
    const confirmed = window.confirm(
      "すべての設定（テーマ・ショートカット）をリセットしますか？"
    );
    if (confirmed) {
      setTheme("system");
      localStorage.removeItem(THEME_STORAGE_KEY);

      // Reset shortcuts with platform defaults
      // Default to useModifiers = true on reset as per requirement
      setUseModifiers(true);
      localStorage.setItem("medical-scribe-use-modifiers", "true");

      const defaults = getPlatformDefaultShortcuts(true);
      setShortcuts(defaults);
      localStorage.removeItem("medical-scribe-shortcuts-v2");
      localStorage.removeItem("medical-scribe-shortcuts-v3");
      localStorage.removeItem("medical-scribe-shortcuts-v4");

      setSpeechRate(1.0);
      setSelectedVoiceIndex(0);
    }
  };

  const handleUseModifiersChange = (enabled: boolean) => {
    setUseModifiers(enabled);
    // When toggling, reset shortcuts to the defaults for that mode
    // Clear localStorage so useEffect doesn't restore old shortcuts
    localStorage.removeItem("medical-scribe-shortcuts-v4");
    const defaults = getPlatformDefaultShortcuts(enabled);
    setShortcuts(defaults);
  };

  const handleShortcutChange = (id: ActionId, key: ShortcutKey) => {
    setShortcuts((prev) => ({ ...prev, [id]: key }));
    setEditingShortcutId(null);
  };

  // Export/Import functions
  const exportAsJson = () => {
    if (!result) return;

    const dataStr = JSON.stringify(result, null, 2);
    const filename = `soap_note_${getTimestampForFilename()}.json`;

    setExportPreviewData({
      type: "json",
      content: dataStr,
      filename,
    });
    setShowExportPreview(true);
    setShowExportMenu(false);
  };

  const confirmExport = () => {
    if (!exportPreviewData) return;

    if (exportPreviewData.type === "json") {
      const blob = new Blob([exportPreviewData.content], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = exportPreviewData.filename;
      link.click();
      URL.revokeObjectURL(url);
    } else if (exportPreviewData.type === "csv") {
      const blob = new Blob(["\uFEFF" + exportPreviewData.content], {
        type: "text/csv;charset=utf-8;",
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = exportPreviewData.filename;
      link.click();
      URL.revokeObjectURL(url);
    }

    setShowExportPreview(false);
    setExportPreviewData(null);
  };

  const exportAsCsv = () => {
    if (!result) return;

    const csvContent = buildCsvContent(result);
    const filename = `soap_note_${getTimestampForFilename()}.csv`;

    setExportPreviewData({
      type: "csv",
      content: csvContent,
      filename,
    });
    setShowExportPreview(true);
    setShowExportMenu(false);
  };

  // Copy functions
  const copyToClipboard = async (text: string, label: string = "カルテ") => {
    try {
      await navigator.clipboard.writeText(text);
      alert(`${label}をクリップボードにコピーしました`);
    } catch (err) {
      console.error("Failed to copy:", err);
      alert("コピーに失敗しました");
    }
  };

  const copyFullChart = () => {
    if (!result) return;
    const fullText = extractTextFromSoap(result);
    copyToClipboard(fullText, "全体カルテ");
  };

  const copySectionS = () => {
    if (!result) return;
    copyToClipboard(buildCopySectionS(result), "Sセクション");
  };

  const copySectionO = () => {
    if (!result) return;
    copyToClipboard(buildCopySectionO(result), "Oセクション");
  };

  const copySectionA = () => {
    if (!result) return;
    copyToClipboard(buildCopySectionA(result), "Aセクション");
  };

  const copySectionP = () => {
    if (!result) return;
    copyToClipboard(buildCopySectionP(result), "Pセクション");
  };

  const handleImportClick = () => {
    fileInputRef.current?.click();
  };

  const handleFileImport = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    // Validate file (size and extension)
    const fileValidation = validateImportFile(file);
    if (!fileValidation.valid) {
      setError(fileValidation.error!);
      return;
    }

    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const content = e.target?.result as string;
        if (!content) {
          throw new Error("ファイルの内容が空です。");
        }

        const imported = JSON.parse(content);

        // Validate data structure
        const dataValidation = validateImportData(imported);
        if (!dataValidation.valid) {
          throw new Error(dataValidation.error);
        }

        setResult(imported as SoapNote);
        setError(null);

        // Switch to result panel on mobile
        if (!isLargeScreen) {
          setActivePanel("result");
        }
      } catch (err) {
        console.error("Import error:", err);
        const errorMessage =
          err instanceof Error
            ? err.message
            : "ファイルの読み込みに失敗しました。";

        // Handle JSON syntax errors specifically
        if (err instanceof SyntaxError) {
          setError(
            "ファイルの読み込みに失敗しました。正しいJSON形式のSOAPカルテファイルか確認してください。"
          );
        } else {
          setError(errorMessage);
        }
      }
    };

    reader.onerror = () => {
      setError("ファイルの読み込みに失敗しました。");
    };

    reader.readAsText(file);

    // Reset input to allow re-importing the same file
    event.target.value = "";
  };

  // Text-to-speech functions
  const extractTextFromSoap = buildSpeechText;

  // Helper to play System TTS from a specific index
  const playSystemTTS = (text: string, startIndex: number = 0) => {
    // Prevent existing utterance from triggering onend/onerror which might disable isSpeaking unexpectedly
    if (speechSynthesisRef.current) {
      speechSynthesisRef.current.onend = null;
      speechSynthesisRef.current.onerror = null;
    }

    // Cancel any ongoing speech first
    window.speechSynthesis.cancel();

    const textToSpeak = text.substring(startIndex);
    if (!textToSpeak) {
      setIsSpeaking(false);
      speechCurrentIndexRef.current = 0;
      return;
    }

    const utterance = new SpeechSynthesisUtterance(textToSpeak);
    utterance.lang = "ja-JP";
    utterance.rate = speechRate;
    utterance.pitch = 1.0;

    if (availableVoices.length > 0 && availableVoices[selectedVoiceIndex]) {
      utterance.voice = availableVoices[selectedVoiceIndex];
    }

    utterance.onboundary = (event) => {
      // Update current index (absolute position in original text)
      // event.charIndex is relative to the text segment being spoken
      speechCurrentIndexRef.current = startIndex + event.charIndex;
    };

    utterance.onend = () => {
      setIsSpeaking(false);
      speechSynthesisRef.current = null;
      speechCurrentIndexRef.current = 0;
    };

    utterance.onerror = () => {
      setIsSpeaking(false);
      speechSynthesisRef.current = null;
    };

    speechSynthesisRef.current = utterance;
    window.speechSynthesis.speak(utterance);
    setIsSpeaking(true);
  };

  const toggleSpeech = () => {
    if (!result) return;

    if (isSpeaking) {
      // Stop speaking
      window.speechSynthesis.cancel();
      setIsSpeaking(false);
      speechSynthesisRef.current = null;
      speechCurrentIndexRef.current = 0;
    } else {
      const text = extractTextFromSoap(result);
      speechCurrentIndexRef.current = 0;
      playSystemTTS(text, 0);
    }
  };

  // Effect: Handle real-time Speech Rate changes
  useEffect(() => {
    if (!isSpeaking || !result) return;

    // Restart System TTS from current position with new rate
    const text = extractTextFromSoap(result);
    playSystemTTS(text, speechCurrentIndexRef.current);
  }, [speechRate]);

  // Effect: Handle real-time Voice changes (System)
  useEffect(() => {
    if (!isSpeaking || !result) return;

    // Restart System TTS from current position with new voice
    // Add a small delay to ensure previous speech is cancelled properly
    const text = extractTextFromSoap(result);
    const currentIndex = speechCurrentIndexRef.current;

    const timer = setTimeout(() => {
      playSystemTTS(text, currentIndex);
    }, 50);

    return () => clearTimeout(timer);
  }, [selectedVoiceIndex, availableVoices]);

  // Layout presets
  const setLayoutPreset = (preset: "equal" | "left" | "right") => {
    setIsTransitioning(true);
    setLeftWidth(getLayoutPresetWidth(preset));
    setTimeout(() => setIsTransitioning(false), 300);
  };

  // Shortcut editing listener
  useEffect(() => {
    if (!editingShortcutId) return;

    const handleEditKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();

      // Cancel on Escape
      if (e.key === "Escape") {
        setEditingShortcutId(null);
        return;
      }

      // Ignore modifier keys alone
      if (["Control", "Alt", "Shift", "Meta"].includes(e.key)) return;

      const newShortcut: ShortcutKey = {
        key: e.key,
        ctrl: e.ctrlKey,
        alt: e.altKey,
        shift: e.shiftKey,
        meta: e.metaKey,
      };

      setShortcuts((prev) => ({
        ...prev,
        [editingShortcutId]: newShortcut,
      }));
      setEditingShortcutId(null);
    };

    window.addEventListener("keydown", handleEditKeyDown, { capture: true });
    return () =>
      window.removeEventListener("keydown", handleEditKeyDown, {
        capture: true,
      });
  }, [editingShortcutId]);

  // モード切替ショートカット: Cmd/Ctrl + 1〜4
  useEffect(() => {
    const handleModeShortcut = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey) return;
      // 入力フィールド内では発火しない
      const target = e.target as HTMLElement;
      if (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable) return;
      const num = parseInt(e.key);
      if (num >= 1 && num <= MODE_ORDER.length) {
        e.preventDefault();
        setAppMode(MODE_ORDER[num - 1]);
      }
    };
    window.addEventListener("keydown", handleModeShortcut);
    return () => window.removeEventListener("keydown", handleModeShortcut);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keyboard shortcuts listener
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Check if user is typing
      const target = e.target as HTMLElement;
      const isInput =
        target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.isContentEditable;

      // 医療モード専用ショートカットは医療モード以外では無効
      const medicalOnlyActions: ActionId[] = [
        "toggleRecording", "analyze", "clear", "toggleSpeech",
        "increaseSpeechRate", "decreaseSpeechRate",
        "import", "exportJson", "exportCsv", "toggleChat",
      ];

      // Ignore if editing a shortcut
      if (editingShortcutId) return;

      // ブラウザ標準操作（コピー/ペースト/切取/全選択/取消）は常にスルー
      const browserKeys = ["v", "c", "x", "a", "z"];
      if ((e.metaKey || e.ctrlKey) && browserKeys.includes(e.key.toLowerCase()) && !e.altKey && !e.shiftKey) {
        return;
      }

      // Find matching shortcut
      const actionId = (Object.keys(shortcuts) as ActionId[]).find((id) => {
        const s = shortcuts[id];
        return (
          e.key.toLowerCase() === s.key.toLowerCase() &&
          !!e.ctrlKey === !!s.ctrl &&
          !!e.altKey === !!s.alt &&
          !!e.shiftKey === !!s.shift &&
          !!e.metaKey === !!s.meta
        );
      });

      if (actionId) {
        // 医療モード専用のショートカットは他モードではアクションを実行しないが、
        // ブラウザデフォルト動作（Cmd+Rのリロード等）は防止する
        if (appMode !== "medical" && medicalOnlyActions.includes(actionId)) {
          e.preventDefault();
          return;
        }

        // Validation for input fields:
        // If in input/textarea, ONLY allow shortcuts that use modifiers (Ctrl/Alt/Meta)
        // AND specifically allow the user's requested actions even in inputs
        const s = shortcuts[actionId];
        const hasModifier = s.ctrl || s.alt || s.meta;

        if (isInput && !hasModifier) {
          // If typing and shortcut has no modifiers, ignore shortcut to allow typing
          return;
        }

        // Prevent default browser actions for specific shortcuts that conflict
        // e.g., Cmd+R (Reload) or Cmd+A (Select All) if they are mapped to actions
        // Only prevent if we are actually handling the shortcut
        e.preventDefault();

        switch (actionId) {
          case "toggleRecording":
            toggleRecording();
            break;
          case "analyze":
            handleAnalyze();
            break;
          case "clear":
            handleClear();
            break;
          case "toggleSpeech":
            toggleSpeech();
            break;
          case "increaseSpeechRate": {
            const rates = [0.5, 0.75, 1.0, 1.25, 1.5, 2.0];
            const currentIndex = rates.indexOf(speechRate);
            if (currentIndex < rates.length - 1) {
              setSpeechRate(rates[currentIndex + 1]);
            }
            break;
          }
          case "decreaseSpeechRate": {
            const rates = [0.5, 0.75, 1.0, 1.25, 1.5, 2.0];
            const currentIndex = rates.indexOf(speechRate);
            if (currentIndex > 0) {
              setSpeechRate(rates[currentIndex - 1]);
            }
            break;
          }
          case "import":
            fileInputRef.current?.click();
            break;
          case "exportJson":
            exportAsJson();
            break;
          case "exportCsv":
            exportAsCsv();
            break;
          case "themeLight":
            handleThemeChange("light");
            break;
          case "themeDark":
            handleThemeChange("dark");
            break;
          case "themeSystem":
            handleThemeChange("system");
            break;
          case "layoutLeft":
            if (isLargeScreen) setLayoutPreset("left");
            break;
          case "layoutEqual":
            if (isLargeScreen) setLayoutPreset("equal");
            break;
          case "layoutRight":
            if (isLargeScreen) setLayoutPreset("right");
            break;
          case "toggleSettings":
            setShowShortcutsModal((prev) => !prev);
            break;
          case "toggleHelp":
            setShowHelp((prev) => !prev);
            break;
          case "toggleChat":
            setIsChatOpen((prev) => !prev);
            break;
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    shortcuts,
    editingShortcutId,
    appMode,
    isRecording,
    transcript,
    loading,
    result,
    isSpeaking,
    showShortcutsModal,
    showHelp,
    isLargeScreen,
    theme,
    availableVoices,
    selectedVoiceIndex,
    speechRate,
  ]); // Add all dependencies used in actions

  // Resizer handlers
  const handleMouseDown = () => {
    setIsResizing(true);
  };

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!isResizing || !containerRef.current) return;

      const containerRect = containerRef.current.getBoundingClientRect();
      const newLeftWidth =
        ((e.clientX - containerRect.left) / containerRect.width) * 100;

      // Constrain between 30% and 70%
      if (newLeftWidth >= 30 && newLeftWidth <= 70) {
        setLeftWidth(newLeftWidth);
      }
    };

    const handleMouseUp = () => {
      setIsResizing(false);
    };

    if (isResizing) {
      document.addEventListener("mousemove", handleMouseMove);
      document.addEventListener("mouseup", handleMouseUp);
      document.body.style.cursor = "col-resize";
      document.body.style.userSelect = "none";
    }

    return () => {
      document.removeEventListener("mousemove", handleMouseMove);
      document.removeEventListener("mouseup", handleMouseUp);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };
  }, [isResizing]);

  return (
    <div className="flex flex-col h-screen overflow-hidden">
      {/* Minimal header - sticky */}
      <header className="app-header flex-shrink-0">
        <div className="max-w-[1600px] mx-auto px-3 md:px-6 lg:px-8">
          {/* Mobile horizontal scroll wrapper */}
          <div className="overflow-x-auto md:overflow-visible scrollbar-none">
          <div className="@container/header relative flex items-center gap-2 md:gap-0 md:justify-between h-12 md:h-14 min-w-max md:min-w-0">
            {/* Branding + Clock */}
            <div className="flex items-center gap-2 md:gap-3 md:min-w-0 md:flex-shrink">
              <div className="flex items-center gap-2 md:gap-3 min-w-0">
                <div className="flex w-8 h-8 md:w-10 md:h-10 rounded-lg md:rounded-xl bg-gradient-to-br from-brand to-brand-strong items-center justify-center shadow-sm flex-shrink-0">
                  <MicrophoneIcon
                    className="w-4 h-4 md:w-5 md:h-5 text-white"
                    strokeWidth={2.5}
                    aria-hidden="true"
                  />
                </div>
                <div className="min-w-0 hidden lg:block">
                  <h1 className="text-base font-bold text-theme-primary leading-none truncate">
                    {MODE_HEADER[appMode].title}
                  </h1>
                  <p className="text-xs text-theme-secondary font-medium mt-0.5 truncate">
                    {MODE_HEADER[appMode].subtitle}
                  </p>
                </div>
              </div>

              {/* Clock and Recording Timer */}
              {mounted && showClock && (
                <div className="flex items-center gap-2 lg:flex-col lg:items-center flex-shrink-0">
                  <time
                    className="text-lg lg:text-xl font-bold text-ink-faint font-mono tabular-nums"
                    dateTime={currentTime.toISOString()}
                    aria-label="現在時刻"
                    suppressHydrationWarning
                  >
                    {formatTime(currentTime)}
                  </time>
                  {isRecording && (
                    <div className="flex items-center gap-1 lg:mt-0.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-warning animate-pulse" />
                      <span className="text-xs font-mono text-warning-fg tabular-nums">
                        {formatElapsedTime(recordingElapsed)}
                      </span>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Mode Switcher + Status indicator — Desktop */}
            <div className="hidden md:flex items-center gap-2 lg:gap-3 min-w-0">
              <ModeSwitcher currentMode={appMode} onModeChange={setAppMode} />
              {appMode === "medical" && <StatusBadge isRecording={isRecording} />}

              {/* AI Model selector */}
              <div className="relative group">
                <select
                  value={selectedModel}
                  onChange={(e) => setSelectedModel(e.target.value as ModelId)}
                  className="appearance-none bg-theme-card border border-theme-border rounded-lg pl-2 pr-7 py-1.5 text-xs text-theme-tertiary cursor-pointer hover:border-theme-border-hover focus:outline-none focus:ring-2 focus:ring-info"
                  aria-label="AIモデル選択"
                  title={(() => {
                    const m = AVAILABLE_MODELS.find(m => m.id === selectedModel);
                    return m ? `${m.name}\n${m.description}\n速度: ${'⚡'.repeat(m.speed)} 品質: ${'★'.repeat(m.quality)}` : '';
                  })()}
                >
                  {selectableModels.map((model) => (
                    <option key={model.id} value={model.id} title={`${model.description} | 速度:${model.speed}/5 品質:${model.quality}/5`}>
                      {model.name}
                    </option>
                  ))}
                </select>
                <ChevronDownIcon
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-theme-muted pointer-events-none"
                  aria-hidden="true"
                />
                {/* Model info tooltip */}
                <div className="absolute right-0 top-full mt-2 hidden group-hover:block z-50 w-72 p-3 bg-theme-secondary border border-theme-border rounded-lg shadow-xl text-xs">
                  <div className="font-medium text-theme-secondary text-xs mb-2">モデル比較</div>
                  <div className="grid grid-cols-[1fr_auto_auto] gap-x-4 gap-y-1.5 text-left">
                    <div className="text-theme-tertiary text-xs font-medium pb-1 border-b border-theme-border">モデル</div>
                    <div className="text-theme-tertiary text-xs font-medium pb-1 border-b border-theme-border">速度</div>
                    <div className="text-theme-tertiary text-xs font-medium pb-1 border-b border-theme-border">品質</div>
                    {selectableModels.flatMap((m) => {
                      const usage = usageStatus[m.id];
                      const usageColor = usage && usage.count / usage.limit >= 1 ? 'text-danger-fg' : usage && usage.count / usage.limit >= 0.8 ? 'text-warning-fg' : 'text-theme-muted';
                      return [
                      <div key={`${m.id}-name`} className={`py-0.5 ${m.id === selectedModel ? 'text-theme-primary font-medium' : 'text-theme-secondary'}`}>
                        <span>{m.name.replace('GPT-', '')}</span>
                        {usage && <span className={`ml-1.5 text-xs tabular-nums ${usageColor}`}>残り{usage.remaining}/{usage.limit}</span>}
                      </div>,
                      <div key={`${m.id}-speed`} className={`py-0.5 text-warning-fg ${m.id === selectedModel ? 'opacity-100' : 'opacity-70'}`}>
                        {'⚡'.repeat(m.speed)}
                      </div>,
                      <div key={`${m.id}-quality`} className={`py-0.5 ${m.id === selectedModel ? 'text-warning-fg' : 'text-theme-tertiary'}`}>
                        {'★'.repeat(m.quality)}{'☆'.repeat(5 - m.quality)}
                      </div>,
                    ];})}
                  </div>
                </div>
              </div>

              {/* Icon buttons - unified grid */}
              <div className="flex items-center flex-shrink-0">
                {/* セッション管理ボタン（medicalモードのみ表示） */}
                {appMode === "medical" && (
                <button
                  onClick={() => { saveCurrentSession(); setIsSessionDrawerOpen(true); }}
                  className="w-9 h-9 lg:w-10 lg:h-10 flex items-center justify-center rounded-lg text-theme-tertiary btn-theme-hover"
                  aria-label="セッション管理"
                  data-tooltip-bottom="セッション"
                >
                  <Bars3Icon className="w-5 h-5 lg:w-6 lg:h-6" aria-hidden="true" />
                </button>
                )}

                {/* Shortcut settings button */}
                <button
                  onClick={() => setShowShortcutsModal(true)}
                  className="w-9 h-9 lg:w-10 lg:h-10 flex items-center justify-center rounded-lg text-theme-tertiary btn-theme-hover"
                  aria-label="キーボード設定"
                  data-tooltip-bottom="ショートカット"
                >
                  <KeyboardIcon className="w-5 h-5 lg:w-6 lg:h-6" aria-hidden="true" />
                </button>

                {/* Theme toggle button */}
                <button
                  onClick={handleThemeCycle}
                  className="w-9 h-9 lg:w-10 lg:h-10 flex items-center justify-center rounded-lg text-theme-tertiary btn-theme-hover"
                  aria-label="テーマ切り替え"
                  data-tooltip-bottom={`テーマ:\n${
                    theme === "system"
                      ? "自動"
                      : theme === "light"
                      ? "ライト"
                      : "ダーク"
                  }`}
                >
                  {theme === "light" && (
                    <SunIcon className="w-5 h-5 lg:w-6 lg:h-6" aria-hidden="true" />
                  )}
                  {theme === "dark" && (
                    <MoonIcon className="w-5 h-5 lg:w-6 lg:h-6" aria-hidden="true" />
                  )}
                  {theme === "system" && (
                    <ComputerDesktopIcon
                      className="w-5 h-5 lg:w-6 lg:h-6"
                      aria-hidden="true"
                    />
                  )}
                </button>

                {/* Help button */}
                <button
                  onClick={() => { setHelpTab(helpTabFor(appMode)); setShowHelp(true); }}
                  className="w-9 h-9 lg:w-10 lg:h-10 flex items-center justify-center rounded-lg text-theme-tertiary btn-theme-hover"
                  aria-label="ヘルプを表示"
                  data-tooltip-bottom="ヘルプ"
                >
                  <QuestionMarkCircleIcon
                    className="w-5 h-5 lg:w-6 lg:h-6"
                    aria-hidden="true"
                  />
                </button>
              </div>
            </div>

            {/* Mobile menu */}
            <div className="md:hidden flex items-center gap-1.5">
              <ModeSwitcher currentMode={appMode} onModeChange={setAppMode} />
              {appMode === "medical" && (
                <div
                  className={`status-indicator flex-shrink-0 ${
                    isRecording ? "recording recording-pulse" : "idle"
                  }`}
                />
              )}

              {/* AI Model selector (Mobile) - 医療モードのみ表示 */}
              {appMode === "medical" && (
                <div className="relative">
                  <select
                    value={selectedModel}
                    onChange={(e) => setSelectedModel(e.target.value as ModelId)}
                    className="appearance-none bg-theme-card border border-theme-border rounded-lg pl-2 pr-6 py-1.5 text-xs text-theme-tertiary cursor-pointer"
                    aria-label="AIモデル選択"
                  >
                    {selectableModels.map((model) => (
                      <option key={model.id} value={model.id}>
                        {model.name.replace('GPT-', '')}
                      </option>
                    ))}
                  </select>
                  <ChevronDownIcon
                    className="absolute right-1 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-theme-muted pointer-events-none"
                    aria-hidden="true"
                  />
                </div>
              )}

              {/* セッション管理ボタン (Mobile)（medicalモードのみ表示） */}
              {appMode === "medical" && (
              <button
                onClick={() => { saveCurrentSession(); setIsSessionDrawerOpen(true); }}
                className="w-9 h-9 flex items-center justify-center rounded-lg text-theme-tertiary btn-theme-hover"
                aria-label="セッション管理"
              >
                <Bars3Icon className="w-5 h-5" aria-hidden="true" />
              </button>
              )}

              {/* Theme toggle button (Mobile) */}
              <button
                onClick={handleThemeCycle}
                className="w-9 h-9 flex items-center justify-center rounded-lg text-theme-tertiary btn-theme-hover"
                aria-label="テーマ切り替え"
                data-tooltip-bottom={`テーマ:\n${
                  theme === "system"
                    ? "自動"
                    : theme === "light"
                    ? "ライト"
                    : "ダーク"
                }`}
              >
                {theme === "light" && (
                  <SunIcon className="w-5 h-5" aria-hidden="true" />
                )}
                {theme === "dark" && (
                  <MoonIcon className="w-5 h-5" aria-hidden="true" />
                )}
                {theme === "system" && (
                  <ComputerDesktopIcon className="w-5 h-5" aria-hidden="true" />
                )}
              </button>

              <button
                onClick={() => { setHelpTab(helpTabFor(appMode)); setShowHelp(true); }}
                className="w-9 h-9 flex items-center justify-center rounded-lg text-theme-tertiary btn-theme-hover"
                aria-label="ヘルプ"
                data-tooltip-bottom="ヘルプ"
              >
                <QuestionMarkCircleIcon
                  className="w-5 h-5"
                  aria-hidden="true"
                />
              </button>
            </div>
          </div>
          </div>{/* end mobile scroll wrapper */}
        </div>
      </header>

      {/* Main content area */}
      <main className="flex-1 relative overflow-hidden flex flex-col">
        {/* Clock Mode */}
        {appMode === "clock" && <ClockMode />}

        {/* Voice Recorder Mode */}
        {appMode === "voice" && <VoiceRecorderMode />}

        {/* 各新モードは縦に伸びるため、main(overflow-hidden)内でスクロール領域を与える */}
        {/* 気分ジャーナル（メンタル） */}
        {appMode === "mood" && (
          <div className="flex-1 min-h-0 overflow-y-auto w-full">
            <MoodJournalMode />
          </div>
        )}

        {/* 呼吸・瞑想（メンタル・デスクワーク対応） */}
        {appMode === "breathe" && (
          <div className="flex-1 min-h-0 overflow-y-auto w-full">
            <BreatheMode />
          </div>
        )}

        {/* AI症状チェッカー（医療トリアージ） */}
        {appMode === "symptom" && (
          <div className="flex-1 min-h-0 overflow-y-auto w-full">
            <SymptomCheckerMode />
          </div>
        )}

        {/* AIヘルスコーチ（横断チャット） */}
        {appMode === "coach" && (
          <div className="flex-1 min-h-0 overflow-y-auto w-full">
            <HealthCoachMode />
          </div>
        )}

        {/* 体を動かす（カメラ姿勢トラッキング） */}
        {appMode === "move" && (
          <div className="flex-1 min-h-0 overflow-y-auto w-full">
            <MoveMode />
          </div>
        )}

        {/* Mentoring Mode */}
        {appMode === "mentoring" && (
          <div className="flex-1 min-h-0 overflow-y-auto w-full">
            <MentoringMode />
          </div>
        )}

        {/* Medical Mode */}
        {appMode === "medical" && (
        <div className="max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 py-2 flex flex-col flex-1 overflow-hidden w-full">
          {/* Control panel */}
          <div className={`mb-2 ${mounted ? "animate-fade-in" : "opacity-0"}`}>
            <div className="flex flex-wrap gap-3 items-center justify-between">
              <div className="flex flex-wrap gap-2 items-center">
                <button
                  onClick={toggleRecording}
                  className={`btn btn-record ${isRecording ? "recording" : ""}`}
                  aria-label={isRecording ? "録音を停止" : "録音を開始"}
                  aria-pressed={isRecording}
                  data-tooltip={isRecording ? "録音を停止" : "音声入力を開始"}
                >
                  {isRecording ? (
                    <StopIcon className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <MicrophoneIcon className="w-4 h-4" aria-hidden="true" />
                  )}
                  {isRecording ? "停止" : "録音"}
                  <span className="hidden sm:inline text-xs opacity-70 ml-1">
                    [{formatShortcut(shortcuts.toggleRecording, true)}]
                  </span>
                </button>
                <button
                  onClick={handleAnalyze}
                  disabled={loading || !transcript}
                  className="btn btn-primary"
                  aria-label="SOAPカルテを生成"
                  data-tooltip="AIでSOAP形式カルテを生成"
                >
                  {loading ? (
                    <>
                      <div className="loading-spinner animate-spin" />
                      解析中...
                    </>
                  ) : (
                    <>
                      <SparklesIcon className="w-4 h-4" aria-hidden="true" />
                      カルテ生成
                      <span className="hidden sm:inline text-xs opacity-70 ml-1">
                        [{formatShortcut(shortcuts.analyze, true)}]
                      </span>
                    </>
                  )}
                </button>

                {/* Clear button - モバイルでは横並び */}
                <button
                  onClick={handleClear}
                  disabled={!transcript && !result}
                  className="btn btn-secondary"
                  aria-label="すべてクリア"
                  data-tooltip="入力とカルテをすべて削除"
                >
                  <TrashIcon className="w-4 h-4" aria-hidden="true" />
                  クリア
                  <span className="hidden sm:inline text-xs opacity-70 ml-1">
                    [{formatShortcut(shortcuts.clear, true)}]
                  </span>
                </button>

              </div>
            </div>
          </div>

          {/* Two-column layout - Desktop: Resizable, Mobile: Accordion */}
          <div
            ref={containerRef}
            className="relative flex flex-col lg:flex-row gap-0 flex-1 overflow-hidden"
          >
            {/* Left: Transcript input */}
            <section
              className={`${
                mounted ? "animate-fade-in delay-100" : "opacity-0"
              } flex-1 lg:flex-none overflow-hidden flex flex-col ${
                !isLargeScreen && activePanel !== "transcript"
                  ? "hidden"
                  : "flex"
              }`}
              style={{
                width: isLargeScreen ? `${leftWidth}%` : "100%",
                transition: isTransitioning
                  ? "width 0.3s cubic-bezier(0.4, 0, 0.2, 1)"
                  : "none",
              }}
              aria-label="会話入力"
            >
              <div className="panel h-full flex flex-col lg:mr-0 overflow-hidden">
                <div className="panel-header">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <h2 className="panel-title">会話テキスト</h2>
                      {/* Shortcut mode toggle - デスクトップのみ */}
                      <div className="hidden sm:flex items-center gap-1.5 text-xs text-theme-secondary">
                        <button
                          onClick={() =>
                            handleUseModifiersChange(!useModifiers)
                          }
                          className={`relative inline-flex h-5 w-9 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-brand focus:ring-offset-1 ${
                            useModifiers
                              ? "bg-brand-strong"
                              : "bg-line bg-surface-raised"
                          }`}
                          role="switch"
                          aria-checked={useModifiers}
                          aria-label="入力中もショートカット有効"
                        >
                          <span
                            aria-hidden="true"
                            className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                              useModifiers ? "translate-x-4" : "translate-x-0"
                            }`}
                          />
                        </button>
                        <span className="text-theme-tertiary">
                          {useModifiers ? (
                            <>入力中もショートカット有効</>
                          ) : (
                            <>入力中はショートカット無効</>
                          )}
                        </span>
                      </div>
                    </div>
                    {/* Right side: char count, sample dropdown, copy, mobile toggle */}
                    <div className="flex items-center gap-1.5">
                      {/* Character count - デスクトップのみ */}
                      {transcript && (
                        <span className="hidden sm:block text-xs text-theme-tertiary font-mono whitespace-nowrap">
                          {transcript.length}文字
                        </span>
                      )}

                      {/* Sample interview dropdown */}
                      <div className="relative" data-sample-menu ref={sampleMenuButtonRef}>
                        <button
                          onClick={() => setShowSampleMenu(!showSampleMenu)}
                          className="btn btn-secondary py-1.5 px-2.5 text-xs gap-1"
                          aria-label="サンプル問診を挿入"
                          data-tooltip="サンプル問診テキストを挿入"
                        >
                          <DocumentTextIcon className="w-5 h-5 md:w-4 md:h-4" />
                          <span className="hidden sm:inline">サンプル</span>
                          <ChevronDownIcon className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {/* Copy transcript button */}
                      <button
                        onClick={() => copyToClipboard(transcript, "会話テキスト")}
                        disabled={!transcript}
                        className="btn btn-secondary py-1.5 px-2.5 text-xs"
                        aria-label="会話テキストをコピー"
                        data-tooltip="会話テキストをコピー"
                      >
                        <DocumentDuplicateIcon className="w-5 h-5 md:w-4 md:h-4" />
                      </button>

                      {/* Mobile accordion toggle */}
                      {!isLargeScreen && (
                        <button
                          onClick={() => setActivePanel("result")}
                          className="btn btn-secondary py-1.5 px-2.5 text-xs"
                          aria-label="SOAPカルテを表示"
                          data-tooltip="カルテ表示に切り替え"
                        >
                          <ArrowRightIcon className="w-5 h-5 md:w-4 md:h-4" />
                          <span className="hidden xs:inline">カルテ</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
                <div className="flex-1 p-0 relative overflow-hidden">
                  <label htmlFor="transcript-input" className="sr-only">
                    音声文字起こし - 音声入力または直接入力
                  </label>
                  <textarea
                    id="transcript-input"
                    value={transcript}
                    onChange={(e) => setTranscript(e.target.value)}
                    className="transcript-textarea h-full p-6"
                    placeholder="録音ボタンを押して会話を記録...&#10;&#10;または直接入力:&#10;医師: 今日はどうされましたか？&#10;患者: 最近、頭痛がひどくて..."
                    spellCheck={false}
                    aria-describedby="transcript-help"
                  />
                  <span id="transcript-help" className="sr-only">
                    この領域は音声文字起こしを記録するか、手動でのテキスト入力を受け付けます
                  </span>
                </div>
              </div>
            </section>

            {/* Resizer handle - Desktop only */}
            {isLargeScreen && (
              <div
                className="relative flex-shrink-0"
                style={{ width: "48px" }}
                // ドラッグする区切りではなくボタンの集まりなので、separatorではなくgroupにする
                role="group"
                aria-label="レイアウト調整"
              >
                {/* Layout preset buttons - Top positioned */}
                <div className="absolute top-4 left-1/2 -translate-x-1/2 flex flex-col gap-2 z-10">
                  <button
                    onClick={() => setLayoutPreset("left")}
                    className="layout-btn group"
                    data-tooltip="左側を広く"
                    aria-label="左側を広くする"
                  >
                    <svg
                      className="w-5 h-5"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.5"
                    >
                      <rect
                        x="3"
                        y="5"
                        width="10"
                        height="14"
                        className="group-hover:fill-brand-soft"
                      />
                      <rect
                        x="15"
                        y="5"
                        width="6"
                        height="14"
                        className="group-hover:fill-brand-soft"
                      />
                    </svg>
                  </button>

                  <button
                    onClick={() => setLayoutPreset("equal")}
                    className="layout-btn group"
                    data-tooltip="均等"
                    aria-label="左右を均等にする"
                  >
                    <svg
                      className="w-5 h-5"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.5"
                    >
                      <rect
                        x="3"
                        y="5"
                        width="8"
                        height="14"
                        className="group-hover:fill-brand-soft"
                      />
                      <rect
                        x="13"
                        y="5"
                        width="8"
                        height="14"
                        className="group-hover:fill-brand-soft"
                      />
                    </svg>
                  </button>

                  <button
                    onClick={() => setLayoutPreset("right")}
                    className="layout-btn group"
                    data-tooltip="右側を広く"
                    aria-label="右側を広くする"
                  >
                    <svg
                      className="w-5 h-5"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.5"
                    >
                      <rect
                        x="3"
                        y="5"
                        width="6"
                        height="14"
                        className="group-hover:fill-brand-soft"
                      />
                      <rect
                        x="11"
                        y="5"
                        width="10"
                        height="14"
                        className="group-hover:fill-brand-soft"
                      />
                    </svg>
                  </button>
                </div>

                {/* Draggable divider - Full height */}
                <div
                  className="absolute inset-0 flex items-center justify-center cursor-col-resize group"
                  onMouseDown={handleMouseDown}
                  style={{ pointerEvents: isTransitioning ? "none" : "auto" }}
                >
                  {/* Visual line */}
                  <div className="resize-handle-line">
                    {/* Grip dots in center */}
                    <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 flex flex-col gap-1 pointer-events-none">
                      <div className="resize-handle-dot" />
                      <div className="resize-handle-dot" />
                      <div className="resize-handle-dot" />
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Right: SOAP results */}
            <section
              className={`${
                mounted ? "animate-fade-in delay-200" : "opacity-0"
              } flex-1 overflow-hidden flex flex-col ${
                !isLargeScreen && activePanel !== "result" ? "hidden" : "flex"
              }`}
              style={{
                transition: isTransitioning
                  ? "all 0.3s cubic-bezier(0.4, 0, 0.2, 1)"
                  : "none",
              }}
              aria-label="SOAPカルテ結果"
            >
              <div className="panel h-full flex flex-col lg:ml-0 overflow-hidden">
                <div className="panel-header">
                  <div className="flex items-center justify-between">
                    {/* Mobile layout - 1行に横並び */}
                    {!isLargeScreen ? (
                      <div className="w-full flex items-center justify-between gap-2">
                        {/* 左: 戻るボタン */}
                        <button
                          onClick={() => setActivePanel("transcript")}
                          className="btn btn-secondary py-2 px-3 text-xs flex items-center gap-1 shrink-0"
                          aria-label="会話テキストに戻る"
                          data-tooltip="会話テキストに戻る"
                        >
                          <ArrowLeftIcon className="w-5 h-5" />
                          <span>会話</span>
                        </button>
                        {/* 右: アクションボタン群 */}
                        <div className="flex items-center gap-1.5">
                          {/* Import button */}
                          <button
                            onClick={handleImportClick}
                            className="btn btn-secondary py-2 px-2.5 text-xs"
                            aria-label="インポート"
                            data-tooltip="JSON形式でインポート"
                          >
                            <ArrowUpTrayIcon className="w-5 h-5" />
                          </button>

                          {/* Export dropdown */}
                          <div className="relative" data-export-menu>
                            <button
                              onClick={() => setShowExportMenu(!showExportMenu)}
                              disabled={!result}
                              className="btn btn-secondary py-2 px-2.5 text-xs"
                              aria-label="エクスポート"
                              data-tooltip="JSON/CSV形式でエクスポート"
                            >
                              <ArrowDownTrayIcon className="w-5 h-5" />
                            </button>

                            {showExportMenu && result && (
                              <div className="absolute right-0 mt-2 w-40 bg-theme-surface rounded-md shadow-lg border border-theme-glass z-50">
                                <div className="py-1">
                                  <button
                                    onClick={exportAsJson}
                                    className="w-full text-left px-3 py-2 text-sm text-theme-primary hover:bg-theme-card flex items-center gap-2"
                                  >
                                    <DocumentIcon className="w-4 h-4" />
                                    JSON
                                  </button>
                                  <button
                                    onClick={exportAsCsv}
                                    className="w-full text-left px-3 py-2 text-sm text-theme-primary hover:bg-theme-card flex items-center gap-2"
                                  >
                                    <DocumentChartBarIcon className="w-4 h-4" />
                                    CSV
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>

                          <button
                            onClick={toggleSpeech}
                            disabled={!result}
                            className="btn btn-secondary py-2 px-2.5 text-xs"
                            aria-label={
                              isSpeaking ? "読み上げを停止" : "カルテを読み上げ"
                            }
                            data-tooltip={
                              isSpeaking
                                ? "読み上げ停止"
                                : "カルテを音声で読み上げ"
                            }
                          >
                            {isSpeaking ? (
                              <StopIconSolid className="w-5 h-5" />
                            ) : (
                              <SpeakerWaveIcon className="w-5 h-5" />
                            )}
                          </button>
                          <button
                            onClick={() =>
                              setShowSpeechSettings(!showSpeechSettings)
                            }
                            disabled={!result}
                            className="btn btn-secondary py-2 px-2.5 text-xs"
                            aria-label="音声設定"
                            data-tooltip="音声・速度設定"
                          >
                            <ChevronDownIcon
                              className={`w-5 h-5 transition-transform ${
                                showSpeechSettings ? "rotate-180" : ""
                              }`}
                            />
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="w-full flex items-center justify-between">
                        {/* 左: 見出し - デスクトップのみ表示 */}
                        <h2 className="hidden sm:block panel-title whitespace-nowrap text-sm">カルテ</h2>

                        {/* 中央: Voice */}
                        <div className="flex items-center gap-1">
                          <button
                            onClick={toggleSpeech}
                            disabled={!result}
                            className="btn btn-secondary text-xs py-1 px-2"
                            aria-label={isSpeaking ? "読み上げを停止" : "カルテを読み上げ"}
                            data-tooltip={`読み上げ [${formatShortcut(shortcuts.toggleSpeech, true)}]`}
                          >
                            {isSpeaking ? (
                              <StopIconSolid className="w-4 h-4" aria-hidden="true" />
                            ) : (
                              <SpeakerWaveIcon className="w-4 h-4" aria-hidden="true" />
                            )}
                            <span className="text-xs">Voice</span>
                            <span className="hidden sm:inline text-xs opacity-70 ml-0.5">
                              [{formatShortcut(shortcuts.toggleSpeech, true)}]
                            </span>
                          </button>
                          <button
                            onClick={() => setShowSpeechSettings(!showSpeechSettings)}
                            disabled={!result}
                            className="btn btn-secondary text-xs p-1"
                            aria-label="音声設定"
                            data-tooltip="音声設定"
                          >
                            <ChevronDownIcon
                              className={`w-3 h-3 transition-transform ${showSpeechSettings ? "rotate-180" : ""}`}
                              aria-hidden="true"
                            />
                          </button>
                        </div>

                        {/* 右: ファイル操作 + コピー */}
                        <div className="flex items-center gap-1">
                          {/* Import button */}
                          <button
                            onClick={handleImportClick}
                            className="btn btn-secondary text-xs py-1 px-2"
                            aria-label="カルテをインポート"
                            data-tooltip="インポート"
                          >
                            <ArrowUpTrayIcon className="w-4 h-4" aria-hidden="true" />
                          </button>

                          {/* Export dropdown */}
                          <div className="relative" data-export-menu>
                            <button
                              onClick={() => setShowExportMenu(!showExportMenu)}
                              disabled={!result}
                              className="btn btn-secondary text-xs py-1 px-2"
                              aria-label="カルテをエクスポート"
                              data-tooltip="エクスポート"
                            >
                              <ArrowDownTrayIcon className="w-4 h-4" aria-hidden="true" />
                              <ChevronDownIcon
                                className={`w-3 h-3 transition-transform ${showExportMenu ? "rotate-180" : ""}`}
                                aria-hidden="true"
                              />
                            </button>

                            {/* Export menu dropdown */}
                            {showExportMenu && result && (
                              <div className="absolute right-0 mt-2 w-40 bg-theme-surface rounded-md shadow-lg border border-theme-glass z-50">
                                <div className="py-1">
                                  <button
                                    onClick={exportAsJson}
                                    className="w-full text-left px-4 py-2 text-sm text-theme-primary hover:bg-theme-card flex items-center gap-2"
                                  >
                                    <DocumentIcon className="w-4 h-4" />
                                    JSON
                                  </button>
                                  <button
                                    onClick={exportAsCsv}
                                    className="w-full text-left px-4 py-2 text-sm text-theme-primary hover:bg-theme-card flex items-center gap-2"
                                  >
                                    <DocumentChartBarIcon className="w-4 h-4" />
                                    CSV
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>

                          {/* Copy button */}
                          <button
                            onClick={copyFullChart}
                            disabled={!result}
                            className="btn btn-secondary text-xs py-1 px-2"
                            aria-label="カルテ全体をコピー"
                            data-tooltip="コピー"
                          >
                            <ClipboardDocumentIcon className="w-5 h-5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Speech settings panel */}
                  {showSpeechSettings && result && (
                    <div className="border-b border-theme-border bg-theme-card px-6 py-4">
                      <div className="space-y-4">
                        {/* Service Selection */}
                        {/* Speed selection */}
                        <div>
                          <label className="block text-xs font-semibold text-theme-secondary mb-2">
                            読み上げスピード
                          </label>
                          <div className="flex flex-wrap gap-2">
                            {[0.5, 0.75, 1.0, 1.25, 1.5, 2.0].map((rate) => (
                              <button
                                key={rate}
                                onClick={() => setSpeechRate(rate)}
                                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                                  speechRate === rate
                                    ? "bg-theme-active"
                                    : "bg-theme-surface text-theme-primary border border-theme-border hover:bg-theme-card"
                                }`}
                              >
                                {rate}x
                              </button>
                            ))}
                          </div>
                        </div>

                        {/* Voice selection */}
                        {availableVoices.length > 0 && (
                          <div>
                            <label
                              htmlFor="voice-select"
                              className="block text-xs font-semibold text-theme-secondary mb-2"
                            >
                              システム音声の選択
                            </label>
                            <select
                              id="voice-select"
                              value={selectedVoiceIndex}
                              onChange={(e) =>
                                setSelectedVoiceIndex(Number(e.target.value))
                              }
                              className="w-full px-3 py-2 text-sm border border-theme-border rounded-md bg-theme-surface text-theme-primary focus:outline-none focus:ring-2 focus:ring-brand focus:border-brand"
                            >
                              {availableVoices.map((voice, index) => (
                                <option key={index} value={index}>
                                  {voice.name} ({voice.lang})
                                </option>
                              ))}
                            </select>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
                {/* 中にフォーカスできる要素が無いときもキーボードでスクロールできるようにする */}
                <div className="flex-1 overflow-y-auto" tabIndex={0}>
                  {/* Error state */}
                  {error && (
                    <ErrorAlert message={error} onClose={() => setError(null)} />
                  )}

                  {/* Empty state - onboarding */}
                  {!result && !loading && !error && <EmptyState />}

                  {/* Loading/Streaming state */}
                  {loading && (
                    <AnalysisProgress
                      isStreaming={isStreaming}
                      streamingText={streamingText}
                      progress={analysisProgress}
                      modelName={AVAILABLE_MODELS.find(m => m.id === selectedModel)?.name || selectedModel}
                    />
                  )}

                  {/* Results */}
                  {result && (
                    <div className="space-y-3 p-6">
                      {/* Summary */}
                      {result.summary && (
                        <SummaryCard summary={result.summary} />
                      )}

                      {/* Patient Info */}
                      {result.patientInfo && (
                        <PatientInfoCard
                          chiefComplaint={result.patientInfo.chiefComplaint}
                          duration={result.patientInfo.duration}
                        />
                      )}

                      {/* SOAP sections */}
                      <SOAPSectionWrapper type="subjective" badge="S" label="主観的情報" onCopy={copySectionS}>
                          {result.soap.subjective?.presentIllness && (
                            <div>
                              <div className="font-bold text-xs text-theme-secondary mb-1">
                                現病歴
                              </div>
                              <div className="soap-content">
                                {result.soap.subjective.presentIllness}
                              </div>
                            </div>
                          )}
                          {Array.isArray(result.soap.subjective?.symptoms) &&
                            result.soap.subjective.symptoms.length > 0 && (
                              <div>
                                <div className="font-bold text-xs text-theme-secondary mb-1">
                                  症状
                                </div>
                                <ul className="list-disc list-inside soap-content space-y-1">
                                  {result.soap.subjective.symptoms.map(
                                    (s: string, i: number) => (
                                      <li key={i}>{s}</li>
                                    )
                                  )}
                                </ul>
                              </div>
                            )}
                          {result.soap.subjective?.severity && (
                            <div>
                              <span className="font-bold text-xs text-theme-secondary">
                                重症度:{""}
                              </span>
                              <span className="soap-content">
                                {result.soap.subjective.severity}
                              </span>
                            </div>
                          )}
                          {result.soap.subjective?.pastMedicalHistory && (
                            <div>
                              <div className="font-bold text-xs text-theme-secondary mb-1">
                                既往歴
                              </div>
                              <div className="soap-content">
                                {result.soap.subjective.pastMedicalHistory}
                              </div>
                            </div>
                          )}
                      </SOAPSectionWrapper>

                      <SOAPSectionWrapper type="objective" badge="O" label="客観的情報" onCopy={copySectionO}>
                          {result.soap.objective?.vitalSigns && (
                            <div>
                              <div className="font-bold text-xs text-theme-secondary mb-2">
                                バイタルサイン
                              </div>
                              <div className="rounded border border-theme-soft overflow-hidden">
                                <table className="w-full text-xs">
                                  <tbody className="divide-y divide-theme-soft">
                                    <tr>
                                      <td className="px-3 py-2 bg-theme-table-header font-semibold text-theme-tertiary">
                                        血圧
                                      </td>
                                      <td className="px-3 py-2 text-theme-secondary">
                                        {
                                          result.soap.objective.vitalSigns
                                            .bloodPressure
                                        }
                                      </td>
                                    </tr>
                                    <tr>
                                      <td className="px-3 py-2 bg-theme-table-header font-semibold text-theme-tertiary">
                                        脈拍
                                      </td>
                                      <td className="px-3 py-2 text-theme-secondary">
                                        {result.soap.objective.vitalSigns.pulse}
                                      </td>
                                    </tr>
                                    <tr>
                                      <td className="px-3 py-2 bg-theme-table-header font-semibold text-theme-tertiary">
                                        体温
                                      </td>
                                      <td className="px-3 py-2 text-theme-secondary">
                                        {
                                          result.soap.objective.vitalSigns
                                            .temperature
                                        }
                                      </td>
                                    </tr>
                                    <tr>
                                      <td className="px-3 py-2 bg-theme-table-header font-semibold text-theme-tertiary">
                                        呼吸数
                                      </td>
                                      <td className="px-3 py-2 text-theme-secondary">
                                        {
                                          result.soap.objective.vitalSigns
                                            .respiratoryRate
                                        }
                                      </td>
                                    </tr>
                                  </tbody>
                                </table>
                              </div>
                            </div>
                          )}
                          {result.soap.objective?.physicalExam && (
                            <div>
                              <div className="font-bold text-xs text-theme-secondary mb-1">
                                身体所見
                              </div>
                              <div className="soap-content">
                                {result.soap.objective.physicalExam}
                              </div>
                            </div>
                          )}
                      </SOAPSectionWrapper>

                      <SOAPSectionWrapper type="assessment" badge="A" label="評価・診断" onCopy={copySectionA}>
                          {result.soap.assessment?.diagnosis && (
                            <div className="flex flex-wrap gap-2 items-center">
                              <span className="font-bold text-xs text-theme-secondary">
                                診断名:
                              </span>
                              <span className="soap-content font-bold">
                                {result.soap.assessment.diagnosis}
                              </span>
                              {result.soap.assessment?.icd10 && (
                                <span className="px-2 py-0.5 bg-success-strong text-white text-xs rounded font-mono">
                                  {result.soap.assessment.icd10}
                                </span>
                              )}
                            </div>
                          )}
                          {Array.isArray(result.soap.assessment?.differentialDiagnosis) &&
                            result.soap.assessment.differentialDiagnosis
                              .length > 0 && (
                              <div>
                                <div className="font-bold text-xs text-theme-secondary mb-1">
                                  鑑別診断
                                </div>
                                <ul className="list-disc list-inside soap-content space-y-1">
                                  {result.soap.assessment.differentialDiagnosis.map(
                                    (d: string, i: number) => (
                                      <li key={i}>{d}</li>
                                    )
                                  )}
                                </ul>
                              </div>
                            )}
                          {result.soap.assessment?.clinicalImpression && (
                            <div>
                              <div className="font-bold text-xs text-theme-secondary mb-1">
                                臨床的評価
                              </div>
                              <div className="soap-content">
                                {result.soap.assessment.clinicalImpression}
                              </div>
                            </div>
                          )}
                      </SOAPSectionWrapper>

                      <SOAPSectionWrapper type="plan" badge="P" label="治療計画" onCopy={copySectionP}>
                          {result.soap.plan?.treatment && (
                            <div>
                              <div className="font-bold text-xs text-theme-secondary mb-1">
                                治療方針
                              </div>
                              <div className="soap-content">
                                {result.soap.plan.treatment}
                              </div>
                            </div>
                          )}
                          {Array.isArray(result.soap.plan?.medications) &&
                            result.soap.plan.medications.length > 0 && (
                              <div>
                                <div className="font-bold text-xs text-theme-secondary mb-2">
                                  処方
                                </div>
                                <div className="space-y-2">
                                  {result.soap.plan.medications.map(
                                    (med, i: number) => (
                                      <div
                                        key={i}
                                        className="bg-theme-surface rounded border border-theme-glass p-3"
                                      >
                                        <div className="font-bold text-sm text-theme-primary mb-1">
                                          {med.name}
                                        </div>
                                        <div className="grid grid-cols-3 gap-2 text-xs text-theme-secondary">
                                          <div>
                                            <span className="font-semibold">
                                              用量:
                                            </span>{""}
                                            {med.dosage}
                                          </div>
                                          <div>
                                            <span className="font-semibold">
                                              用法:
                                            </span>{""}
                                            {med.frequency}
                                          </div>
                                          <div>
                                            <span className="font-semibold">
                                              期間:
                                            </span>{""}
                                            {med.duration}
                                          </div>
                                        </div>
                                      </div>
                                    )
                                  )}
                                </div>
                              </div>
                            )}
                          {Array.isArray(result.soap.plan?.tests) &&
                            result.soap.plan.tests.length > 0 && (
                              <div>
                                <div className="font-bold text-xs text-theme-secondary mb-1">
                                  追加検査
                                </div>
                                <ul className="list-disc list-inside soap-content space-y-1">
                                  {result.soap.plan.tests.map(
                                    (t: string, i: number) => (
                                      <li key={i}>{t}</li>
                                    )
                                  )}
                                </ul>
                              </div>
                            )}
                          {result.soap.plan?.followUp && (
                            <div>
                              <div className="font-bold text-xs text-theme-secondary mb-1">
                                フォローアップ
                              </div>
                              <div className="soap-content">
                                {result.soap.plan.followUp}
                              </div>
                            </div>
                          )}
                          {result.soap.plan?.patientEducation && (
                            <div>
                              <div className="font-bold text-xs text-theme-secondary mb-1">
                                患者指導
                              </div>
                              <div className="soap-content">
                                {result.soap.plan.patientEducation}
                              </div>
                            </div>
                          )}
                      </SOAPSectionWrapper>

                      {/* Generated timestamp and token usage */}
                      <div className="px-6 py-3 bg-theme-card text-xs text-theme-tertiary font-mono border-t border-theme-border flex items-center justify-between">
                        <span>生成時刻: {new Date().toLocaleTimeString("ja-JP")}</span>
                        {tokenUsage && (
                          <span className="opacity-60" title={`入力: ${tokenUsage.promptTokens} / 出力: ${tokenUsage.completionTokens}`}>
                            {tokenUsage.totalTokens.toLocaleString()} tokens ≈ ¥{tokenUsage.estimatedCostJPY.toFixed(3)}
                          </span>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </section>
          </div>

          {/* Export Preview Modal */}
          {showExportPreview && exportPreviewData && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-theme-overlay backdrop-blur-sm">
              <div className="bg-theme-modal backdrop-blur-xl rounded-2xl shadow-2xl max-w-4xl w-full max-h-[90vh] flex flex-col border border-theme-modal">
                {/* Header */}
                <div className="flex items-center justify-between px-6 py-4 border-b border-white/10 bg-theme-modal-header rounded-t-2xl">
                  <h3 className="text-lg font-semibold text-white">
                    エクスポートプレビュー (
                    {exportPreviewData.type.toUpperCase()})
                  </h3>
                  <button
                    onClick={() => {
                      setShowExportPreview(false);
                      setExportPreviewData(null);
                    }}
                    className="text-white/60 hover:text-white transition-colors"
                    aria-label="プレビューを閉じる"
                    data-tooltip-bottom="閉じる"
                  >
                    <XMarkIcon className="w-6 h-6" />
                  </button>
                </div>

                {/* Content */}
                <div className="flex-1 overflow-y-auto px-6 py-4 bg-theme-modal-content">
                  <div className="mb-4 flex items-center gap-2 text-sm text-theme-secondary">
                    <DocumentIcon className="w-4 h-4" />
                    <span className="font-mono">
                      {exportPreviewData.filename}
                    </span>
                  </div>
                  <pre className="bg-theme-modal-card border border-theme-border rounded-lg p-4 text-xs font-mono overflow-x-auto whitespace-pre-wrap break-words text-theme-primary">
                    {exportPreviewData.content}
                  </pre>
                </div>

                {/* Footer */}
                <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-theme-soft bg-theme-modal-footer rounded-b-2xl">
                  <button
                    onClick={() => {
                      setShowExportPreview(false);
                      setExportPreviewData(null);
                    }}
                    className="px-4 py-2 text-sm font-medium text-theme-primary bg-theme-interactive border border-theme-border rounded-md hover:bg-theme-interactive-hover focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-brand transition-colors"
                  >
                    キャンセル
                  </button>
                  <button
                    onClick={confirmExport}
                    className="px-4 py-2 text-sm font-medium text-white border border-transparent rounded-lg focus:outline-none focus:ring-2 focus:ring-offset-2 flex items-center gap-2 transition-all hover:brightness-110"
                    style={{ background: "var(--gradient-primary)" }}
                  >
                    <ArrowDownTrayIcon className="w-4 h-4" />
                    ダウンロード
                  </button>
                </div>
              </div>
            </div>
          )}




          {/* Footer disclaimer */}
          <footer
            className={`mt-2 pt-2 border-t border-theme-soft ${
              mounted ? "animate-fade-in" : "opacity-0"
            }`}
          >
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2 text-xs text-theme-tertiary">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="font-mono">
                  Next.js 16 / OpenAI API / Web Speech API で構築
                </span>
                {/* デザインシステムは別プロジェクトとしてデプロイしている */}
                <a
                  href={STORYBOOK_URL}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-brand-fg hover:text-brand transition-colors"
                >
                  <SwatchIcon className="w-3.5 h-3.5" aria-hidden="true" />
                  デザインシステム
                </a>
                <a
                  href="/video"
                  className="inline-flex items-center gap-1 text-theme-tertiary hover:text-brand transition-colors"
                >
                  <PlayCircleIcon className="w-3.5 h-3.5" aria-hidden="true" />
                  紹介動画
                </a>
              </div>
              <div className="flex items-center gap-1.5 text-warning-fg font-semibold">
                <svg
                  className="w-3.5 h-3.5"
                  fill="currentColor"
                  viewBox="0 0 20 20"
                  aria-hidden="true"
                >
                  <path
                    fillRule="evenodd"
                    d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z"
                    clipRule="evenodd"
                  />
                </svg>
                <span>デモ用途のみ・臨床使用不可 / データはこのブラウザにのみ保存</span>
              </div>
            </div>
          </footer>
        </div>
        )}

      {/* ============================================================
           Global modals - available in ALL app modes
          ============================================================ */}

      {/* Help Modal */}
      {showHelp && (
        <div ref={helpModalRef} className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-theme-overlay backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="help-modal-title">
          <div className="bg-theme-modal backdrop-blur-xl rounded-2xl shadow-2xl max-w-3xl w-full max-h-[90vh] flex flex-col border border-theme-modal">
            {/* Header */}
            <div data-testid="help-modal-header" className="flex items-center justify-between px-6 py-4 border-b border-white/10 bg-theme-modal-header rounded-t-2xl">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-lg flex items-center justify-center shadow-lg bg-white/20">
                  <QuestionMarkCircleIcon className="w-6 h-6 text-white" />
                </div>
                <h3 id="help-modal-title" className="text-xl font-bold text-white">使い方ガイド</h3>
              </div>
              <button
                onClick={() => setShowHelp(false)}
                className="text-white/60 hover:text-white transition-colors"
                aria-label="ヘルプを閉じる"
                data-tooltip-bottom="閉じる"
              >
                <XMarkIcon className="w-6 h-6" />
              </button>
            </div>

            {/* Mode Tabs */}
            <div className="flex border-b border-white/10 bg-theme-modal-header px-4">
              {(["medical", "clock", "voice"] as const).map((tab) => (
                <button
                  key={tab}
                  onClick={() => setHelpTab(tab)}
                  className={`flex items-center gap-1.5 px-4 py-3 text-sm font-medium transition-colors border-b-2 ${
                    helpTab === tab
                      ? "border-brand text-white"
                      : "border-transparent text-white/75 hover:text-white"
                  }`}
                >
                  {tab === "medical" ? <><DocumentChartBarIcon className="w-4 h-4" />医療カルテ</> : tab === "clock" ? <><ClockIcon className="w-4 h-4" />時計</> : <><MicrophoneIcon className="w-4 h-4" />音声メモ</>}
                </button>
              ))}
            </div>

            {/* Content */}
            {/* 本文だけのタブではフォーカスできる要素が無いので、キーボードでスクロールできるようにする */}
            <div className="flex-1 overflow-y-auto px-6 py-6 bg-theme-modal-content" tabIndex={0}>

              {/* ── 医療カルテ tab ── */}
              {helpTab === "medical" && (
                <div className="space-y-6">
                  <div>
                    <h4 className="text-lg font-bold text-theme-primary mb-2 flex items-center gap-2">
                      <InformationCircleIcon className="w-5 h-5 text-theme-help-icon" />
                      このアプリについて
                    </h4>
                    <p className="text-sm text-theme-secondary leading-relaxed">
                      Medical Voice Scribeは、音声による医療問診を自動的にSOAPカルテ形式に変換するデモアプリケーションです。
                      医療現場での記録業務の効率化を目的としています。
                    </p>
                    <p className="text-sm text-theme-secondary leading-relaxed mt-3">
                      入っている記録はすべて架空のサンプルで、実在の患者の情報は含みません。
                      記録はこのブラウザにのみ保存され、サーバーには送られません。
                      編集も削除も自由に試せます。消しても「記録セッション」の「サンプルを復元」で元に戻せます。
                    </p>
                  </div>
                  <div>
                    <h4 className="text-lg font-bold text-theme-primary mb-3 flex items-center gap-2">
                      <ClipboardDocumentIcon className="w-5 h-5 text-theme-help-icon" />
                      基本的な使い方
                    </h4>
                    <ol className="space-y-3 text-sm text-theme-secondary">
                      {[
                        { n: 1, strong: "録音ボタンをクリック", rest: "して、音声入力を開始します。マイクの使用許可を求められた場合は許可してください。" },
                        { n: 2, strong: null, rest: "医師と患者の会話を自然に話します。問診内容、症状、診察結果などを含めてください。" },
                        { n: 3, strong: "停止ボタン", pre: "録音が完了したら", rest: "をクリックし、テキスト化された内容を確認します。" },
                        { n: 4, strong: "「SOAP生成」ボタン", pre: "必要に応じてテキストを編集し、", rest: "をクリックします。" },
                        { n: 5, strong: "SOAP形式のカルテ", pre: "AIが自動的に", rest: "を生成します。" },
                      ].map(({ n, strong, pre, rest }) => (
                        <li key={n} className="flex gap-3">
                          <span className="flex-shrink-0 w-6 h-6 bg-theme-help-number text-white rounded-full flex items-center justify-center text-xs font-bold">{n}</span>
                          <div>{pre}{strong && <span className="font-semibold">{strong}</span>}{!pre && !strong ? rest : rest}</div>
                        </li>
                      ))}
                    </ol>
                  </div>
                  <div>
                    <h4 className="text-lg font-bold text-theme-primary mb-3 flex items-center gap-2">
                      <PuzzlePieceIcon className="w-5 h-5 text-theme-help-icon" />
                      主な機能
                    </h4>
                    <div className="grid sm:grid-cols-2 gap-3 text-sm">
                      {[
                        { Icon: MicrophoneIcon,    title: "音声入力", desc: "ブラウザの音声認識機能を使用してリアルタイムに文字起こし" },
                        { Icon: CpuChipIcon,       title: "AI生成",   desc: `OpenAI ${AVAILABLE_MODELS[0].name}を使用したSOAPカルテの自動生成` },
                        { Icon: SpeakerWaveIcon,   title: "読み上げ", desc: "生成されたカルテをシステム音声で読み上げ（速度・音声調整可能）" },
                        { Icon: CloudArrowDownIcon, title: "保存・共有", desc: "JSON/CSV形式でエクスポート、インポートが可能" },
                      ].map(({ Icon, title, desc }) => (
                        <div key={title} className="bg-theme-modal-card rounded-lg p-3 border border-theme-border">
                          <div className="font-semibold text-theme-primary mb-1 flex items-center gap-1.5"><Icon className="w-4 h-4 text-theme-help-icon flex-shrink-0" />{title}</div>
                          <div className="text-theme-secondary text-xs">{desc}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div>
                    <h4 className="text-lg font-bold text-theme-primary mb-3 flex items-center gap-2">
                      <DocumentTextIcon className="w-5 h-5 text-theme-help-icon" />
                      SOAP形式とは
                    </h4>
                    <div className="space-y-2 text-sm">
                      {[
                        { letter: "S", label: "Subjective（主観的情報）", desc: "患者が訴える症状や感じていること", color: "var(--soap-s)" },
                        { letter: "O", label: "Objective（客観的情報）", desc: "測定可能な検査結果やバイタルサイン", color: "var(--soap-o)" },
                        { letter: "A", label: "Assessment（評価）", desc: "診断名や臨床的な評価・判断", color: "var(--soap-a)" },
                        { letter: "P", label: "Plan（計画）", desc: "治療方針、処方、追加検査、フォローアップ", color: "var(--soap-p)" },
                      ].map(({ letter, label, desc, color }) => (
                        <div key={letter} className="flex gap-3">
                          <div className="flex-shrink-0 w-6 h-6 text-white rounded flex items-center justify-center text-xs font-bold" style={{ background: color }}>{letter}</div>
                          <div>
                            <span className="font-semibold text-theme-primary">{label}</span>
                            <p className="text-theme-secondary text-xs mt-0.5">{desc}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="bg-theme-warning border border-theme-warning rounded-lg p-4">
                    <h4 className="text-sm font-bold text-theme-warning mb-2 flex items-center gap-2">
                      <ExclamationTriangleIcon className="w-5 h-5" />重要な注意事項
                    </h4>
                    <ul className="space-y-1 text-xs text-theme-warning">
                      <li className="flex gap-2"><span>•</span><span>このアプリは<strong>デモンストレーション用途</strong>です。実際の臨床現場での使用は想定していません。</span></li>
                      <li className="flex gap-2"><span>•</span><span>生成されたカルテ内容は必ず<strong>医療従事者が確認・修正</strong>してください。</span></li>
                      <li className="flex gap-2"><span>•</span><span>個人情報や機密情報を含むデータの入力は<strong>避けてください</strong>。</span></li>
                      <li className="flex gap-2"><span>•</span><span>音声認識の精度はブラウザやマイクの品質に依存します。</span></li>
                    </ul>
                  </div>
                </div>
              )}

              {/* ── 時計 tab ── */}
              {helpTab === "clock" && (
                <div className="space-y-6">
                  <div>
                    <h4 className="text-lg font-bold text-theme-primary mb-2 flex items-center gap-2">
                      <InformationCircleIcon className="w-5 h-5 text-theme-help-icon" />
                      時計モードについて
                    </h4>
                    <p className="text-sm text-theme-secondary leading-relaxed">
                      フルスクリーンで現在時刻・ストップウォッチ・ポモドーロタイマーを表示します。診察室や待合室の大型ディスプレイでの利用を想定しています。
                    </p>
                  </div>
                  <div>
                    <h4 className="text-lg font-bold text-theme-primary mb-3 flex items-center gap-2">
                      <PuzzlePieceIcon className="w-5 h-5 text-theme-help-icon" />
                      主な機能
                    </h4>
                    <div className="grid sm:grid-cols-2 gap-3 text-sm">
                      {[
                        { Icon: ClockIcon,      title: "時計",            desc: "現在時刻を大きく表示。24時間/12時間切り替え、秒表示・日付表示のオン/オフが可能" },
                        { Icon: ArrowPathIcon,  title: "ストップウォッチ",   desc: "スタート・ストップ・ラップ記録・リセット機能付き。ラップタイムを一覧表示" },
                        { Icon: PlayIcon,       title: "ポモドーロタイマー", desc: "25分作業/5分休憩サイクル。Brown Noise・チャイム・振動・画面点滅通知付き" },
                      ].map(({ Icon, title, desc }) => (
                        <div key={title} className="bg-theme-modal-card rounded-lg p-3 border border-theme-border">
                          <div className="font-semibold text-theme-primary mb-1 flex items-center gap-1.5"><Icon className="w-4 h-4 text-theme-help-icon flex-shrink-0" />{title}</div>
                          <div className="text-theme-secondary text-xs">{desc}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div>
                    <h4 className="text-lg font-bold text-theme-primary mb-3 flex items-center gap-2">
                      <ClipboardDocumentIcon className="w-5 h-5 text-theme-help-icon" />
                      使い方
                    </h4>
                    <ol className="space-y-3 text-sm text-theme-secondary">
                      <li className="flex gap-3">
                        <span className="flex-shrink-0 w-6 h-6 bg-theme-help-number text-white rounded-full flex items-center justify-center text-xs font-bold">1</span>
                        <div>ヘッダーの<span className="font-semibold">「時計」タブ</span>をクリックして時計モードに切り替えます。</div>
                      </li>
                      <li className="flex gap-3">
                        <span className="flex-shrink-0 w-6 h-6 bg-theme-help-number text-white rounded-full flex items-center justify-center text-xs font-bold">2</span>
                        <div>画面上部のボタンで<span className="font-semibold">「時計」と「ストップウォッチ」</span>を切り替えられます。</div>
                      </li>
                      <li className="flex gap-3">
                        <span className="flex-shrink-0 w-6 h-6 bg-theme-help-number text-white rounded-full flex items-center justify-center text-xs font-bold">3</span>
                        <div>時計モードでは画面下部の<span className="font-semibold">チェックボックス</span>で24時間表示・秒・日付をカスタマイズできます。</div>
                      </li>
                      <li className="flex gap-3">
                        <span className="flex-shrink-0 w-6 h-6 bg-theme-help-number text-white rounded-full flex items-center justify-center text-xs font-bold">4</span>
                        <div>ストップウォッチは<span className="font-semibold">「スタート」→「ストップ」→「リセット」</span>で操作します。走行中に「ラップ」ボタンで区間タイムを記録できます。</div>
                      </li>
                    </ol>
                  </div>
                </div>
              )}

              {/* ── 音声メモ tab ── */}
              {helpTab === "voice" && (
                <div className="space-y-6">
                  <div>
                    <h4 className="text-lg font-bold text-theme-primary mb-2 flex items-center gap-2">
                      <InformationCircleIcon className="w-5 h-5 text-theme-help-icon" />
                      音声メモモードについて
                    </h4>
                    <p className="text-sm text-theme-secondary leading-relaxed">
                      音声を録音してテキスト化し、AIで整理・要約できる汎用音声メモツールです。会議・講義・ブレインストーミングなど幅広い用途に利用できます。
                    </p>
                  </div>
                  <div>
                    <h4 className="text-lg font-bold text-theme-primary mb-3 flex items-center gap-2">
                      <ClipboardDocumentIcon className="w-5 h-5 text-theme-help-icon" />
                      使い方
                    </h4>
                    <ol className="space-y-3 text-sm text-theme-secondary">
                      <li className="flex gap-3">
                        <span className="flex-shrink-0 w-6 h-6 bg-theme-help-number text-white rounded-full flex items-center justify-center text-xs font-bold">1</span>
                        <div><span className="font-semibold">「録音」ボタン</span>をクリックして音声入力を開始します。初回はマイクのアクセス許可が必要です。</div>
                      </li>
                      <li className="flex gap-3">
                        <span className="flex-shrink-0 w-6 h-6 bg-theme-help-number text-white rounded-full flex items-center justify-center text-xs font-bold">2</span>
                        <div>録音が完了したら停止ボタンをクリック。<span className="font-semibold">テキストが自動でグループに保存</span>されます。</div>
                      </li>
                      <li className="flex gap-3">
                        <span className="flex-shrink-0 w-6 h-6 bg-theme-help-number text-white rounded-full flex items-center justify-center text-xs font-bold">3</span>
                        <div><span className="font-semibold">「AI整理」</span>でテキストを読みやすく整形、<span className="font-semibold">「AI要約」</span>で要点・アクションアイテムを抽出します。</div>
                      </li>
                      <li className="flex gap-3">
                        <span className="flex-shrink-0 w-6 h-6 bg-theme-help-number text-white rounded-full flex items-center justify-center text-xs font-bold">4</span>
                        <div>「<span className="font-semibold">+新しいグループ</span>」で追加録音し、複数グループを分けて管理できます。</div>
                      </li>
                    </ol>
                  </div>
                  <div>
                    <h4 className="text-lg font-bold text-theme-primary mb-3 flex items-center gap-2">
                      <PuzzlePieceIcon className="w-5 h-5 text-theme-help-icon" />
                      主な機能
                    </h4>
                    <div className="grid sm:grid-cols-2 gap-3 text-sm">
                      {[
                        { Icon: MicrophoneIcon,      title: "音声録音",    desc: "Web Speech APIによるリアルタイム文字起こし。複数グループで管理可能" },
                        { Icon: SparklesIcon,        title: "AI整理",     desc: "録音テキストを読みやすい文章に自動整形。冗長な部分を削除し構造化" },
                        { Icon: DocumentTextIcon,    title: "AI要約",     desc: "要点・アクションアイテム・キーワードを自動抽出してコンパクトに表示" },
                        { Icon: DocumentDuplicateIcon, title: "コピー＆共有", desc: "整理・要約したテキストをワンクリックでクリップボードにコピー" },
                      ].map(({ Icon, title, desc }) => (
                        <div key={title} className="bg-theme-modal-card rounded-lg p-3 border border-theme-border">
                          <div className="font-semibold text-theme-primary mb-1 flex items-center gap-1.5"><Icon className="w-4 h-4 text-theme-help-icon flex-shrink-0" />{title}</div>
                          <div className="text-theme-secondary text-xs">{desc}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

            </div>

            {/* Footer */}
            <div className="px-6 py-4 border-t border-theme-soft bg-theme-modal-footer flex justify-between items-center rounded-b-2xl">
              {helpTab === "medical" && appMode === "medical" && (
                <button
                  onClick={() => { setShowHelp(false); setShowOnboardingVideo(true); }}
                  className="flex items-center gap-2 px-4 py-2 text-sm font-medium text-theme-secondary hover:text-theme-primary transition-colors border border-theme-border rounded-lg hover:bg-theme-card"
                >
                  <PlayIcon className="w-4 h-4" />
                  デモ動画を見る
                </button>
              )}
              <button
                onClick={() => setShowHelp(false)}
                className="ml-auto px-5 py-2 text-sm font-medium text-white rounded-lg focus:outline-none focus:ring-2 focus:ring-offset-2 transition-colors whitespace-nowrap"
                style={{ background: "var(--gradient-primary)" }}
              >
                閉じる
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Onboarding Video Modal */}
      {showOnboardingVideo && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/80 backdrop-blur-md" role="dialog" aria-modal="true" aria-labelledby="onboarding-video-title">
          <div className="bg-[#0f172a] rounded-2xl shadow-2xl max-w-5xl w-full flex flex-col border border-white/10 overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-white/5 bg-white/5">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-lg bg-brand flex items-center justify-center">
                  <PlayIcon className="w-5 h-5 text-white" />
                </div>
                <div>
                  <h3 id="onboarding-video-title" className="text-lg font-bold text-white">製品デモ動画</h3>
                  <p className="text-xs text-ink-faint">Medical Scribe Flow の使い方</p>
                </div>
              </div>
              <button
                onClick={() => { setShowOnboardingVideo(false); setShowHelp(true); setHelpTab("medical"); }}
                className="text-ink-faint hover:text-white transition-colors p-2 hover:bg-white/10 rounded-full"
                aria-label="動画を閉じる"
              >
                <XMarkIcon className="w-6 h-6" />
              </button>
            </div>
            <div className="relative aspect-video bg-black">
              <video
                src="/video.mp4"
                className="w-full h-full"
                controls
                onEnded={() => { setShowOnboardingVideo(false); setShowHelp(true); setHelpTab("medical"); }}
              />
            </div>
            <div className="px-6 py-4 bg-white/5 flex justify-between items-center">
              <p className="text-xs text-ink-faint">※ 音声が流れますのでご注意ください</p>
              <button
                onClick={() => { setShowOnboardingVideo(false); setShowHelp(true); setHelpTab("medical"); }}
                className="px-6 py-2 bg-brand-strong hover:bg-brand text-white rounded-lg font-bold text-sm transition-colors shadow-lg shadow-brand/20"
              >
                はじめる
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Shortcuts Modal */}
      {showShortcutsModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-theme-overlay backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="shortcuts-modal-title">
          <div className="bg-theme-modal backdrop-blur-xl rounded-2xl shadow-2xl max-w-2xl w-full max-h-[85vh] flex flex-col border border-theme-modal">
            {/* Header */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-white/10 bg-theme-modal-header rounded-t-2xl">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-lg bg-white/20 flex items-center justify-center">
                  <KeyboardIcon className="w-6 h-6 text-white" />
                </div>
                <div>
                  <h3 id="shortcuts-modal-title" className="text-xl font-bold text-white">ショートカット設定</h3>
                  <p className="text-xs text-white/70">クリックしてキー割り当てを変更できます</p>
                </div>
              </div>
              <button
                onClick={() => { setShowShortcutsModal(false); setEditingShortcutId(null); }}
                className="text-white/60 hover:text-white transition-colors"
                aria-label="閉じる"
                data-tooltip-bottom="閉じる"
              >
                <XMarkIcon className="w-6 h-6" />
              </button>
            </div>

            {/* Content */}
            <div className="flex-1 overflow-y-auto p-0 bg-theme-modal-content">
              {/* Mode Toggle */}
              <div className="px-6 py-4 border-b border-theme-soft bg-theme-modal-content-alt">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="font-medium text-theme-primary">修飾キーショートカットを使用</div>
                    <div className="text-xs text-theme-secondary mt-0.5">
                      オンにすると、テキスト入力中でも{""}
                      <span className="font-mono bg-theme-highlight px-1 rounded">Cmd+R</span>{""}
                      などで操作できます
                    </div>
                  </div>
                  <button
                    onClick={() => handleUseModifiersChange(!useModifiers)}
                    className={`relative inline-flex h-6 w-11 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-brand focus:ring-offset-2 ${useModifiers ? "bg-brand-strong" : "bg-line bg-surface-raised"}`}
                    role="switch"
                    aria-checked={useModifiers}
                    aria-label="修飾キーショートカットを使用"
                  >
                    <span aria-hidden="true" className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${useModifiers ? "translate-x-5" : "translate-x-0"}`} />
                  </button>
                </div>
              </div>

              {/* Clock Toggle */}
              <div className="px-6 py-4 border-b border-theme-soft bg-theme-modal-content-alt">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="font-medium text-theme-primary">時計を表示</div>
                    <div className="text-xs text-theme-secondary mt-0.5">ヘッダーに現在時刻と録音経過時間を表示します</div>
                  </div>
                  <button
                    onClick={() => setShowClock(!showClock)}
                    className={`relative inline-flex h-6 w-11 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-brand focus:ring-offset-2 ${showClock ? "bg-brand-strong" : "bg-line bg-surface-raised"}`}
                    role="switch"
                    aria-checked={showClock}
                    aria-label="時計を表示"
                  >
                    <span aria-hidden="true" className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${showClock ? "translate-x-5" : "translate-x-0"}`} />
                  </button>
                </div>
              </div>

              <div className="divide-y divide-theme-soft">
                {SHORTCUT_GROUPS.map((group) => {
                  const groupShortcuts = SHORTCUT_DEFS.filter((def) => def.group === group.id);
                  if (groupShortcuts.length === 0) return null;
                  return (
                    <div key={group.id}>
                      <div className="px-6 py-2 bg-theme-card sticky top-0">
                        <span className="text-xs font-semibold text-theme-accent uppercase tracking-wider">{group.label}</span>
                      </div>
                      {groupShortcuts.map((def) => {
                        const isEditing = editingShortcutId === def.id;
                        const current = shortcuts[def.id] || def.default;
                        const platformDefault = getPlatformDefaultShortcuts(useModifiers)[def.id];
                        return (
                          <div
                            key={def.id}
                            className={`flex items-center justify-between px-6 py-3 transition-colors ${isEditing ? "bg-theme-highlight" : "hover:bg-theme-card"}`}
                          >
                            <span className="text-sm text-theme-primary pl-2">{def.label}</span>
                            <div className="flex items-center gap-3">
                              <button
                                onClick={() => setEditingShortcutId(def.id)}
                                className={`min-w-[100px] px-3 py-1.5 rounded-md text-sm font-mono border transition-all ${
                                  isEditing
                                    ? "bg-theme-surface border-brand text-theme-accent ring-2 ring-brand-soft"
                                    : "bg-theme-surface border-theme-light text-theme-primary hover:border-theme-accent"
                                }`}
                              >
                                {isEditing ? "キーを入力..." : formatShortcut(current)}
                              </button>
                              {JSON.stringify(current) !== JSON.stringify(platformDefault) && (
                                <button
                                  onClick={() => handleShortcutChange(def.id, platformDefault)}
                                  className="p-1.5 text-theme-tertiary hover:text-danger-fg transition-colors"
                                  title="デフォルトに戻す"
                                >
                                  <ArrowLeftIcon className="w-4 h-4" />
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Footer */}
            <div className="px-6 py-4 border-t border-theme-soft bg-theme-modal-footer flex justify-between items-center">
              <button
                onClick={handleResetSettings}
                className="text-xs text-theme-tertiary hover:text-danger-fg flex items-center gap-1 transition-colors"
              >
                <TrashIcon className="w-4 h-4" />
                設定をリセット
              </button>
              <button
                onClick={() => { setShowShortcutsModal(false); setEditingShortcutId(null); }}
                className="px-5 py-2 text-sm font-medium text-white bg-theme-primary rounded-md hover:opacity-90 transition-opacity"
              >
                完了
              </button>
            </div>
          </div>
        </div>
      )}

      </main>

      {/* Hidden file input for import */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".json"
        onChange={handleFileImport}
        className="hidden"
        aria-label="JSONファイルを選択"
      />

      {/* 診療サポートウィジェット（医療モード専用） */}
      {appMode === "medical" && (
        <ChatSupportWidget
          soapNote={result}
          transcript={transcript}
          selectedModel={selectedModel}
          isRecording={isRecording}
          isAnalyzing={loading || isStreaming}
          isOpen={isChatOpen}
          onToggle={setIsChatOpen}
        />
      )}

      {/* セッション管理ドロワー */}
      <SessionDrawer
        open={isSessionDrawerOpen}
        onClose={() => setIsSessionDrawerOpen(false)}
        store={recordStore}
        onStoreChange={handleSessionSwitch}
        onBeforeSwitch={saveCurrentSession}
      />

      {/* Portal Sample Menu (renders at document.body to escape overflow:hidden) */}
      {typeof window !== "undefined" &&
        showSampleMenu &&
        sampleMenuButtonRef.current &&
        createPortal(
          (() => {
            const rect = sampleMenuButtonRef.current!.getBoundingClientRect();
            return (
              <div
                className="sample-menu"
                data-sample-menu
                style={{
                  position: "fixed",
                  top: rect.bottom + 6,
                  right: window.innerWidth - rect.right,
                }}
              >
                {SAMPLE_INTERVIEWS.map((sample) => (
                  <button
                    key={sample.id}
                    className="sample-menu-item"
                    onClick={() => {
                      setTranscript(sample.text);
                      setShowSampleMenu(false);
                    }}
                  >
                    <div className="font-semibold text-theme-primary text-xs">
                      {sample.label}
                    </div>
                    <div className="sample-menu-item-desc">
                      {sample.description}
                    </div>
                  </button>
                ))}
              </div>
            );
          })(),
          document.body,
        )}

      {/* Portal Tooltip (renders at document.body to escape overflow:hidden) */}
      {typeof window !== "undefined" &&
        tooltip &&
        createPortal(
          <div
            className={`portal-tooltip ${tooltip.position === "bottom" ? "portal-tooltip-bottom" : ""}`}
            style={{
              position: "fixed",
              left: tooltip.x,
              top: tooltip.y,
              transform:
                tooltip.position === "top"
                  ? "translateX(-50%) translateY(-100%)"
                  : "translateX(-50%)",
              zIndex: 99999,
              pointerEvents: "none",
            }}
            role="tooltip"
          >
            {tooltip.position === "bottom" && (
              <div className="portal-tooltip-arrow portal-tooltip-arrow-top" />
            )}
            <div className="portal-tooltip-content">{tooltip.text}</div>
            {tooltip.position === "top" && (
              <div className="portal-tooltip-arrow portal-tooltip-arrow-bottom" />
            )}
          </div>,
          document.body,
        )}
    </div>
  );
}
