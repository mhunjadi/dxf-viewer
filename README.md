# Draftview

Draftview is a DXF model-space viewer built with Next.js, TypeScript, and the App Router. The home page opens a 2D mounting-plate drawing. The **3D** tab opens a sample support bracket at `/3d`. Pick a local DXF with **Open DXF**, or drop it onto either viewport.

## Run locally

Requires Node.js 20.9 or later and a browser with WebGL 2.

```sh
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000). For a production run, use `npm run build` followed by `npm start`.

Drag to pan and scroll or pinch to zoom. With the viewport focused, the arrow keys pan, plus and minus zoom, and **F** fits the drawing. The layer list controls visibility.

Local ASCII DXF files are parsed by a browser worker and rendered on-device. The 2D viewer uses [dxf-viewer](https://github.com/vagran/dxf-viewer).

## 3D viewer

Drag to orbit, right-drag to pan, and scroll or pinch to zoom. Use **Fit** to restore the initial view, **Wireframe** to show mesh edges, and **Layers** to control visibility.

The 3D viewer accepts `3DFACE`, base-level `MESH`, polyface and polygon meshes, 3D polylines, and line models with Z variation. It also reads supported geometry inside local block references. Ordinary flat 2D drawings are rejected. For ACIS solids or surfaces, export tessellated mesh or 3D faces from your CAD app before opening the file.
