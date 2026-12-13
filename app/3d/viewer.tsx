"use client";

import {
  ArrowDownToLine, ArrowUpRight, Box, Check, Eye, EyeOff, File as FileIcon, FolderOpen,
  Grid2X2, Layers3, Maximize, Minus, Plus, ScanLine, X,
} from "lucide-react";
import { useEffect, useRef, useState, type DragEvent } from "react";
import ViewerNav from "../viewer-nav";
import type { Model } from "./model";
import type { Result } from "./model.worker";
import { createScene } from "./scene";

const sample = { name: "support-bracket.dxf", data: "/support-bracket.dxf" };
const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
type Source = { name: string; data: string | File };
type Drawing = {
  source: Source;
  size: Model["size"];
  layers: Pick<Model["layers"][number], "name" | "color" | "visible">[];
  omittedSolids: boolean;
};

export default function ModelViewer() {
  const canvas = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const scene = useRef<ReturnType<typeof createScene> | null>(null);
  const dragDepth = useRef(0);
  const [source, setSource] = useState<Source>(sample);
  const [drawing, setDrawing] = useState<Drawing | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [grid, setGrid] = useState(true);
  const [wireframe, setWireframe] = useState(false);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    if (!canvas.current) return;
    try {
      scene.current = createScene(canvas.current);
    } catch {
      setError("WebGL is unavailable. Enable graphics acceleration to view models.");
      setLoading(false);
    }
    return () => {
      scene.current?.dispose();
      scene.current = null;
    };
  }, []);

  useEffect(() => {
    const viewport = scene.current;
    if (!viewport) return;
    let worker: Worker;
    try {
      worker = new Worker(new URL("./model.worker.ts", import.meta.url), { type: "module" });
    } catch {
      setLoading(false);
      setError("Could not start the DXF parser.");
      return;
    }

    worker.onmessage = ({ data }: MessageEvent<Result>) => {
      try {
        if ("error" in data) {
          setError(data.error);
        } else {
          const { model } = data;
          viewport.load(model);
          setDrawing({
            source, size: model.size, omittedSolids: model.omittedSolids,
            layers: model.layers.map(({ name, color, visible }) => ({ name, color, visible })),
          });
        }
      } catch {
        setError("Could not display this 3D drawing.");
      } finally {
        worker.terminate();
        setLoading(false);
      }
    };
    worker.onerror = () => {
      worker.terminate();
      setError("Could not read this 3D DXF.");
      setLoading(false);
    };
    worker.postMessage(source.data);
    return () => worker.terminate();
  }, [source]);

  function open(next: Source) {
    if (loading || !scene.current) return;
    if (next.data instanceof File && (!/\.dxf$/i.test(next.name) || next.data.size === 0)) {
      setError("Choose a non-empty .dxf file.");
      return;
    }
    setError("");
    setLoading(true);
    setSource(next);
  }

  function openFile(file: File | undefined) {
    if (file) open({ name: file.name, data: file });
  }

  function drop(event: DragEvent) {
    event.preventDefault();
    dragDepth.current = 0;
    setDragging(false);
    openFile(event.dataTransfer.files[0]);
  }

  function toggleLayer(name: string, visible: boolean) {
    scene.current?.setLayer(name, visible);
    setDrawing((current) => current && {
      ...current,
      layers: current.layers.map((layer) => layer.name === name ? { ...layer, visible } : layer),
    });
  }

  const filename = drawing?.source.name ?? (loading ? source.name : "No model");

  return (
    <main className="app">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark"><ScanLine size={21} strokeWidth={2} aria-hidden="true" /></span>
          <div className="wordmark">Draftview<span>3D DXF VIEWER</span></div>
        </div>
        <div className="header-actions">
          <ViewerNav mode="3D" />
          <button className="button sample-button" aria-label="View sample" disabled={loading} onClick={() => open({ ...sample })}>
            <span>View sample</span> <ArrowUpRight size={14} aria-hidden="true" />
          </button>
          <button className="button primary" disabled={loading} onClick={() => input.current?.click()}>
            <FolderOpen size={16} aria-hidden="true" /> Open DXF
          </button>
          <input ref={input} hidden type="file" accept=".dxf" aria-label="Open 3D DXF file" onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            openFile(file);
          }} />
        </div>
      </header>

      <div className="workspace">
        <section className="workbench" aria-label="3D model workspace">
          <div className="document-bar">
            <div className="document">
              <span className="document-icon"><FileIcon size={18} aria-hidden="true" /></span>
              <div className="document-copy">
                <h1 title={filename}>{filename}</h1>
                <span>{drawing?.source.data === sample.data ? "Sample model" : drawing ? "Local model" : "3D DXF model"}</span>
              </div>
            </div>
            <div className="toolbar" aria-label="3D viewport controls">
              <button className="icon-button fit-button" onClick={() => scene.current?.fit()} disabled={!drawing} title="Fit model (F)" aria-label="Fit model">
                <Maximize size={16} aria-hidden="true" /><span>Fit</span>
              </button>
              <span className="tool-divider" />
              <button className="icon-button" disabled={!drawing} onClick={() => scene.current?.zoom(0.8)} title="Zoom out" aria-label="Zoom out"><Minus size={17} aria-hidden="true" /></button>
              <button className="icon-button" disabled={!drawing} onClick={() => scene.current?.zoom(1.25)} title="Zoom in" aria-label="Zoom in"><Plus size={17} aria-hidden="true" /></button>
              <span className="tool-divider" />
              <button className="icon-button" aria-pressed={wireframe} title="Wireframe" aria-label="Wireframe" onClick={() => {
                scene.current?.setWireframe(!wireframe);
                setWireframe(!wireframe);
              }}><Box size={16} aria-hidden="true" /></button>
              <button className="icon-button" aria-pressed={grid} title="Toggle grid" aria-label="Toggle grid" onClick={() => {
                scene.current?.setGrid(!grid);
                setGrid(!grid);
              }}><Grid2X2 size={16} aria-hidden="true" /></button>
            </div>
          </div>

          <div className="viewport model-viewport" onDragEnter={(event) => {
            if (!event.dataTransfer.types.includes("Files")) return;
            event.preventDefault();
            dragDepth.current++;
            setDragging(true);
          }} onDragOver={(event) => {
            if (event.dataTransfer.types.includes("Files")) event.preventDefault();
          }} onDragLeave={() => {
            dragDepth.current = Math.max(0, dragDepth.current - 1);
            if (!dragDepth.current) setDragging(false);
          }} onDrop={drop}>
            <div ref={canvas} className="canvas-host model-canvas" tabIndex={0} role="region"
              aria-label="3D model. Drag to orbit, scroll to zoom, F to fit."
              onKeyDown={(event) => {
                if (event.key.toLowerCase() === "f") scene.current?.fit();
                else if (event.key === "+" || event.key === "=") scene.current?.zoom(1.25);
                else if (event.key === "-") scene.current?.zoom(0.8);
                else return;
                event.preventDefault();
              }} />
            <span className="view-label"><Box size={13} aria-hidden="true" /> 3D / MODEL</span>
            {loading && <div className="viewport-message" role="status">Loading model…</div>}
            {error && <div className="viewport-message error" role="alert">{error}<button className="icon-button" aria-label="Dismiss error" onClick={() => setError("")}><X size={15} aria-hidden="true" /></button></div>}
            {dragging && <div className="drop-overlay"><ArrowDownToLine size={27} aria-hidden="true" /> Drop a 3D DXF to open it</div>}
          </div>
          <div className="status-bar">
            <span><i className={drawing ? "status-dot ready" : "status-dot"} />{loading ? "Loading" : drawing ? "Model ready" : "Waiting for model"}</span>
            <span className="interaction-hint">Drag to orbit <b>·</b> Scroll to zoom</span>
          </div>
        </section>

        <aside className="sidebar" aria-label="Model information">
          <section aria-labelledby="model-layers">
            <h2 className="panel-title model-panel-title" id="model-layers"><Layers3 size={17} aria-hidden="true" /> Layers</h2>
            <p className="layer-summary">{drawing?.layers.filter((layer) => layer.visible).length ?? 0} of {drawing?.layers.length ?? 0} visible</p>
            <ul className="layer-list">
              {drawing?.layers.map((layer) => (
                <li key={layer.name}>
                  <button className={"layer" + (layer.visible ? "" : " hidden-layer")} aria-label={layer.name}
                    aria-pressed={layer.visible} onClick={() => toggleLayer(layer.name, !layer.visible)}>
                    <i style={{ backgroundColor: "#" + layer.color.toString(16).padStart(6, "0") }} />
                    <span title={layer.name}>{layer.name}</span>
                    {layer.visible ? <Eye size={16} aria-hidden="true" /> : <EyeOff size={16} aria-hidden="true" />}
                  </button>
                </li>
              ))}
            </ul>
          </section>
          <section className="details" aria-labelledby="model-details">
            <h2 id="model-details">Model details</h2>
            <dl>
              <div><dt>Format</dt><dd>{drawing ? "DXF" : "—"}</dd></div>
              <div><dt>View</dt><dd>Perspective</dd></div>
              <div><dt>Extents (X × Y × Z)</dt><dd>{drawing ? drawing.size.map((value) => number.format(value)).join(" × ") : "—"}</dd></div>
            </dl>
            {drawing?.omittedSolids && <p className="model-note">Embedded CAD solids or surfaces could not be displayed.</p>}
          </section>
          <div className="local-note"><Check size={14} aria-hidden="true" /> Files stay on this device</div>
        </aside>
      </div>
    </main>
  );
}
