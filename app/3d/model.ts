import { Box3, Matrix4, ShapeUtils, Vector2, Vector3 } from "three";

type Group = { code: number; value: string };
type Record = { kind: string; groups: Group[] };
type Layer = { name: string; color: number; visible: boolean };
type Batch = Layer & { triangles: number[]; edges: number[]; lines: number[] };
export type Model = {
  layers: (Layer & { triangles: Float32Array; edges: Float32Array; lines: Float32Array })[];
  size: [number, number, number];
  omittedSolids: boolean;
};

const colors = [0x2d6fab, 0x9c4337, 0xa26413, 0x2d7a47, 0x087482, 0x294fa4, 0x864b92, 0x2d6fab];
const solidTypes = new Set(["3DSOLID", "BODY", "REGION", "SURFACE", "EXTRUDEDSURFACE", "LOFTEDSURFACE", "REVOLVEDSURFACE", "SWEPTSURFACE", "PLANESURFACE", "NURBSSURFACE"]);
const invalid = "Could not read this drawing. Choose a valid ASCII DXF file.";

function readRecords(text: string) {
  if (text.startsWith("AutoCAD Binary DXF")) throw new Error("Open an ASCII DXF. This file uses the binary DXF format.");
  const lines = text.trimEnd().split(/\r\n|\n|\r/);
  const records: Record[] = [];
  let record: Record | undefined;
  for (let index = 0; index + 1 < lines.length; index += 2) {
    const code = Number(lines[index].trim());
    const value = lines[index + 1].trim();
    if (code === 0) {
      record = { kind: value, groups: [] };
      records.push(record);
    } else if (Number.isInteger(code)) {
      record?.groups.push({ code, value });
    }
  }
  if (records.at(-1)?.kind !== "EOF") throw new Error(invalid);
  const sections = new Map<string, Record[]>();
  let section: Record[] | undefined;
  for (const entry of records) {
    if (entry.kind === "SECTION") {
      section = [];
      sections.set(group(entry, 2), section);
    } else if (entry.kind === "ENDSEC") {
      section = undefined;
    } else {
      section?.push(entry);
    }
  }
  return sections;
}

function group(record: Record, code: number, fallback = "") {
  return record.groups.find((item) => item.code === code)?.value ?? fallback;
}

function number(record: Record, code: number, fallback = 0) {
  const value = Number(group(record, code, String(fallback)));
  return Number.isFinite(value) ? value : fallback;
}

function point(record: Record, code: number, z = 0) {
  return new Vector3(number(record, code), number(record, code + 10), number(record, code + 20, z));
}

function faceTriangles(vertices: Vector3[]) {
  if (vertices.length === 3) return [[0, 1, 2]];
  const normal = new Vector3();
  for (let index = 0; index < vertices.length; index++) {
    const current = vertices[index];
    const next = vertices[(index + 1) % vertices.length];
    normal.add(new Vector3(
      (current.y - next.y) * (current.z + next.z),
      (current.z - next.z) * (current.x + next.x),
      (current.x - next.x) * (current.y + next.y),
    ));
  }
  const [x, y, z] = normal.toArray().map(Math.abs);
  const contour = vertices.map((v) => x >= y && x >= z ? new Vector2(v.y, v.z)
    : y >= z ? new Vector2(v.x, v.z) : new Vector2(v.x, v.y));
  return ShapeUtils.triangulateShape(contour, []);
}

export function parseModel(text: string): Model {
  const sections = readRecords(text);
  const entities = sections.get("ENTITIES");
  if (!entities) throw new Error(invalid);
  const layers = new Map<string, Layer>();
  const blocks = new Map<string, { origin: Vector3; records: Record[] }>();
  let block: { origin: Vector3; records: Record[] } | undefined;

  for (const record of sections.get("TABLES") ?? []) {
    if (record.kind !== "LAYER") continue;
    const name = group(record, 2);
    const index = number(record, 62, 7);
    layers.set(name.toUpperCase(), {
      name,
      color: number(record, 420, colors[Math.abs(index)] ?? colors[0]) & 0xffffff,
      visible: index >= 0 && !(number(record, 70) & 1),
    });
  }

  for (const record of sections.get("BLOCKS") ?? []) {
    if (record.kind === "BLOCK") {
      block = { origin: point(record, 10), records: [] };
      blocks.set(group(record, 2).toUpperCase(), block);
    } else if (record.kind === "ENDBLK") {
      block = undefined;
    } else {
      block?.records.push(record);
    }
  }

  const batches = new Map<string, Batch>();
  const bounds = new Box3();
  let explicit3d = false;
  let omittedSolids = false;
  let processed = 0;

  function append(out: number[], ...vertices: Vector3[]) {
    for (const vertex of vertices) {
      bounds.expandByPoint(vertex);
      out.push(vertex.x, vertex.y, vertex.z);
    }
  }

  function drawFace(batch: Batch, vertices: Vector3[], visibleEdge = (_index: number) => true) {
    if (vertices.length < 3 || vertices.some((vertex) => !vertex)) return;
    const triangles = faceTriangles(vertices);
    if (!triangles.length) return;
    explicit3d = true;
    for (const [a, b, c] of triangles) append(batch.triangles, vertices[a], vertices[b], vertices[c]);
    vertices.forEach((start, index) => {
      if (visibleEdge(index)) append(batch.edges, start, vertices[(index + 1) % vertices.length]);
    });
  }

  function walk(records: Record[], transform: Matrix4, inheritedLayer: string, stack: Set<string>) {
    for (let index = 0; index < records.length; index++) {
      if (++processed > 1_000_000) throw new Error("This drawing is too complex to open in the browser.");
      const record = records[index];
      if (number(record, 67) === 1) continue;
      const name = group(record, 8, "0");
      const layer = name === "0" ? inheritedLayer : name;
      const key = layer.toUpperCase();
      const flags = number(record, 70);
      const world = (value: Vector3) => value.applyMatrix4(transform);

      if (solidTypes.has(record.kind)) omittedSolids = true;
      if (record.kind === "INSERT") {
        const name = group(record, 2).toUpperCase();
        const child = blocks.get(name);
        if (!child || stack.has(name) || stack.size >= 32) continue;
        const normal = point(record, 210, 1).normalize();
        if (normal.lengthSq() === 0) normal.set(0, 0, 1);
        const axis = Math.abs(normal.x) < 1 / 64 && Math.abs(normal.y) < 1 / 64
          ? new Vector3(0, 1, 0) : new Vector3(0, 0, 1);
        const x = axis.cross(normal).normalize();
        const basis = new Matrix4().makeBasis(x, new Vector3().crossVectors(normal, x), normal);
        const angle = number(record, 50) * Math.PI / 180;
        const rotation = new Matrix4().makeRotationZ(angle);
        const scale = new Matrix4().makeScale(number(record, 41, 1), number(record, 42, 1), number(record, 43, 1));
        const base = child.origin;
        const shift = new Matrix4().makeTranslation(-base.x, -base.y, -base.z);
        const insertion = point(record, 10);
        const columns = Math.max(1, Math.trunc(number(record, 70, 1)));
        const rows = Math.max(1, Math.trunc(number(record, 71, 1)));
        if (rows * columns > 100_000) throw new Error("This drawing has too many block instances to open.");
        stack.add(name);
        for (let row = 0; row < rows; row++) {
          for (let column = 0; column < columns; column++) {
            const offset = new Vector3(column * number(record, 44), row * number(record, 45), 0);
            offset.applyMatrix4(rotation).add(insertion);
            const matrix = transform.clone().multiply(basis)
              .multiply(new Matrix4().makeTranslation(offset.x, offset.y, offset.z))
              .multiply(rotation).multiply(scale).multiply(shift);
            walk(child.records, matrix, layer, stack);
          }
        }
        stack.delete(name);
        continue;
      }

      if (!["LINE", "3DFACE", "MESH", "POLYLINE"].includes(record.kind)) continue;
      const batch = batches.get(key) ?? {
        ...(layers.get(key) ?? { name: layer, color: colors[0], visible: true }),
        triangles: [], edges: [], lines: [],
      };
      batches.set(key, batch);

      if (record.kind === "LINE") {
        append(batch.lines, world(point(record, 10)), world(point(record, 11)));
      } else if (record.kind === "3DFACE") {
        const vertices = [10, 11, 12].map((code) => point(record, code));
        if (group(record, 13) !== "") {
          const last = point(record, 13);
          if (!last.equals(vertices[2])) vertices.push(last);
        }
        drawFace(batch, vertices.map(world), (edge) => !(flags & (1 << (edge === 2 && vertices.length === 3 ? 3 : edge))));
      } else if (record.kind === "MESH") {
        const vertices: Vector3[] = [];
        const indices: number[] = [];
        let phase = 0;
        for (const { code, value } of record.groups) {
          if (code === 92) phase = 1;
          if (code === 93) phase = 2;
          if (code === 94) break;
          if (phase === 1) {
            if (code === 10) vertices.push(new Vector3(Number(value), 0, 0));
            if (code === 20 && vertices.length) vertices.at(-1)!.y = Number(value);
            if (code === 30 && vertices.length) vertices.at(-1)!.z = Number(value);
          }
          if (phase === 2 && code === 90) indices.push(Number(value));
        }
        const positions = vertices.map(world);
        for (let cursor = 0; cursor < indices.length;) {
          const count = indices[cursor++];
          if (!Number.isInteger(count) || count < 3 || cursor + count > indices.length) break;
          const face = indices.slice(cursor, cursor + count).map((vertex) => positions[vertex]);
          if (face.every((position) => position && position.toArray().every(Number.isFinite))) drawFace(batch, face);
          cursor += count;
        }
      } else {
        const vertices: Record[] = [];
        while (records[index + 1]?.kind === "VERTEX") vertices.push(records[++index]);
        if (records[index + 1]?.kind === "SEQEND") index++;
        if (flags & 64) {
          const faceRecords = vertices.filter((v) => (number(v, 70) & 192) === 128);
          const positions = vertices.filter((v) => (number(v, 70) & 192) !== 128).map((v) => world(point(v, 10)));
          for (const face of faceRecords) {
            const ids = [71, 72, 73, 74].map((code) => number(face, code)).filter(Boolean);
            drawFace(batch, ids.map((id) => positions[Math.abs(id) - 1]), (edge) => ids[edge] > 0);
          }
        } else if (flags & 16) {
          const m = number(record, 71);
          const n = number(record, 72);
          if (!Number.isInteger(m) || !Number.isInteger(n) || m < 2 || n < 2 || m * n > vertices.length) continue;
          const positions = vertices.map((vertex) => world(point(vertex, 10)));
          for (let row = 0; row < m - ((flags & 1) ? 0 : 1); row++) {
            for (let column = 0; column < n - ((flags & 32) ? 0 : 1); column++) {
              const nextRow = (row + 1) % m;
              const nextColumn = (column + 1) % n;
              drawFace(batch, [positions[row * n + column], positions[nextRow * n + column],
                positions[nextRow * n + nextColumn], positions[row * n + nextColumn]]);
            }
          }
        } else if (flags & 8 && vertices.length > 1) {
          explicit3d = true;
          const positions = vertices.map((vertex) => world(point(vertex, 10)));
          for (let i = 1; i < positions.length; i++) append(batch.lines, positions[i - 1], positions[i]);
          if (flags & 1) append(batch.lines, positions.at(-1)!, positions[0]);
        }
      }
    }
  }

  walk(entities, new Matrix4(), "0", new Set());
  const size = bounds.getSize(new Vector3());
  if (!explicit3d && size.z <= Math.max(size.x, size.y) * 1e-10) {
    if (omittedSolids) throw new Error("This DXF uses CAD solids or surfaces. Export a mesh or 3D faces from your CAD app.");
    throw new Error("No supported 3D geometry found. Open flat drawings in the 2D viewer.");
  }

  const center = bounds.getCenter(new Vector3()).toArray();
  const relative = (values: number[]) => Float32Array.from(values, (value, index) => value - center[index % 3]);
  return {
    layers: [...batches.values()].filter((layer) => layer.triangles.length || layer.lines.length).map((layer) => ({
      name: layer.name, color: layer.color, visible: layer.visible,
      triangles: relative(layer.triangles), edges: relative(layer.edges), lines: relative(layer.lines),
    })),
    size: size.toArray(),
    omittedSolids,
  };
}
