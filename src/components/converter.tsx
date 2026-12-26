import { useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import { flushSync } from "react-dom";
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Link2,
  Moon,
  Plus,
  RefreshCw,
  RotateCcw,
  Sun,
  Trash2,
  Unlink2,
  X,
} from "lucide-react";
import {
  ACCEPT_ATTRIBUTE,
  convertImage,
  downloadBlob,
  formatBytes,
  getFormatLabel,
  isSupportedImage,
  outputName,
  preparePreview,
  type ConvertedImage,
  type OutputFormat,
  type ResizeOptions,
} from "@/lib/convert";
import { createZipBlob } from "@/lib/zip";

type Theme = "dark" | "light";
type Phase = "idle" | "converting" | "done" | "error";
type RatioPreset = "original" | "1:1" | "1:2" | "2:1" | "4:3" | "16:9" | "9:16" | "free";
type ItemStatus = "loading" | "ready" | "converting" | "done" | "error";

type QueueItem = {
  id: string;
  file: File;
  previewUrl: string | null;
  width: number;
  height: number;
  formatLabel: string;
  status: ItemStatus;
  previewFailed?: boolean;
  error?: string;
  result: ConvertedImage | null;
};

type ViewTransitionLike = {
  ready: Promise<void>;
  finished: Promise<void>;
};

type DocumentWithViewTransition = Document & {
  startViewTransition?: (updateCallback: () => void) => ViewTransitionLike;
};

const MAX_FILES = 50;
const PREVIEW_CONCURRENCY = 3;
const READY = "Output Preview / Ready for conversion";

const RATIO_OPTIONS: { id: RatioPreset; label: string; value?: number }[] = [
  { id: "original", label: "Asli" },
  { id: "1:1", label: "1:1", value: 1 },
  { id: "1:2", label: "1:2", value: 1 / 2 },
  { id: "2:1", label: "2:1", value: 2 },
  { id: "4:3", label: "4:3", value: 4 / 3 },
  { id: "16:9", label: "16:9", value: 16 / 9 },
  { id: "9:16", label: "9:16", value: 9 / 16 },
  { id: "free", label: "Bebas" },
];

function getActiveRatio(preset: RatioPreset, singleSource: QueueItem | null): number | null {
  if (preset === "free") return null;
  if (preset === "original") {
    return singleSource && singleSource.height > 0
      ? singleSource.width / singleSource.height
      : 1;
  }
  const found = RATIO_OPTIONS.find((item) => item.id === preset);
  return found?.value ?? null;
}

function revokeItemUrls(item: QueueItem) {
  if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
  if (item.result?.url) URL.revokeObjectURL(item.result.url);
}

function FileGlyph() {
  return (
    <div className="file-glyph" aria-hidden="true">
      <svg viewBox="0 0 64 72" width="74" height="78" fill="none">
        <path
          d="M16 8h22.5L50 19.5V60a6 6 0 0 1-6 6H16a6 6 0 0 1-6-6V14a6 6 0 0 1 6-6z"
          stroke="currentColor"
          strokeWidth="2.4"
        />
        <path d="M38 8.5V20H50" stroke="currentColor" strokeWidth="2.4" />
        <circle cx="30" cy="40" r="8" stroke="currentColor" strokeWidth="2.4" />
      </svg>
      <span className="plus-badge">
        <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
          <path d="M6 1.5v9M1.5 6h9" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      </span>
    </div>
  );
}

export function Converter() {
  const [format, setFormat] = useState<OutputFormat>("svg");
  const [theme, setTheme] = useState<Theme>("dark");
  const [items, setItems] = useState<QueueItem[]>([]);
  const [phase, setPhase] = useState<Phase>("idle");
  const [message, setMessage] = useState(READY);
  const [hot, setHot] = useState(false);
  const [progress, setProgress] = useState({ current: 0, total: 0 });
  const [isZipping, setIsZipping] = useState(false);

  const [widthInput, setWidthInput] = useState("");
  const [heightInput, setHeightInput] = useState("");
  const [ratioPreset, setRatioPreset] = useState<RatioPreset>("original");

  const itemsRef = useRef<QueueItem[]>([]);
  const idCounterRef = useRef(0);
  const convertRunIdRef = useRef(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const activeThemeTimerRef = useRef<number | null>(null);
  itemsRef.current = items;

  const isBatch = items.length > 1;
  const singleSource = items.length === 1 ? items[0]! : null;

  const doneItems = useMemo(
    () => items.filter((item) => item.status === "done" && item.result !== null),
    [items],
  );
  const errorItems = useMemo(
    () => items.filter((item) => item.status === "error"),
    [items],
  );
  const readyCount = useMemo(
    () => items.filter((item) => !item.previewFailed && item.status !== "loading").length,
    [items],
  );
  const loadingCount = useMemo(
    () => items.filter((item) => item.status === "loading").length,
    [items],
  );

  const batchSummary = useMemo(() => {
    if (doneItems.length === 0) return null;
    const totalInput = doneItems.reduce((sum, item) => sum + item.file.size, 0);
    const totalOutput = doneItems.reduce((sum, item) => sum + (item.result?.bytes ?? 0), 0);
    const savedPct =
      totalInput > totalOutput ? Math.round((1 - totalOutput / totalInput) * 100) : 0;
    return { totalInput, totalOutput, savedPct };
  }, [doneItems]);

  useEffect(() => {
    const stored = window.localStorage.getItem("ummam-theme");
    const next: Theme =
      stored === "light" || document.documentElement.classList.contains("light") ? "light" : "dark";
    setTheme(next);
    document.documentElement.classList.toggle("light", next === "light");
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute("content", next === "light" ? "#eef3fa" : "#000000");
    }
  }, []);

  useEffect(() => {
    return () => {
      convertRunIdRef.current++;
      for (const item of itemsRef.current) {
        revokeItemUrls(item);
      }
      if (activeThemeTimerRef.current !== null) {
        window.clearTimeout(activeThemeTimerRef.current);
      }
    };
  }, []);

  function applyTheme(next: Theme, event?: ReactMouseEvent<HTMLButtonElement>) {
    if (next === theme) return;

    const doc = document as DocumentWithViewTransition;
    const root = document.documentElement;
    const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const commitTheme = () => {
      setTheme(next);
      root.classList.toggle("light", next === "light");
      window.localStorage.setItem("ummam-theme", next);
      const metaTheme = document.querySelector('meta[name="theme-color"]');
      if (metaTheme) {
        metaTheme.setAttribute("content", next === "light" ? "#eef3fa" : "#000000");
      }
    };

    if (prefersReducedMotion) {
      commitTheme();
      return;
    }

    const rect = event?.currentTarget.getBoundingClientRect();
    const x = rect ? rect.left + rect.width / 2 : window.innerWidth - 48;
    const y = rect ? rect.top + rect.height / 2 : 40;
    const maxRadius = Math.hypot(
      Math.max(x, window.innerWidth - x),
      Math.max(y, window.innerHeight - y),
    );
    const feather = Math.max(180, Math.round(maxRadius * 0.24));

    root.style.setProperty("--theme-x", `${Math.round(x)}px`);
    root.style.setProperty("--theme-y", `${Math.round(y)}px`);
    root.style.setProperty("--theme-r-start", `${-feather}px`);
    root.style.setProperty("--theme-r-end", `${Math.ceil(maxRadius + 24)}px`);
    root.style.setProperty("--theme-feather", `${feather}px`);

    if (activeThemeTimerRef.current !== null) {
      window.clearTimeout(activeThemeTimerRef.current);
      activeThemeTimerRef.current = null;
    }

    if (typeof doc.startViewTransition === "function") {
      root.dataset.themeDirection = next === "light" ? "to-light" : "to-dark";
      root.classList.add("is-theme-transitioning");

      const transition = doc.startViewTransition(() => {
        flushSync(commitTheme);
      });

      transition.finished
        .catch(() => {})
        .finally(() => {
          root.classList.remove("is-theme-transitioning");
          delete root.dataset.themeDirection;
        });

      return;
    }

    const wave = document.createElement("div");
    wave.className =
      next === "light" ? "theme-fallback-wave is-to-light" : "theme-fallback-wave is-to-dark";
    wave.style.setProperty("--theme-x", `${Math.round(x)}px`);
    wave.style.setProperty("--theme-y", `${Math.round(y)}px`);
    wave.style.setProperty("--theme-wave-size", `${Math.ceil(maxRadius * 2.6)}px`);
    document.body.appendChild(wave);

    requestAnimationFrame(() => {
      wave.classList.add("is-expanding");
    });

    window.setTimeout(() => {
      commitTheme();
    }, 180);

    activeThemeTimerRef.current = window.setTimeout(() => {
      wave.remove();
      activeThemeTimerRef.current = null;
    }, 820);
  }

  function openFilePicker() {
    if (phase === "converting") return;
    fileInputRef.current?.click();
  }

  function clearResults(resetStatus = true) {
    setItems((prev) =>
      prev.map((item) => {
        if (item.result?.url) URL.revokeObjectURL(item.result.url);
        if (item.previewFailed || item.status === "loading") {
          return { ...item, result: null };
        }
        return {
          ...item,
          result: null,
          status: resetStatus ? "ready" : item.status,
          error: resetStatus ? undefined : item.error,
        };
      }),
    );
  }

  function markDirty() {
    clearResults(true);
    setProgress({ current: 0, total: 0 });
    if (phase !== "converting") {
      setPhase("idle");
      setMessage(READY);
    }
  }

  async function takeFiles(fileList: FileList | File[] | null | undefined) {
    if (!fileList || phase === "converting") return;
    const incoming = Array.from(fileList);
    if (incoming.length === 0) return;

    const currentCount = itemsRef.current.length;
    const remaining = MAX_FILES - currentCount;

    if (remaining <= 0) {
      setPhase("error");
      setMessage(`Maksimal ${MAX_FILES} file. Hapus beberapa file dulu untuk menambah yang baru.`);
      return;
    }

    const supported: File[] = [];
    let unsupportedCount = 0;
    for (const file of incoming) {
      if (isSupportedImage(file)) {
        supported.push(file);
      } else {
        unsupportedCount++;
      }
    }

    if (supported.length === 0) {
      setPhase("error");
      setMessage(
        incoming.length === 1
          ? "Format file tidak dikenali sebagai gambar yang didukung."
          : "Tidak ada file dengan format gambar yang didukung.",
      );
      return;
    }

    const accepted = supported.slice(0, remaining);
    const overflowCount = supported.length - accepted.length;
    const nextTotal = currentCount + accepted.length;

    const newItems: QueueItem[] = accepted.map((file) => ({
      id: `img-${++idCounterRef.current}`,
      file,
      previewUrl: null,
      width: 0,
      height: 0,
      formatLabel: getFormatLabel(file),
      status: "loading",
      result: null,
    }));

    setItems((prev) => {
      const resetPrev = prev.map((item) => {
        if (item.result?.url) URL.revokeObjectURL(item.result.url);
        return {
          ...item,
          result: null,
          status: item.previewFailed ? "error" : item.status === "loading" ? "loading" : "ready",
          error: item.previewFailed ? item.error : undefined,
        };
      });
      return [...resetPrev, ...newItems];
    });

    // Clear fixed pixel inputs when switching into multi-file mode so each image keeps its own size
    if (nextTotal > 1) {
      setRatioPreset("original");
      setWidthInput("");
      setHeightInput("");
    }

    setPhase("idle");
    const notices: string[] = [];
    if (overflowCount > 0) {
      notices.push(`batas maks. ${MAX_FILES} file (${overflowCount} file dilewati)`);
    }
    if (unsupportedCount > 0) {
      notices.push(`${unsupportedCount} format tidak didukung dilewati`);
    }
    setMessage(
      notices.length > 0
        ? `Membaca ${accepted.length} file… (${notices.join(", ")})`
        : `Membaca ${accepted.length} file…`,
    );

    // Process previews with bounded concurrency so 50 files stay responsive
    let cursor = 0;
    let firstLoaded: { width: number; height: number } | null = null;

    const worker = async () => {
      while (cursor < newItems.length) {
        const current = newItems[cursor++];
        if (!current) break;

        try {
          const preview = await preparePreview(current.file);
          const stillExists = itemsRef.current.some((item) => item.id === current.id);
          if (!stillExists) {
            URL.revokeObjectURL(preview.url);
            continue;
          }

          if (!firstLoaded) {
            firstLoaded = { width: preview.width, height: preview.height };
          }

          setItems((prev) =>
            prev.map((item) =>
              item.id === current.id
                ? {
                    ...item,
                    previewUrl: preview.url,
                    width: preview.width,
                    height: preview.height,
                    formatLabel: preview.formatLabel,
                    status: "ready",
                    previewFailed: false,
                    error: undefined,
                  }
                : item,
            ),
          );
        } catch (error) {
          const errText =
            error instanceof Error
              ? error.message
              : `Gagal membaca file ${current.formatLabel}.`;
          setItems((prev) =>
            prev.map((item) =>
              item.id === current.id
                ? {
                    ...item,
                    status: "error",
                    previewFailed: true,
                    error: errText,
                  }
                : item,
            ),
          );
        }
      }
    };

    const workerCount = Math.min(PREVIEW_CONCURRENCY, newItems.length);
    await Promise.all(Array.from({ length: workerCount }, () => worker()));

    if (itemsRef.current.length === 1 && firstLoaded) {
      setRatioPreset("original");
      setWidthInput(String(firstLoaded.width));
      setHeightInput(String(firstLoaded.height));
    }

    if (itemsRef.current.length === 1 && itemsRef.current[0]?.previewFailed) {
      setPhase("error");
      setMessage(itemsRef.current[0].error || "Gagal membaca file gambar.");
    } else if (notices.length > 0) {
      setMessage(`${itemsRef.current.length} file siap · ${notices.join(" · ")}`);
    } else {
      setMessage(READY);
    }
  }

  function removeItem(id: string) {
    if (phase === "converting") return;
    const prevList = itemsRef.current;
    const target = prevList.find((item) => item.id === id);
    if (target) revokeItemUrls(target);

    const nextList = prevList.filter((item) => item.id !== id);
    setItems(nextList);

    if (nextList.length === 0) {
      setWidthInput("");
      setHeightInput("");
      setRatioPreset("original");
      setProgress({ current: 0, total: 0 });
      setPhase("idle");
      setMessage(READY);
    } else if (nextList.length === 1) {
      const only = nextList[0]!;
      if (only.width > 0 && only.height > 0) {
        setRatioPreset("original");
        setWidthInput(String(only.width));
        setHeightInput(String(only.height));
      }
      if (only.status === "done" && only.result) {
        setPhase("done");
        const saved =
          only.file.size > only.result.bytes
            ? ` · ${Math.round((1 - only.result.bytes / only.file.size) * 100)}% lebih kecil`
            : "";
        setMessage(
          `Output Preview / ${only.result.width}×${only.result.height} · ${formatBytes(only.result.bytes)}${saved}`,
        );
      } else {
        setPhase(only.previewFailed ? "error" : "idle");
        setMessage(only.previewFailed ? only.error || "Gagal membaca file." : READY);
      }
    }
  }

  function clearAll() {
    convertRunIdRef.current++;
    for (const item of itemsRef.current) {
      revokeItemUrls(item);
    }
    setItems([]);
    setWidthInput("");
    setHeightInput("");
    setRatioPreset("original");
    setProgress({ current: 0, total: 0 });
    setPhase("idle");
    setIsZipping(false);
    setMessage(READY);
  }

  function chooseFormat(next: OutputFormat) {
    if (phase === "converting" || next === format) return;
    setFormat(next);
    clearResults(true);
    setProgress({ current: 0, total: 0 });
    setPhase("idle");
    setMessage(READY);
  }

  function onWidthChange(raw: string) {
    setWidthInput(raw);
    const w = Number(raw);
    const ratio = getActiveRatio(ratioPreset, singleSource);
    if (!isBatch && ratio && raw !== "" && Number.isFinite(w) && w > 0) {
      setHeightInput(String(Math.max(1, Math.round(w / ratio))));
    } else if (isBatch && ratioPreset !== "original" && ratio && raw !== "" && Number.isFinite(w) && w > 0) {
      setHeightInput(String(Math.max(1, Math.round(w / ratio))));
    }
    markDirty();
  }

  function onHeightChange(raw: string) {
    setHeightInput(raw);
    const h = Number(raw);
    const ratio = getActiveRatio(ratioPreset, singleSource);
    if (!isBatch && ratio && raw !== "" && Number.isFinite(h) && h > 0) {
      setWidthInput(String(Math.max(1, Math.round(h * ratio))));
    } else if (isBatch && ratioPreset !== "original" && ratio && raw !== "" && Number.isFinite(h) && h > 0) {
      setWidthInput(String(Math.max(1, Math.round(h * ratio))));
    }
    markDirty();
  }

  function chooseRatio(next: RatioPreset) {
    setRatioPreset(next);
    const ratio = getActiveRatio(next, singleSource);
    if (ratio && (!isBatch || next !== "original")) {
      const w = Number(widthInput);
      const h = Number(heightInput);
      if (widthInput !== "" && Number.isFinite(w) && w > 0) {
        setHeightInput(String(Math.max(1, Math.round(w / ratio))));
      } else if (heightInput !== "" && Number.isFinite(h) && h > 0) {
        setWidthInput(String(Math.max(1, Math.round(h * ratio))));
      }
    }
    markDirty();
  }

  function toggleLock() {
    chooseRatio(ratioPreset === "free" ? "original" : "free");
  }

  function resetSize() {
    if (isBatch) {
      setRatioPreset("original");
      setWidthInput("");
      setHeightInput("");
      markDirty();
      return;
    }
    if (!singleSource || singleSource.width <= 0 || singleSource.height <= 0) return;
    setRatioPreset("original");
    setWidthInput(String(singleSource.width));
    setHeightInput(String(singleSource.height));
    markDirty();
  }

  async function onConvert() {
    if (items.length === 0) {
      setPhase("error");
      setMessage("Drag & drop file gambar dulu, atau Browse File.");
      return;
    }
    if (phase === "converting") return;
    if (loadingCount > 0) {
      setPhase("error");
      setMessage("Tunggu sebentar sampai semua file selesai dibaca.");
      return;
    }

    const targets = items.filter((item) => !item.previewFailed);
    if (targets.length === 0) {
      setPhase("error");
      setMessage("Tidak ada file gambar valid yang bisa dikonversi.");
      return;
    }

    let resize: ResizeOptions | undefined;
    if (widthInput !== "" || heightInput !== "") {
      const w = Math.round(Number(widthInput));
      const h = Math.round(Number(heightInput));
      if (
        !Number.isFinite(w) ||
        !Number.isFinite(h) ||
        w < 1 ||
        h < 1 ||
        w > 8192 ||
        h > 8192
      ) {
        setPhase("error");
        setMessage("Ukuran piksel harus antara 1 sampai 8192 px.");
        return;
      }
      resize = { width: w, height: h };
    }

    const runId = ++convertRunIdRef.current;
    setPhase("converting");
    setProgress({ current: 0, total: targets.length });
    setMessage(
      targets.length === 1
        ? `Converting to ${format.toUpperCase()}…`
        : `Converting 0 / ${targets.length} to ${format.toUpperCase()}…`,
    );

    clearResults(true);

    let successCount = 0;
    let failCount = 0;
    let totalIn = 0;
    let totalOut = 0;

    for (let i = 0; i < targets.length; i++) {
      if (convertRunIdRef.current !== runId) return;
      const target = targets[i]!;

      setProgress({ current: i + 1, total: targets.length });
      if (targets.length > 1) {
        setMessage(`Converting ${i + 1} / ${targets.length} · ${target.file.name}…`);
      }

      setItems((prev) =>
        prev.map((item) =>
          item.id === target.id
            ? { ...item, status: "converting", error: undefined }
            : item,
        ),
      );

      try {
        const converted = await convertImage(target.file, format, resize);
        if (convertRunIdRef.current !== runId) {
          URL.revokeObjectURL(converted.url);
          return;
        }
        successCount++;
        totalIn += target.file.size;
        totalOut += converted.bytes;

        setItems((prev) =>
          prev.map((item) =>
            item.id === target.id
              ? { ...item, status: "done", result: converted, error: undefined }
              : item,
          ),
        );

        if (targets.length === 1) {
          const saved =
            target.file.size > converted.bytes
              ? ` · ${Math.round((1 - converted.bytes / target.file.size) * 100)}% lebih kecil`
              : "";
          setPhase("done");
          setMessage(
            `Output Preview / ${converted.width}×${converted.height} · ${formatBytes(converted.bytes)}${saved}`,
          );
        }
      } catch (error) {
        if (convertRunIdRef.current !== runId) return;
        failCount++;
        const errText =
          error instanceof Error ? error.message : "Konversi gagal. Coba file gambar lain.";
        setItems((prev) =>
          prev.map((item) =>
            item.id === target.id
              ? { ...item, status: "error", error: errText, result: null }
              : item,
          ),
        );
        if (targets.length === 1) {
          setPhase("error");
          setMessage(errText);
        }
      }
    }

    if (convertRunIdRef.current !== runId) return;

    if (targets.length > 1) {
      if (successCount === 0) {
        setPhase("error");
        setMessage(`Semua ${failCount} file gagal dikonversi.`);
      } else {
        setPhase("done");
        const savedText =
          totalIn > totalOut
            ? ` · hemat ${Math.round((1 - totalOut / totalIn) * 100)}%`
            : "";
        const failText = failCount > 0 ? ` · ${failCount} gagal` : "";
        setMessage(`${successCount} selesai${failText} · ${formatBytes(totalOut)}${savedText}`);
      }
    }
  }

  function onDownloadSingle(item: QueueItem) {
    if (!item.result) return;
    downloadBlob(item.result.blob, outputName(item.file.name, format));
  }

  async function onDownload() {
    if (doneItems.length === 0 || isZipping) return;

    if (doneItems.length === 1) {
      onDownloadSingle(doneItems[0]!);
      return;
    }

    setIsZipping(true);
    try {
      const zipBlob = await createZipBlob(
        doneItems.map((item) => ({
          name: outputName(item.file.name, format),
          blob: item.result!.blob,
        })),
      );
      downloadBlob(zipBlob, `thisisummam-converted-${format}-${doneItems.length}files.zip`);
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Gagal membuat arsip ZIP untuk download.",
      );
    } finally {
      setIsZipping(false);
    }
  }

  const isLocked = ratioPreset !== "free";
  const canDownload = doneItems.length > 0 && phase !== "converting" && !isZipping;
  const progressPct =
    progress.total > 0 ? Math.round((progress.current / progress.total) * 100) : 0;

  return (
    <main className="app">
      <header className="topbar">
        <div>
          <h1 className="brand-name">thisisummam</h1>
          <p className="brand-sub">Convert IMAGE to AVIF or SVG</p>
        </div>
        <div className="controls">
          <span className="convert-label">Convert to:</span>
          <div className="format-switch" role="group" aria-label="Convert to">
            <button
              type="button"
              className={format === "avif" ? "format-btn is-active" : "format-btn"}
              aria-pressed={format === "avif"}
              onClick={() => chooseFormat("avif")}
            >
              AVIF
            </button>
            <button
              type="button"
              className={format === "svg" ? "format-btn is-active" : "format-btn"}
              aria-pressed={format === "svg"}
              onClick={() => chooseFormat("svg")}
            >
              SVG
            </button>
          </div>
          <div
            className={theme === "light" ? "theme-switch is-light" : "theme-switch"}
            role="group"
            aria-label="Tema"
          >
            <span className="theme-thumb" aria-hidden="true" />
            <button
              type="button"
              className={theme === "dark" ? "theme-btn is-active" : "theme-btn"}
              aria-pressed={theme === "dark"}
              aria-label="Mode gelap"
              onClick={(event) => applyTheme("dark", event)}
            >
              <Moon size={18} strokeWidth={2} className="theme-icon theme-icon-moon" />
            </button>
            <button
              type="button"
              className={theme === "light" ? "theme-btn is-active" : "theme-btn"}
              aria-pressed={theme === "light"}
              aria-label="Mode terang"
              onClick={(event) => applyTheme("light", event)}
            >
              <Sun size={18} strokeWidth={2} className="theme-icon theme-icon-sun" />
            </button>
          </div>
        </div>
      </header>

      <section className="stage">
        <div className="panel">
          <div
            className={[
              "dropzone",
              hot ? "is-hot" : "",
              isBatch ? "is-batch" : "",
            ]
              .filter(Boolean)
              .join(" ")}
            onDragOver={(event) => {
              event.preventDefault();
              setHot(true);
            }}
            onDragLeave={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setHot(false);
            }}
            onDrop={(event) => {
              event.preventDefault();
              setHot(false);
              takeFiles(event.dataTransfer.files);
            }}
            onClick={() => {
              if (!isBatch) openFilePicker();
            }}
            role={!isBatch ? "button" : undefined}
            tabIndex={!isBatch ? 0 : undefined}
            onKeyDown={(event) => {
              if (!isBatch && (event.key === "Enter" || event.key === " ")) {
                event.preventDefault();
                openFilePicker();
              }
            }}
          >
            <input
              ref={fileInputRef}
              className="file-input"
              type="file"
              accept={ACCEPT_ATTRIBUTE}
              multiple
              onChange={(event) => {
                takeFiles(event.target.files);
                event.target.value = "";
              }}
            />

            {items.length === 0 && (
              <>
                <FileGlyph />
                <p className="drop-title">Drag &amp; drop IMAGE files here</p>
                <p className="browse-line">atau Browse File</p>
                <span className="batch-hint">Maks. {MAX_FILES} file sekaligus</span>
              </>
            )}

            {singleSource && (
              <>
                <button
                  type="button"
                  className="single-remove-btn"
                  aria-label="Hapus file"
                  title="Hapus file"
                  disabled={phase === "converting"}
                  onClick={(event) => {
                    event.stopPropagation();
                    removeItem(singleSource.id);
                  }}
                >
                  <X size={16} strokeWidth={2.4} />
                </button>
                {singleSource.previewUrl ? (
                  <img className="shot" src={singleSource.previewUrl} alt="" />
                ) : (
                  <FileGlyph />
                )}
                <p className="file-meta">
                  {singleSource.file.name} · {singleSource.formatLabel}
                  {singleSource.width > 0
                    ? ` · ${singleSource.width}×${singleSource.height} px`
                    : ""}{" "}
                  · {formatBytes(singleSource.file.size)}
                </p>
                <p className="browse-line">atau tambah file (maks. {MAX_FILES})</p>
              </>
            )}

            {isBatch && (
              <div className="batch-wrap">
                <div className="batch-head">
                  <span className="batch-count">
                    {items.length} / {MAX_FILES} file
                  </span>
                  <div className="batch-head-actions">
                    <button
                      type="button"
                      className="batch-pill-btn"
                      disabled={phase === "converting" || items.length >= MAX_FILES}
                      onClick={(event) => {
                        event.stopPropagation();
                        openFilePicker();
                      }}
                    >
                      <Plus size={14} strokeWidth={2.4} />
                      <span>Tambah</span>
                    </button>
                    <button
                      type="button"
                      className="batch-pill-btn is-danger"
                      disabled={phase === "converting"}
                      onClick={(event) => {
                        event.stopPropagation();
                        clearAll();
                      }}
                    >
                      <Trash2 size={14} strokeWidth={2.2} />
                      <span>Hapus Semua</span>
                    </button>
                  </div>
                </div>

                <ul className="batch-list" aria-label="Daftar file gambar">
                  {items.map((item) => (
                    <li
                      key={item.id}
                      className={
                        item.status === "error"
                          ? "batch-item is-error"
                          : item.status === "done"
                            ? "batch-item is-done"
                            : "batch-item"
                      }
                    >
                      <div className="batch-thumb">
                        {item.previewUrl ? (
                          <img src={item.previewUrl} alt="" />
                        ) : (
                          <span className="batch-thumb-fallback">{item.formatLabel.slice(0, 4)}</span>
                        )}
                      </div>
                      <div className="batch-info">
                        <span className="batch-name" title={item.file.name}>
                          {item.file.name}
                        </span>
                        <span className="batch-meta">
                          {item.formatLabel}
                          {item.width > 0 ? ` · ${item.width}×${item.height}` : ""} ·{" "}
                          {formatBytes(item.file.size)}
                        </span>
                        {item.previewFailed && item.error && (
                          <span className="batch-item-error">{item.error}</span>
                        )}
                      </div>
                      <button
                        type="button"
                        className="batch-icon-btn"
                        aria-label={`Hapus ${item.file.name}`}
                        title="Hapus file"
                        disabled={phase === "converting"}
                        onClick={(event) => {
                          event.stopPropagation();
                          removeItem(item.id);
                        }}
                      >
                        <X size={14} strokeWidth={2.3} />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>

        <div className="panel">
          <div
            className={[
              "output",
              phase === "converting" ? "is-busy" : "",
              isBatch ? "is-batch" : "",
            ]
              .filter(Boolean)
              .join(" ")}
          >
            {!isBatch ? (
              <>
                <h2 className="output-title">Output</h2>
                {singleSource?.result ? (
                  <div className="output-frame">
                    <img
                      src={singleSource.result.url}
                      alt={`Pratinjau ${format.toUpperCase()}`}
                    />
                  </div>
                ) : (
                  <div className="output-marks" aria-hidden="true">
                    <div className="format-mark">AVIF/SVG</div>
                    <div className="output-dl">
                      <Download size={46} strokeWidth={1.75} />
                    </div>
                  </div>
                )}
                <p
                  className={phase === "error" ? "output-caption is-error" : "output-caption"}
                  aria-live="polite"
                >
                  {message}
                </p>
              </>
            ) : (
              <div className="batch-wrap">
                <div className="batch-head">
                  <h2 className="batch-output-title">Output</h2>
                  <span
                    className={phase === "error" ? "batch-status is-error" : "batch-status"}
                    aria-live="polite"
                  >
                    {phase === "converting" && `${progress.current}/${progress.total} · ${progressPct}%`}
                    {phase === "done" && `${doneItems.length} selesai${errorItems.length > 0 ? ` · ${errorItems.length} gagal` : ""}`}
                    {phase === "idle" && `${readyCount} siap dikonversi`}
                    {phase === "error" && "Perlu dicek"}
                  </span>
                </div>

                {phase === "converting" && (
                  <div className="batch-progress" role="progressbar" aria-valuenow={progressPct} aria-valuemin={0} aria-valuemax={100}>
                    <div className="batch-progress-fill" style={{ width: `${progressPct}%` }} />
                  </div>
                )}

                <ul className="batch-list" aria-label="Hasil konversi">
                  {items.map((item) => {
                    const outName = outputName(item.file.name, format);
                    const savedPct =
                      item.result && item.file.size > item.result.bytes
                        ? Math.round((1 - item.result.bytes / item.file.size) * 100)
                        : 0;
                    return (
                      <li
                        key={item.id}
                        className={
                          item.status === "error"
                            ? "batch-item is-error"
                            : item.status === "done"
                              ? "batch-item is-done"
                              : "batch-item"
                        }
                      >
                        <div className="batch-thumb is-checker">
                          {item.result ? (
                            <img src={item.result.url} alt="" />
                          ) : item.status === "converting" ? (
                            <RefreshCw size={16} strokeWidth={2.2} className="spin" />
                          ) : item.status === "error" ? (
                            <AlertCircle size={16} strokeWidth={2.2} className="is-err-icon" />
                          ) : (
                            <span className="batch-thumb-fallback">{format.toUpperCase()}</span>
                          )}
                        </div>
                        <div className="batch-info">
                          <span className="batch-name" title={outName}>
                            {outName}
                          </span>
                          <span className="batch-meta">
                            {item.status === "done" && item.result && (
                              <>
                                {item.result.width}×{item.result.height} ·{" "}
                                {formatBytes(item.result.bytes)}
                                {savedPct > 0 ? ` · -${savedPct}%` : ""}
                              </>
                            )}
                            {item.status === "converting" && "Mengonversi…"}
                            {item.status === "loading" && "Membaca file…"}
                            {item.status === "ready" && "Menunggu konversi"}
                            {item.status === "error" && (item.error || "Gagal")}
                          </span>
                        </div>
                        {item.status === "done" && item.result ? (
                          <button
                            type="button"
                            className="batch-icon-btn is-dl"
                            aria-label={`Download ${outName}`}
                            title={`Download ${outName}`}
                            onClick={() => onDownloadSingle(item)}
                          >
                            <Download size={14} strokeWidth={2.3} />
                          </button>
                        ) : item.status === "done" ? (
                          <CheckCircle2 size={15} />
                        ) : null}
                      </li>
                    );
                  })}
                </ul>

                <p
                  className={phase === "error" ? "batch-footer-msg is-error" : "batch-footer-msg"}
                  aria-live="polite"
                >
                  {message}
                  {phase === "done" && batchSummary && batchSummary.savedPct > 0 && (
                    <span className="batch-saved-pill">
                      -{batchSummary.savedPct}%
                    </span>
                  )}
                </p>
              </div>
            )}
          </div>
        </div>
      </section>

      <section className="resize-bar" aria-label="Pengaturan ukuran piksel dan rasio">
        <div className="resize-head">
          <span className="resize-title">Ukuran &amp; Rasio</span>
          {singleSource && singleSource.width > 0 && (
            <span className="resize-orig">
              Asli: {singleSource.width}×{singleSource.height} px
            </span>
          )}
          {isBatch && (
            <span className="resize-orig">
              {widthInput !== "" || heightInput !== ""
                ? `Berlaku untuk semua ${items.length} file`
                : "Kosongkan untuk ukuran asli tiap file"}
            </span>
          )}
        </div>

        <div className="resize-row">
          <div className="resize-inputs">
            <label className="resize-field">
              <span>Lebar (px)</span>
              <input
                type="number"
                className="resize-input"
                min={1}
                max={8192}
                placeholder={isBatch ? "Asli" : "Lebar"}
                value={widthInput}
                onChange={(event) => onWidthChange(event.target.value)}
              />
            </label>
            <button
              type="button"
              className={isLocked ? "ratio-lock is-active" : "ratio-lock"}
              aria-pressed={isLocked}
              aria-label={isLocked ? "Rasio terkunci" : "Rasio bebas"}
              title={isLocked ? "Rasio terkunci" : "Rasio bebas"}
              onClick={toggleLock}
            >
              {isLocked ? (
                <Link2 size={16} strokeWidth={2.2} />
              ) : (
                <Unlink2 size={16} strokeWidth={2.2} />
              )}
            </button>
            <label className="resize-field">
              <span>Tinggi (px)</span>
              <input
                type="number"
                className="resize-input"
                min={1}
                max={8192}
                placeholder={isBatch ? "Asli" : "Tinggi"}
                value={heightInput}
                onChange={(event) => onHeightChange(event.target.value)}
              />
            </label>
            <button
              type="button"
              className="resize-reset"
              onClick={resetSize}
              disabled={
                items.length === 0 || (!isBatch && (!singleSource || singleSource.width <= 0))
              }
              title="Kembalikan ke ukuran asli"
            >
              <RotateCcw size={15} strokeWidth={2.2} />
              <span>Reset</span>
            </button>
          </div>

          <div className="ratio-group" role="group" aria-label="Pilih rasio">
            {RATIO_OPTIONS.map((item) => (
              <button
                key={item.id}
                type="button"
                className={ratioPreset === item.id ? "ratio-btn is-active" : "ratio-btn"}
                aria-pressed={ratioPreset === item.id}
                onClick={() => chooseRatio(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      <div className="actions">
        <button
          type="button"
          className="action action-convert"
          onClick={onConvert}
          disabled={phase === "converting"}
        >
          <span>
            {phase === "converting"
              ? isBatch
                ? `Converting (${progress.current}/${progress.total})…`
                : "Converting…"
              : isBatch
                ? `Convert All (${readyCount || items.length})`
                : "Convert"}
          </span>
          <RefreshCw
            size={20}
            strokeWidth={2.25}
            className={phase === "converting" ? "spin" : undefined}
          />
        </button>
        <button
          type="button"
          className={canDownload ? "action action-download is-ready" : "action action-download"}
          onClick={onDownload}
          disabled={!canDownload}
        >
          <span>
            {isZipping
              ? "Menyiapkan ZIP…"
              : doneItems.length > 1
                ? `Download All (${doneItems.length} · ZIP)`
                : "Download"}
          </span>
          <Download size={20} strokeWidth={2.25} />
        </button>
      </div>
    </main>
  );
}