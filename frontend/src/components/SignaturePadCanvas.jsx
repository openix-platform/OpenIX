import React, { useCallback, useEffect, useRef, useState } from "react";
import { Eraser, PenTool, RotateCcw } from "lucide-react";

const INK_COLORS = [
  { id: "navy", label: "Midnight Navy", hex: "#0f172a" },
  { id: "royal", label: "Royal Blue", hex: "#1e3a8a" },
];

/**
 * Responsive mouse + touch/stylus HTML5 canvas signature pad.
 * Always renders on a crisp white paper surface in both Light and Dark mode,
 * and exports a transparent-background PNG data URL via onChange(pngDataUrl).
 */
export default function SignaturePadCanvas({
  onChange,
  disabled = false,
  height = 176,
  className = "",
}) {
  const containerRef = useRef(null);
  const canvasRef = useRef(null);
  const strokesRef = useRef([]);
  const activeStrokeRef = useRef(null);
  const isDrawingRef = useRef(false);
  const sizeRef = useRef({ width: 520, height });

  const [inkColor, setInkColor] = useState(INK_COLORS[0].hex);
  const [strokeCount, setStrokeCount] = useState(0);

  const drawStrokeOnCtx = useCallback((ctx, stroke, width, h) => {
    const pts = stroke.points;
    if (!pts || pts.length === 0) return;

    ctx.save();
    ctx.strokeStyle = stroke.color;
    ctx.fillStyle = stroke.color;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.lineWidth = stroke.lineWidth || 2.4;

    if (pts.length === 1) {
      const p = pts[0];
      ctx.beginPath();
      ctx.arc(p.x * width, p.y * h, (stroke.lineWidth || 2.4) * 0.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return;
    }

    ctx.beginPath();
    ctx.moveTo(pts[0].x * width, pts[0].y * h);
    for (let i = 1; i < pts.length - 1; i += 1) {
      const midX = ((pts[i].x + pts[i + 1].x) / 2) * width;
      const midY = ((pts[i].y + pts[i + 1].y) / 2) * h;
      ctx.quadraticCurveTo(pts[i].x * width, pts[i].y * h, midX, midY);
    }
    const last = pts[pts.length - 1];
    ctx.lineTo(last.x * width, last.y * h);
    ctx.stroke();
    ctx.restore();
  }, []);

  const redrawCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const { width, height: h } = sizeRef.current;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    const targetW = Math.max(1, Math.round(width * dpr));
    const targetH = Math.max(1, Math.round(h * dpr));
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, h);

    // Subtle baseline rule on visible canvas only
    const baseY = Math.round(h * 0.78) + 0.5;
    ctx.save();
    ctx.strokeStyle = "#cbd5e1";
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(20, baseY);
    ctx.lineTo(Math.max(24, width - 20), baseY);
    ctx.stroke();
    ctx.restore();

    // Subtle "X" mark on baseline left
    ctx.save();
    ctx.fillStyle = "#94a3b8";
    ctx.font = '600 12px "IBM Plex Sans", system-ui, sans-serif';
    ctx.fillText("X", 20, baseY - 6);
    ctx.restore();

    // Render all saved strokes + active stroke
    for (const stroke of strokesRef.current) {
      drawStrokeOnCtx(ctx, stroke, width, h);
    }
    if (activeStrokeRef.current) {
      drawStrokeOnCtx(ctx, activeStrokeRef.current, width, h);
    }
  }, [drawStrokeOnCtx]);

  const emitPng = useCallback(() => {
    if (typeof onChange !== "function") return;
    const strokes = strokesRef.current;
    if (!strokes.length) {
      onChange("");
      return;
    }

    // Export clean transparent PNG (without baseline/X guide) at crisp 2x resolution
    const exportW = 640;
    const exportH = Math.max(180, Math.round((height / Math.max(sizeRef.current.width || 520, 260)) * exportW));
    const off = document.createElement("canvas");
    off.width = exportW;
    off.height = exportH;
    const ctx = off.getContext("2d");
    if (!ctx) {
      onChange("");
      return;
    }
    ctx.clearRect(0, 0, exportW, exportH);
    for (const stroke of strokes) {
      drawStrokeOnCtx(
        ctx,
        { ...stroke, lineWidth: (stroke.lineWidth || 2.4) * (exportW / Math.max(sizeRef.current.width || 520, 260)) },
        exportW,
        exportH
      );
    }
    try {
      onChange(off.toDataURL("image/png"));
    } catch {
      onChange("");
    }
  }, [onChange, drawStrokeOnCtx, height]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return undefined;

    const updateSize = () => {
      const rect = container.getBoundingClientRect();
      const nextW = Math.max(220, Math.floor(rect.width));
      sizeRef.current = { width: nextW, height };
      redrawCanvas();
    };

    updateSize();
    let observer = null;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(updateSize);
      observer.observe(container);
    } else {
      window.addEventListener("resize", updateSize);
    }

    return () => {
      if (observer) observer.disconnect();
      else window.removeEventListener("resize", updateSize);
    };
  }, [height, redrawCanvas]);

  const getNormalizedPoint = (e) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (e.clientX - rect.left) / Math.max(rect.width, 1)));
    const y = Math.min(1, Math.max(0, (e.clientY - rect.top) / Math.max(rect.height, 1)));
    return { x, y };
  };

  const handlePointerDown = (e) => {
    if (disabled) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore if unsupported
    }
    const pt = getNormalizedPoint(e);
    const pressureWidth = e.pointerType === "pen" && e.pressure > 0 ? 1.6 + e.pressure * 2.2 : 2.4;
    isDrawingRef.current = true;
    activeStrokeRef.current = {
      color: inkColor,
      lineWidth: pressureWidth,
      points: [pt],
    };
    redrawCanvas();
  };

  const handlePointerMove = (e) => {
    if (!isDrawingRef.current || !activeStrokeRef.current || disabled) return;
    e.preventDefault();
    const pt = getNormalizedPoint(e);
    const pts = activeStrokeRef.current.points;
    const prev = pts[pts.length - 1];
    const dx = (pt.x - prev.x) * sizeRef.current.width;
    const dy = (pt.y - prev.y) * sizeRef.current.height;
    if (dx * dx + dy * dy < 1.5) return;
    pts.push(pt);
    redrawCanvas();
  };

  const finishStroke = (e) => {
    if (!isDrawingRef.current || !activeStrokeRef.current) return;
    if (e && e.currentTarget && typeof e.pointerId === "number") {
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // ignore
      }
    }
    strokesRef.current = [...strokesRef.current, activeStrokeRef.current];
    activeStrokeRef.current = null;
    isDrawingRef.current = false;
    setStrokeCount(strokesRef.current.length);
    redrawCanvas();
    emitPng();
  };

  const handleUndo = () => {
    if (disabled || strokesRef.current.length === 0) return;
    strokesRef.current = strokesRef.current.slice(0, -1);
    setStrokeCount(strokesRef.current.length);
    redrawCanvas();
    emitPng();
  };

  const handleClear = () => {
    if (disabled) return;
    strokesRef.current = [];
    activeStrokeRef.current = null;
    isDrawingRef.current = false;
    setStrokeCount(0);
    redrawCanvas();
    if (typeof onChange === "function") onChange("");
  };

  return (
    <div className={`space-y-2 ${className}`.trim()}>
      {/* Toolbar: Ink color selector + Undo / Clear */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 mr-1">
            <PenTool className="h-3.5 w-3.5 text-sky-600" />
            Ink:
          </span>
          {INK_COLORS.map((ink) => {
            const active = inkColor === ink.hex;
            return (
              <button
                key={ink.id}
                type="button"
                disabled={disabled}
                onClick={() => setInkColor(ink.hex)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors disabled:opacity-50 ${
                  active
                    ? "border-sky-300 bg-sky-50 text-sky-800"
                    : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                }`}
              >
                <span
                  className="h-2.5 w-2.5 rounded-full border border-slate-300 shrink-0"
                  style={{ backgroundColor: ink.hex }}
                />
                {ink.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleUndo}
            disabled={disabled || strokeCount === 0}
            title="Undo last stroke"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-40"
          >
            <RotateCcw className="h-3 w-3" />
            Undo
          </button>
          <button
            type="button"
            onClick={handleClear}
            disabled={disabled || strokeCount === 0}
            title="Clear signature pad"
            className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-100 disabled:opacity-40"
          >
            <Eraser className="h-3 w-3" />
            Clear
          </button>
        </div>
      </div>

      {/* Crisp white paper canvas surface (identical in Light & Dark mode) */}
      <div
        ref={containerRef}
        className={`relative w-full overflow-hidden rounded-xl border-2 transition-colors logo-preview-light ${
          disabled
            ? "border-slate-200 opacity-60 cursor-not-allowed"
            : strokeCount > 0
            ? "border-emerald-300"
            : "border-slate-300 hover:border-sky-300"
        }`}
        style={{ backgroundColor: "#ffffff", height: `${height}px` }}
      >
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishStroke}
          onPointerCancel={finishStroke}
          className="block w-full h-full touch-none select-none cursor-crosshair"
          style={{ width: "100%", height: `${height}px`, backgroundColor: "#ffffff" }}
          aria-label="Digital signature drawing canvas"
        />

        {strokeCount === 0 && (
          <div
            className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-4 text-center"
            style={{ color: "#94a3b8" }}
          >
            <span className="text-xs font-medium" style={{ color: "#64748b" }}>
              Draw your authorized signature here
            </span>
            <span className="text-[10px] mt-0.5" style={{ color: "#94a3b8" }}>
              Mouse, trackpad, touch screen, or stylus supported
            </span>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-500">
        <span>
          {strokeCount > 0
            ? `Signature captured (${strokeCount} ${strokeCount === 1 ? "stroke" : "strokes"}) · Transparent PNG ready`
            : "Sign above the dotted baseline before submitting"}
        </span>
        <span className="font-mono text-slate-400">ISO 32000-2 Visual Stamp</span>
      </div>
    </div>
  );
}
