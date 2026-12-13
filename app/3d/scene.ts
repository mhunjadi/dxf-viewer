import {
  AmbientLight, BufferAttribute, BufferGeometry, Color, DirectionalLight, DoubleSide,
  GridHelper, Group, LineBasicMaterial, LineSegments, Mesh, MeshStandardMaterial,
  PerspectiveCamera, Scene, Vector3, WebGLRenderer,
} from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import type { Model } from "./model";

function disposeObjects(group: Group) {
  group.traverse((object) => {
    if (object instanceof Mesh || object instanceof LineSegments) {
      object.geometry.dispose();
      (Array.isArray(object.material) ? object.material : [object.material]).forEach((material) => material.dispose());
    }
  });
  group.clear();
}

function geometry(vertices: Float32Array) {
  return new BufferGeometry().setAttribute("position", new BufferAttribute(vertices, 3));
}

export function createScene(host: HTMLDivElement) {
  const renderer = new WebGLRenderer({ alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  host.append(renderer.domElement);
  const scene = new Scene();
  const camera = new PerspectiveCamera(38, 1, 0.01, 1000);
  camera.up.set(0, 0, 1);
  camera.position.set(6, -8, 6);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.zoomToCursor = true;

  const modelGroup = new Group();
  const gridGroup = new Group();
  const fill = new Group();
  const layers = new Map<string, { solid: Group; outline: Group }>();
  scene.add(modelGroup, gridGroup, fill, new AmbientLight(0xffffff, 1.65));
  const keyLight = new DirectionalLight(0xffffff, 2.4);
  keyLight.position.set(-2, -4, 7);
  const rimLight = new DirectionalLight(0xa6c8ff, 1);
  rimLight.position.set(4, 4, 2);
  scene.add(keyLight, rimLight);

  let radius = 1;
  let loaded = false;
  function render() {
    renderer.render(scene, camera);
  }

  function fit() {
    const halfHeight = camera.fov * Math.PI / 360;
    const halfWidth = Math.atan(Math.tan(halfHeight) * camera.aspect);
    const distance = radius * 1.12 / Math.sin(Math.min(halfHeight, halfWidth));
    const direction = new Vector3(1.25, -1.65, 1.18).normalize();
    controls.target.set(0, 0, 0);
    camera.position.copy(direction.multiplyScalar(distance));
    camera.near = Math.max(radius / 1000, distance / 100000);
    camera.far = distance + radius * 100;
    camera.updateProjectionMatrix();
    controls.minDistance = radius * 0.04;
    controls.maxDistance = distance + radius * 40;
    controls.update();
    render();
  }

  function resize() {
    if (!host.clientWidth || !host.clientHeight) return;
    camera.aspect = host.clientWidth / host.clientHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(host.clientWidth, host.clientHeight);
    render();
  }

  const observer = new ResizeObserver(resize);
  observer.observe(host);
  controls.addEventListener("change", render);
  resize();

  return {
    load(model: Model) {
      disposeObjects(modelGroup);
      disposeObjects(fill);
      disposeObjects(gridGroup);
      layers.clear();
      radius = Math.max(Math.hypot(...model.size) / 2, Number.EPSILON);
      for (const layer of model.layers) {
        const solid = new Group();
        const outline = new Group();
        const color = new Color(layer.color);
        if (layer.triangles.length) {
          const mesh = geometry(layer.triangles);
          mesh.computeVertexNormals();
          solid.add(new Mesh(mesh, new MeshStandardMaterial({
            color: color.clone().lerp(new Color(0xffffff), 0.36),
            roughness: 0.76, side: DoubleSide, polygonOffset: true,
            polygonOffsetFactor: 1, polygonOffsetUnits: 1,
          })));
        }
        if (layer.edges.length) {
          outline.add(new LineSegments(geometry(layer.edges), new LineBasicMaterial({
            color: color.clone().multiplyScalar(0.52),
          })));
        }
        if (layer.lines.length) {
          outline.add(new LineSegments(geometry(layer.lines), new LineBasicMaterial({ color })));
        }
        solid.visible = outline.visible = layer.visible;
        fill.add(solid);
        modelGroup.add(outline);
        layers.set(layer.name, { solid, outline });
      }
      const grid = new GridHelper(radius * 3.5, 24, 0x92afd1, 0xc5d7ed);
      grid.rotateX(Math.PI / 2);
      grid.position.z = -model.size[2] / 2 - radius * 0.025;
      gridGroup.add(grid);
      loaded = true;
      fit();
    },
    fit() { if (loaded) fit(); },
    zoom(factor: number) {
      if (!loaded) return;
      const offset = camera.position.clone().sub(controls.target);
      const distance = Math.min(controls.maxDistance, Math.max(controls.minDistance, offset.length() / factor));
      camera.position.copy(controls.target).add(offset.setLength(distance));
      controls.update();
      render();
    },
    setLayer(name: string, visible: boolean) {
      const layer = layers.get(name);
      if (layer) layer.solid.visible = layer.outline.visible = visible;
      render();
    },
    setWireframe(enabled: boolean) {
      fill.visible = !enabled;
      render();
    },
    setGrid(enabled: boolean) {
      gridGroup.visible = enabled;
      render();
    },
    dispose() {
      observer.disconnect();
      controls.dispose();
      [modelGroup, fill, gridGroup].forEach(disposeObjects);
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    },
  };
}
