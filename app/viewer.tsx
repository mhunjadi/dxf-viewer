"use client";

import { DxfViewer, type LayerInfo } from "dxf-viewer";
import {
  ArrowDownToLine, ArrowUpRight, Check, ChevronDown, Crosshair, Eye, EyeOff,
  File, FolderOpen, Grid2X2, Layers3, Maximize, Minus, Plus, ScanLine, X,
} from "lucide-react";
import { useEffect, useRef, useState, type DragEvent, type KeyboardEvent } from "react";
import ViewerNav from "./viewer-nav";

type Source = { name: string; file?: File };
type Drawing = {
  source: Source;
  layers: LayerInfo[];
  width: number;
  height: number;
  units: string;
};
type Surface = { viewer: DxfViewer; dispose: () => void };
const sample: Source = { name: "mounting-plate.dxf" };
const unitLabels: Record<number, string> = {
  1: "in", 2: "ft", 3: "mi", 4: "mm", 5: "cm", 6: "m", 7: "km",
  8: "µin", 9: "mil", 10: "yd", 11: "Å", 12: "nm", 13: "µm", 14: "dm",
};
const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });

function viewWidth(viewer: DxfViewer) {
  const camera = viewer.GetCamera();
  return (camera.right - camera.left) / camera.zoom;
}

function fitDrawing(viewer: DxfViewer) {
  const bounds = viewer.GetBounds();
  if (!bounds) return;
  const { x, y } = viewer.GetOrigin();
  viewer.FitView(bounds.minX - x, bounds.maxX - x, bounds.minY - y, bounds.maxY - y, 0.27);
  viewer.Render();
}

export default function Viewer() {
  const viewport = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const active = useRef<Surface | null>(null);
  const fitWidth = useRef(1);
  const dragDepth = useRef(0);
  const [source, setSource] = useState<Source>(sample);
  const [drawing, setDrawing] = useState<Drawing | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [zoom, setZoom] = useState(100);
  const [grid, setGrid] = useState(true);
  const [layersOpen, setLayersOpen] = useState(true);
  const [dragging, setDragging] = useState(false);

  useEffect(() => () => {
    const current = active.current;
    active.current = null;
    current?.dispose();
  }, []);

  useEffect(() => {
    const container = viewport.current;
    if (!container) return;
    let cancelled = false;
    let promoted = false;
    let objectUrl: string | undefined;
    let surface: Surface | undefined;

    async function load(host: HTMLDivElement) {
      try {
        if (source.file) {
          const prefix = await source.file.slice(0, 22).text();
          if (cancelled) return;
          if (prefix.startsWith("AutoCAD Binary DXF")) {
            throw new Error("Open an ASCII DXF. This file uses the binary DXF format.");
          }
          objectUrl = URL.createObjectURL(source.file);
        }

        const stage = document.createElement("div");
        stage.className = "drawing-stage";
        stage.style.visibility = "hidden";
        host.append(stage);
        const viewer = new DxfViewer(stage, {
          canvasAlpha: true,
          clearAlpha: 0,
          antialias: true,
          retainParsedDxf: true,
          canvasWidth: Math.max(1, host.clientWidth),
          canvasHeight: Math.max(1, host.clientHeight),
          sceneOptions: { suppressPaperSpace: true },
        });
        const observer = new ResizeObserver(() => {
          viewer.SetSize(host.clientWidth, host.clientHeight);
        });
        surface = {
          viewer,
          dispose() {
            observer.disconnect();
            const renderer = viewer.GetRenderer();
            viewer.Destroy();
            renderer?.forceContextLoss();
            stage.remove();
          },
        };
        if (!viewer.HasRenderer()) {
          throw new Error("WebGL is unavailable. Enable graphics acceleration to view drawings.");
        }
        observer.observe(host);
        await viewer.Load({
          url: objectUrl ?? "/mounting-plate.dxf",
          fonts: ["/RobotoMono.ttf"],
          workerFactory: () => new Worker(new URL("./dxf.worker.ts", import.meta.url), { type: "module" }),
        });
        if (cancelled) return;

        const bounds = viewer.GetBounds();
        if (!bounds) throw new Error("This DXF has no supported 2D model-space geometry.");

        const loadedLayers = Array.from(viewer.GetLayers(true));
        const units: unknown = viewer.GetDxf()?.header?.$INSUNITS;
        fitDrawing(viewer);
        fitWidth.current = viewWidth(viewer);
        viewer.Subscribe("viewChanged", () => {
          if (active.current?.viewer === viewer) {
            setZoom(Math.round(100 * fitWidth.current / viewWidth(viewer)));
          }
        });

        const previous = active.current;
        active.current = surface;
        promoted = true;
        previous?.dispose();
        stage.style.visibility = "visible";
        setDrawing({
          source,
          layers: loadedLayers,
          width: bounds.maxX - bounds.minX,
          height: bounds.maxY - bounds.minY,
          units: typeof units === "number" ? unitLabels[units] ?? "" : "",
        });
        setZoom(100);
        setError("");
      } catch (reason) {
        if (cancelled) return;
        surface?.dispose();
        surface = undefined;
        const message = reason instanceof Error ? reason.message : String(reason);
        const knownMessage = ["Open an ASCII", "This DXF", "WebGL"].some((prefix) => message.startsWith(prefix));
        setError(knownMessage ? message : "Could not read this drawing. Choose a valid ASCII DXF file.");
      } finally {
        if (objectUrl) URL.revokeObjectURL(objectUrl);
        if (!cancelled) setLoading(false);
      }
    }

    void load(container);
    return () => {
      cancelled = true;
      if (!promoted) surface?.dispose();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [source]);

  function requestDrawing(next: Source) {
    if (loading) return;
    if (next.file && (!/\.dxf$/i.test(next.name) || next.file.size === 0)) {
      setError("Choose a non-empty .dxf file.");
      return;
    }
    setError("");
    setLoading(true);
    setSource(next);
  }

  function dropFile(event: DragEvent) {
    event.preventDefault();
    dragDepth.current = 0;
    setDragging(false);
    const file = event.dataTransfer.files[0];
    if (file) requestDrawing({ name: file.name, file });
  }

  function fit() {
    const viewer = active.current?.viewer;
    if (!viewer) return;
    fitDrawing(viewer);
    fitWidth.current = viewWidth(viewer);
    setZoom(100);
  }

  function changeZoom(factor: number) {
    const viewer = active.current?.viewer;
    if (!viewer) return;
    const width = Math.max(fitWidth.current / 256, Math.min(viewWidth(viewer) / factor, fitWidth.current * 256));
    viewer.SetView(viewer.GetCamera().position.clone(), width);
    viewer.Render();
  }

  function keyboardView(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "+" || event.key === "=") changeZoom(1.25);
    else if (event.key === "-") changeZoom(0.8);
    else if (event.key.toLowerCase() === "f") fit();
    else {
      const viewer = active.current?.viewer;
      if (!viewer) return;
      const directions: Record<string, [number, number]> = {
        ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1],
      };
      const direction = directions[event.key];
      if (!direction) return;
      const camera = viewer.GetCamera();
      const center = camera.position.clone();
      const width = viewWidth(viewer);
      center.x += direction[0] * width * 0.08;
      center.y += direction[1] * (camera.top - camera.bottom) / camera.zoom * 0.08;
      viewer.SetView(center, width);
      viewer.Render();
    }
    event.preventDefault();
  }

  function toggleLayer(layer: LayerInfo) {
    active.current?.viewer.ShowLayer(layer.name, !layer.visible);
    setDrawing((current) => current && {
      ...current,
      layers: current.layers.map((item) => item.name === layer.name ? { ...item, visible: !item.visible } : item),
    });
  }

  const visibleCount = drawing?.layers.filter((layer) => layer.visible).length ?? 0;
  const displayName = drawing?.source.name ?? (loading ? source.name : "No drawing");
  const isSample = drawing?.source.name === sample.name && !drawing.source.file;

  return (
    <main className="app">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark"><ScanLine size={21} strokeWidth={2} aria-hidden="true" /></span>
          <div className="wordmark">Draftview<span>2D DXF VIEWER</span></div>
        </div>
        <div className="header-actions">
          <ViewerNav mode="2D" />
          <button className="button sample-button" aria-label="View sample" disabled={loading} onClick={() => requestDrawing({ ...sample })}>
            <span>View sample</span> <ArrowUpRight size={14} aria-hidden="true" />
          </button>
          <button className="button primary" disabled={loading} onClick={() => input.current?.click()}>
            <FolderOpen size={16} aria-hidden="true" /> Open DXF
          </button>
          <input ref={input} hidden type="file" accept=".dxf" aria-label="Open DXF file" onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) requestDrawing({ name: file.name, file });
          }} />
        </div>
      </header>

      <div className="workspace">
        <section className="workbench" aria-label="Drawing workspace">
          <div className="document-bar">
            <div className="document">
              <span className="document-icon"><File size={18} aria-hidden="true" /></span>
              <div className="document-copy">
                <h1 title={displayName}>{displayName}</h1>
                <span>{isSample ? "Sample drawing" : drawing ? "Local drawing" : "DXF drawing"}</span>
              </div>
            </div>
            <div className="toolbar" aria-label="Viewport controls">
              <button className="icon-button fit-button" onClick={fit} disabled={!drawing} title="Fit drawing (F)" aria-label="Fit drawing">
                <Maximize size={16} aria-hidden="true" /><span>Fit</span>
              </button>
              <span className="tool-divider" />
              <button className="icon-button" disabled={!drawing} onClick={() => changeZoom(0.8)} title="Zoom out" aria-label="Zoom out"><Minus size={17} aria-hidden="true" /></button>
              <output className="zoom-value" aria-label="Zoom relative to fitted drawing">{zoom}%</output>
              <button className="icon-button" disabled={!drawing} onClick={() => changeZoom(1.25)} title="Zoom in" aria-label="Zoom in"><Plus size={17} aria-hidden="true" /></button>
              <span className="tool-divider" />
              <button className="icon-button grid-button" onClick={() => setGrid(!grid)} aria-pressed={grid} title="Toggle grid" aria-label="Toggle grid"><Grid2X2 size={16} aria-hidden="true" /></button>
            </div>
          </div>

          <div className={"viewport" + (grid ? " with-grid" : "")}
            onDragEnter={(event) => {
              if (!event.dataTransfer.types.includes("Files")) return;
              event.preventDefault();
              dragDepth.current++;
              setDragging(true);
            }}
            onDragOver={(event) => {
              if (event.dataTransfer.types.includes("Files")) event.preventDefault();
            }}
            onDragLeave={() => {
              dragDepth.current = Math.max(0, dragDepth.current - 1);
              if (!dragDepth.current) setDragging(false);
            }}
            onDrop={dropFile}>
            <div className="canvas-host" ref={viewport} tabIndex={0} role="region" aria-label="2D drawing. Arrow keys pan, plus and minus zoom, F fits the drawing." onKeyDown={keyboardView} />
            <span className="view-label"><Crosshair size={13} aria-hidden="true" /> TOP / MODEL</span>
            <div className="axis" aria-hidden="true"><span className="axis-y">Y</span><span className="axis-x">X</span><i /></div>
            {loading && <div className="viewport-message" role="status">Loading drawing…</div>}
            {error && <div className="viewport-message error" role="alert">{error}<button className="icon-button" aria-label="Dismiss error" onClick={() => setError("")}><X size={15} aria-hidden="true" /></button></div>}
            {dragging && <div className="drop-overlay"><ArrowDownToLine size={27} aria-hidden="true" /> Drop a DXF to open it</div>}
          </div>
          <div className="status-bar">
            <span><i className={drawing ? "status-dot ready" : "status-dot"} />{loading ? "Loading" : drawing ? "Drawing ready" : "Waiting for drawing"}</span>
            <span className="interaction-hint">Drag to pan <b>·</b> Scroll to zoom</span>
          </div>
        </section>

        <aside className="sidebar" aria-label="Drawing information">
          <section className="layers">
            <button className="panel-title" aria-expanded={layersOpen} aria-controls="layer-list" onClick={() => setLayersOpen(!layersOpen)}>
              <Layers3 size={17} aria-hidden="true" /><span>Layers</span>
              <ChevronDown size={16} className={layersOpen ? "" : "collapsed"} aria-hidden="true" />
            </button>
            <div id="layer-list" hidden={!layersOpen}>
              <p className="layer-summary">{visibleCount} of {drawing?.layers.length ?? 0} visible</p>
              <ul className="layer-list">
                {drawing?.layers.map((layer) => (
                  <li key={layer.name}>
                    <button className={"layer" + (layer.visible ? "" : " hidden-layer")} aria-label={layer.displayName} aria-pressed={layer.visible} onClick={() => toggleLayer(layer)}>
                      <i style={{ backgroundColor: "#" + layer.color.toString(16).padStart(6, "0") }} />
                      <span title={layer.displayName}>{layer.displayName}</span>
                      {layer.visible ? <Eye size={16} aria-hidden="true" /> : <EyeOff size={16} aria-hidden="true" />}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          </section>

          <section className="details" aria-labelledby="detail-heading">
            <h2 id="detail-heading">Drawing details</h2>
            <dl>
              <div><dt>Format</dt><dd>{drawing ? "DXF" : "—"}</dd></div>
              <div><dt>Space</dt><dd>{drawing ? "Model" : "—"}</dd></div>
              <div><dt>Extents</dt><dd>{drawing ? number.format(drawing.width) + " × " + number.format(drawing.height) + (drawing.units ? " " + drawing.units : "") : "—"}</dd></div>
            </dl>
          </section>

          <div className="local-note"><Check size={14} aria-hidden="true" /> Files stay on this device</div>
        </aside>
      </div>
    </main>
  );
}
