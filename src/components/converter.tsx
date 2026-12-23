import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import { flushSync } from "react-dom";
import { Download, Link2, Moon, RefreshCw, RotateCcw, Sun, Unlink2 } from "lucide-react";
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

type Theme = "dark" | "light";
type Phase = "idle" | "converting" | "done" | "error";
type RatioPreset = "original" | "1:1" | "1:2" | "2:1" | "4:3" | "16:9" | "9:16" | "free";

type SourceFile = {
  file: File;
  url: string;
  width: number;
  height: number;
  formatLabel: string;
};

type ViewTransitionLike = {
  ready: Promise<void>;
  finished: Promise<void>;
};

type DocumentWithViewTransition = Document & {
  startViewTransition?: (updateCallback: () => void) => ViewTransitionLike;
};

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

function getActiveRatio(preset: RatioPreset, src: SourceFile | null): number | null {
  if (preset === "free") return null;
  if (preset === "original") {
    return src && src.height > 0 ? src.width / src.height : 1;
  }
  const found = RATIO_OPTIONS.find((item) => item.id === preset);
  return found?.value ?? null;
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
  const [source, setSource] = useState<SourceFile | null>(null);
  const [result, setResult] = useState<ConvertedImage | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [message, setMessage] = useState(READY);
  const [hot, setHot] = useState(false);

  const [widthInput, setWidthInput] = useState("");
  const [heightInput, setHeightInput] = useState("");
  const [ratioPreset, setRatioPreset] = useState<RatioPreset>("original");

  const sourceRef = useRef<SourceFile | null>(null);
  const resultRef = useRef<ConvertedImage | null>(null);
  const loadTokenRef = useRef(0);
  const activeThemeTimerRef = useRef<number | null>(null);
  sourceRef.current = source;
  resultRef.current = result;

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
      if (sourceRef.current?.url) URL.revokeObjectURL(sourceRef.current.url);
      if (resultRef.current) URL.revokeObjectURL(resultRef.current.url);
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

    // Smooth radial-gradient reveal using View Transitions API (both dark -> light and light -> dark)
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

    // Fallback smooth radial-gradient wave for browsers without View Transitions API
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

  function clearResult() {
    setResult((prev) => {
      if (prev) URL.revokeObjectURL(prev.url);
      return null;
    });
  }

  function markDirty() {
    clearResult();
    if (phase !== "converting") {
      setPhase("idle");
      setMessage(READY);
    }
  }

  async function takeFile(file: File | undefined) {
    if (!file) return;
    if (!isSupportedImage(file)) {
      setPhase("error");
      setMessage("Format file tidak dikenali sebagai gambar yang didukung.");
      return;
    }

    const token = ++loadTokenRef.current;
    const formatLabel = getFormatLabel(file);

    clearResult();
    setPhase("idle");
    setMessage(`Membaca ${formatLabel}…`);

    try {
      const preview = await preparePreview(file);
      if (loadTokenRef.current !== token) {
        URL.revokeObjectURL(preview.url);
        return;
      }
      setSource((prev) => {
        if (prev?.url) URL.revokeObjectURL(prev.url);
        return {
          file,
          url: preview.url,
          width: preview.width,
          height: preview.height,
          formatLabel: preview.formatLabel,
        };
      });
      setRatioPreset("original");
      setWidthInput(String(preview.width));
      setHeightInput(String(preview.height));
      setMessage(READY);
    } catch (error) {
      if (loadTokenRef.current !== token) return;
      setSource((prev) => {
        if (prev?.url) URL.revokeObjectURL(prev.url);
        return null;
      });
      setWidthInput("");
      setHeightInput("");
      setPhase("error");
      setMessage(
        error instanceof Error
          ? error.message
          : `Gagal membaca file ${formatLabel}.`,
      );
    }
  }

  function chooseFormat(next: OutputFormat) {
    if (phase === "converting" || next === format) return;
    setFormat(next);
    clearResult();
    setPhase("idle");
    setMessage(READY);
  }

  function onWidthChange(raw: string) {
    setWidthInput(raw);
    const w = Number(raw);
    const ratio = getActiveRatio(ratioPreset, source);
    if (ratio && raw !== "" && Number.isFinite(w) && w > 0) {
      setHeightInput(String(Math.max(1, Math.round(w / ratio))));
    }
    markDirty();
  }

  function onHeightChange(raw: string) {
    setHeightInput(raw);
    const h = Number(raw);
    const ratio = getActiveRatio(ratioPreset, source);
    if (ratio && raw !== "" && Number.isFinite(h) && h > 0) {
      setWidthInput(String(Math.max(1, Math.round(h * ratio))));
    }
    markDirty();
  }

  function chooseRatio(next: RatioPreset) {
    setRatioPreset(next);
    const ratio = getActiveRatio(next, source);
    if (ratio) {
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
    if (!source || source.width <= 0 || source.height <= 0) return;
    setRatioPreset("original");
    setWidthInput(String(source.width));
    setHeightInput(String(source.height));
    markDirty();
  }

  async function onConvert() {
    if (!source) {
      setPhase("error");
      setMessage("Drag & drop file gambar dulu, atau Browse File.");
      return;
    }
    if (phase === "converting") return;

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

    setPhase("converting");
    setMessage(`Converting to ${format.toUpperCase()}…`);
    clearResult();
    try {
      const converted = await convertImage(source.file, format, resize);
      setResult(converted);
      setPhase("done");
      const saved =
        source.file.size > converted.bytes
          ? ` · ${Math.round((1 - converted.bytes / source.file.size) * 100)}% lebih kecil`
          : "";
      setMessage(
        `Output Preview / ${converted.width}×${converted.height} · ${formatBytes(converted.bytes)}${saved}`,
      );
    } catch (error) {
      setPhase("error");
      setMessage(
        error instanceof Error
          ? error.message
          : "Konversi gagal. Coba file gambar lain.",
      );
    }
  }

  function onDownload() {
    if (!result || !source) return;
    downloadBlob(result.blob, outputName(source.file.name, format));
  }

  const isLocked = ratioPreset !== "free";

  return (
    <main className="app">
      <header className="topbar">
        <div>
          <h1 className="brand-name">Convert IMAGE to AVIF or SVG</h1>
          <p className="brand-sub">thisisummam · 45+ format input (JPG, PNG, WebP, SVG, TIFF, PSD, HDR, QOI, dll.)</p>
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
          <label
            className={hot ? "dropzone is-hot" : "dropzone"}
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
              takeFile(event.dataTransfer.files[0]);
            }}
          >
            <input
              className="file-input"
              type="file"
              accept={ACCEPT_ATTRIBUTE}
              onChange={(event) => {
                takeFile(event.target.files?.[0]);
                event.target.value = "";
              }}
            />
            {source ? (
              <>
                <img className="shot" src={source.url} alt="" />
                <p className="file-meta">
                  {source.file.name} · {source.formatLabel}
                  {source.width > 0 ? ` · ${source.width}×${source.height} px` : ""} ·{" "}
                  {formatBytes(source.file.size)}
                </p>
                <p className="browse-line">atau Browse File</p>
              </>
            ) : (
              <>
                <FileGlyph />
                <p className="drop-title">Drag &amp; drop IMAGE file here</p>
                <p className="browse-line">atau Browse File</p>
              </>
            )}
          </label>
        </div>

        <div className="panel">
          <div className={phase === "converting" ? "output is-busy" : "output"}>
            <h2 className="output-title">Output</h2>
            {result ? (
              <div className="output-frame">
                <img src={result.url} alt={`Pratinjau ${format.toUpperCase()}`} />
              </div>
            ) : (
              <div className="output-marks" aria-hidden="true">
                <div className="format-mark">AVIF/SVG</div>
                <div className="output-dl">
                  <Download size={46} strokeWidth={1.75} />
                </div>
              </div>
            )}
            <p className={phase === "error" ? "output-caption is-error" : "output-caption"} aria-live="polite">
              {message}
            </p>
          </div>
        </div>
      </section>

      <section className="resize-bar" aria-label="Pengaturan ukuran piksel dan rasio">
        <div className="resize-head">
          <span className="resize-title">Ukuran &amp; Rasio</span>
          {source && source.width > 0 && (
            <span className="resize-orig">
              Asli: {source.width}×{source.height} px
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
                placeholder="Lebar"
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
              {isLocked ? <Link2 size={16} strokeWidth={2.2} /> : <Unlink2 size={16} strokeWidth={2.2} />}
            </button>
            <label className="resize-field">
              <span>Tinggi (px)</span>
              <input
                type="number"
                className="resize-input"
                min={1}
                max={8192}
                placeholder="Tinggi"
                value={heightInput}
                onChange={(event) => onHeightChange(event.target.value)}
              />
            </label>
            <button
              type="button"
              className="resize-reset"
              onClick={resetSize}
              disabled={!source || source.width <= 0}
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
        <button type="button" className="action action-convert" onClick={onConvert} disabled={phase === "converting"}>
          <span>Convert</span>
          <RefreshCw size={20} strokeWidth={2.25} className={phase === "converting" ? "spin" : undefined} />
        </button>
        <button
          type="button"
          className={result ? "action action-download is-ready" : "action action-download"}
          onClick={onDownload}
          disabled={!result}
        >
          <span>Download</span>
          <Download size={20} strokeWidth={2.25} />
        </button>
      </div>
    </main>
  );
}