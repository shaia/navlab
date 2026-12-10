/**
 * TerrainView3D: interactive 3D relief model draped with the exact 2D topographic map (contours, index contours,
 * hillshade, wadis, peaks, markers, routes). Tilting from 88° (top-down 2D map) down to 25° (3D landscape) lets
 * the learner see how 2D contours encode 3D terrain. Supports both generated map presets (src/terrain/presets.ts)
 * and synthetic textbook landforms (src/terrain/landforms.ts), plus an optional horizontal height-slice plane.
 *
 * Uses Three.js WebGL when available and falls back cleanly to a 2D projected wireframe/contour canvas when WebGL
 * is unavailable, with zero console errors.
 *
 * PROPS
 *   id            figure id (from Spread)
 *   preset        map preset name ('ridges' | 'hills' | 'desert' | 'hills2')
 *   landform      synthetic landform id ('hill' | 'ridge-saddle' | 'spur-wadi' | 'cliff' | 'depression' | 'convex' | 'concave' | 'uniform')
 *   landforms     optional list of landform ids offered as switcher chips
 *   center        [x, y] crop centre on a map preset (metres). Ignored for synthetic landforms (full 1000 × 1000 m).
 *   span          width/height of square crop on a map preset (metres). Default 2000.
 *   yaw           horizontal orbit angle in degrees (0 = camera due south looking north). Default 0.
 *   pitch         elevation angle in degrees (12 = low side view, 88 = flat top-down map). Default 34.
 *   exag          vertical exaggeration multiplier (1 = true scale). Default 1.6.
 *   showExag      show vertical exaggeration slider. Default false.
 *   showSlice     show horizontal height-slice plane slider (for teaching contour slices). Default false.
 *   sliceZ        initial slice elevation in metres (when showSlice is true or set by step).
 *   layers        partial Layers override for the draped map texture.
 *   markers       overlay markers drawn on the draped map texture.
 *   routes        overlay lines drawn on the draped map texture.
 *   tasks         task ids: 'tilt-3d' | 'slice-contours' | 'visit-landforms'
 *   alt           accessible description
 *
 * STEP-SETTABLE KEYS: preset, landform, center, span, yaw, pitch, exag, sliceZ, showSlice, layers, markers, routes.
 */

import * as THREE from 'three';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { subscribeSteps } from '~/ui/steps';
import { markTask } from '~/progress/store';
import SimShell, { Slider, Toggle, type TaskDef } from '~/sims/core/SimShell';
import { toScreen, type View } from '~/sims/core/canvas';
import { buildMap, type GeneratedMap } from '~/terrain/map';
import { PRESETS, isPreset, type PresetName } from '~/terrain/presets';
import { buildLandformMap, isLandform, LANDFORM_LABEL, type LandformId } from '~/terrain/landforms';
import type { Pt } from '~/terrain/geo';
import { ALL_LAYERS, drawMap, scr, type Layers } from '~/sims/map/draw';
import { MAP, marker, strokePath } from '~/sims/map/symbols';
import type { MarkerDef, RouteDef } from '~/sims/map/TopoMap';

export interface TerrainView3DProps {
  id: string;
  preset?: PresetName;
  landform?: LandformId;
  landforms?: LandformId[];
  center?: Pt;
  span?: number;
  yaw?: number;
  pitch?: number;
  exag?: number;
  showExag?: boolean;
  showSlice?: boolean;
  sliceZ?: number | null;
  layers?: Partial<Layers>;
  markers?: MarkerDef[];
  routes?: RouteDef[];
  tasks?: string[];
  alt?: string;
}

const TASKS: Record<string, string> = {
  'tilt-3d': 'הטו את המבט בין מבט על (מפה שטוחה) לבין מבט תלת-ממדי וסובבו את השטח.',
  'slice-contours': 'הזיזו את מישור הגובה כדי לראות כיצד קווי הגובה נחתכים בגבהים שונים (לפחות 80 מטר טווח).',
  'visit-landforms': 'עברו לפחות על 4 צורות תבליט שונות והשוו בין התלת-ממד לקווי הגובה שלהן.',
};

let webglChecked: boolean | null = null;
function supportsWebGL(): boolean {
  if (webglChecked !== null) return webglChecked;
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    webglChecked = !!gl;
    if (gl && 'getExtension' in gl) {
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  } catch {
    webglChecked = false;
  }
  return webglChecked;
}

/** Build an offscreen canvas containing the exact 2D map over [cx - half, cx + half] × [cy - half, cy + half]. */
function renderMapTexture(
  map: GeneratedMap,
  cx: number,
  cy: number,
  span: number,
  layers: Layers,
  markers: MarkerDef[],
  routes: RouteDef[],
  sliceZ: number | null,
  size = 768,
): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const v: View = { w: size, h: size, dpr: 1, ppm: size / span, ox: cx, oy: cy };
  drawMap(ctx, v, map, layers);

  // highlight the contour matching the active slice plane
  if (sliceZ !== null) {
    const nearest = Math.round(sliceZ / map.interval) * map.interval;
    ctx.save();
    ctx.strokeStyle = '#0891b2';
    ctx.lineWidth = 3.2;
    ctx.lineJoin = 'round';
    for (const ct of map.contours) {
      if (ct.level !== nearest) continue;
      strokePath(ctx, scr(v, ct.points));
    }
    ctx.restore();
  }

  for (const r of routes) {
    ctx.save();
    ctx.strokeStyle = MAP.overlay2;
    ctx.lineWidth = 3.2;
    ctx.lineJoin = 'round';
    if (r.dashed) ctx.setLineDash([9, 6]);
    strokePath(ctx, scr(v, r.points));
    ctx.restore();
  }
  for (const m of markers) {
    const p: Pt | null = m.at ? m.at : m.grid ? map.fromGrid(m.grid.e, m.grid.n) : null;
    if (!p) continue;
    const [sx, sy] = toScreen(v, p[0], p[1]);
    marker(ctx, sx, sy, m.label ?? '');
  }
  return c;
}

/** Clean 2D isometric fallback if WebGL is unavailable in the browser. */
function drawFallback2D(
  canvas: HTMLCanvasElement,
  map: GeneratedMap,
  cx: number,
  cy: number,
  span: number,
  yawDeg: number,
  pitchDeg: number,
  exag: number,
  sliceZ: number | null,
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.max(1, Math.round(rect.width));
  const h = Math.max(1, Math.round(rect.height));
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#ede6d5';
  ctx.fillRect(0, 0, w, h);

  const N = 34;
  const half = span / 2;
  const zMin = map.terrain.min;
  const zMax = map.terrain.max;
  const zMid = (zMin + zMax) / 2;
  const yaw = (yawDeg * Math.PI) / 180;
  const pitch = (pitchDeg * Math.PI) / 180;
  const cyaw = Math.cos(yaw);
  const syaw = Math.sin(yaw);
  const cpitch = Math.cos(pitch);
  const spitch = Math.sin(pitch);
  const scale = (Math.min(w, h) * 0.78) / span;

  const project = (wx: number, wy: number, wz: number): [number, number, number] => {
    // rotate around Y (elevation) by yaw, then tilt by pitch
    const rx = wx * cyaw - wz * syaw;
    const rz = wx * syaw + wz * cyaw;
    const sx = w / 2 + rx * scale;
    const sy = h * 0.54 + (rz * spitch - wy * cpitch) * scale;
    return [sx, sy, rz];
  };

  // build grid of projected points
  const pts: [number, number, number, number][][] = [];
  for (let j = 0; j <= N; j++) {
    const row: [number, number, number, number][] = [];
    const mapY = cy + half - (j / N) * span;
    for (let i = 0; i <= N; i++) {
      const mapX = cx - half + (i / N) * span;
      const z = map.terrain.at(mapX, mapY);
      const wx = mapX - cx;
      const wz = -(mapY - cy);
      const wy = (z - zMid) * exag;
      const [sx, sy, depth] = project(wx, wy, wz);
      row.push([sx, sy, depth, z]);
    }
    pts.push(row);
  }

  // painter's algorithm: sort quads back to front
  const quads: { d: number; c: [number, number][]; z: number }[] = [];
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const a = pts[j][i];
      const b = pts[j][i + 1];
      const c = pts[j + 1][i + 1];
      const d = pts[j + 1][i];
      const avgDepth = (a[2] + b[2] + c[2] + d[2]) / 4;
      const avgZ = (a[3] + b[3] + c[3] + d[3]) / 4;
      quads.push({
        d: avgDepth,
        c: [
          [a[0], a[1]],
          [b[0], b[1]],
          [c[0], c[1]],
          [d[0], d[1]],
        ],
        z: avgZ,
      });
    }
  }
  quads.sort((p, q) => p.d - q.d);

  for (const q of quads) {
    const t = Math.max(0, Math.min(1, (q.z - zMin) / (zMax - zMin || 1)));
    const underSlice = sliceZ !== null && q.z <= sliceZ;
    const r = underSlice ? 145 : Math.round(238 - t * 38);
    const g = underSlice ? 205 : Math.round(226 - t * 52);
    const b = underSlice ? 222 : Math.round(196 - t * 62);
    ctx.fillStyle = `rgb(${r},${g},${b})`;
    ctx.strokeStyle = 'rgba(143, 79, 38, 0.28)';
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    ctx.moveTo(q.c[0][0], q.c[0][1]);
    ctx.lineTo(q.c[1][0], q.c[1][1]);
    ctx.lineTo(q.c[2][0], q.c[2][1]);
    ctx.lineTo(q.c[3][0], q.c[3][1]);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
}

export default function TerrainView3D(props: TerrainView3DProps) {
  const [preset, setPreset] = useState<PresetName>(props.preset && isPreset(props.preset) ? props.preset : 'ridges');
  const [landform, setLandform] = useState<LandformId | null>(props.landform && isLandform(props.landform) ? props.landform : null);
  const map = useMemo(() => (landform ? buildLandformMap(landform) : buildMap(PRESETS[preset])), [preset, landform]);

  const defaultCenter: Pt = landform ? [500, 500] : (props.center ?? [map.terrain.width / 2, map.terrain.height / 2]);
  const defaultSpan = landform ? 1000 : (props.span ?? 2000);

  const [center, setCenter] = useState<Pt>(defaultCenter);
  const [span, setSpan] = useState<number>(defaultSpan);
  const [yaw, setYaw] = useState<number>(props.yaw ?? 0);
  const [pitch, setPitch] = useState<number>(props.pitch ?? 34);
  const [exag, setExag] = useState<number>(props.exag ?? 1.6);
  const [showSlice, setShowSlice] = useState<boolean>(props.showSlice ?? false);
  const [sliceZ, setSliceZ] = useState<number | null>(
    props.sliceZ !== undefined ? props.sliceZ : props.showSlice ? Math.round((map.terrain.min + map.terrain.max) / 20) * 10 : null,
  );
  const [layers, setLayers] = useState<Layers>({
    ...ALL_LAYERS,
    grid: false,
    gridLabels: false,
    hillshade: true,
    ...props.layers,
  });
  const [markers, setMarkers] = useState<MarkerDef[]>(props.markers ?? []);
  const [routes, setRoutes] = useState<RouteDef[]>(props.routes ?? []);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fromStep = useRef(false);
  const visitedLandforms = useRef<Set<string>>(new Set(landform ? [landform] : []));
  const sliceRange = useRef<{ lo: number; hi: number }>({ lo: Infinity, hi: -Infinity });
  const tiltSeen = useRef<{ flat: boolean; tilted: boolean }>({ flat: false, tilted: false });

  // Clamp center/span when switching between landform (1000 m) and map preset (6000 × 4500 m)
  const activeCenter: Pt = landform ? [500, 500] : center;
  const activeSpan = landform ? 1000 : span;

  // Height range within the active crop
  const cropRange = useMemo(() => {
    const half = activeSpan / 2;
    let lo = Infinity;
    let hi = -Infinity;
    for (let j = 0; j <= 20; j++) {
      const y = activeCenter[1] - half + (j / 20) * activeSpan;
      for (let i = 0; i <= 20; i++) {
        const x = activeCenter[0] - half + (i / 20) * activeSpan;
        const z = map.terrain.at(x, y);
        if (z < lo) lo = z;
        if (z > hi) hi = z;
      }
    }
    return { min: Math.floor(lo / 10) * 10, max: Math.ceil(hi / 10) * 10 };
  }, [map, activeCenter[0], activeCenter[1], activeSpan]);

  const reset = () => {
    const lf = props.landform && isLandform(props.landform) ? props.landform : null;
    setPreset(props.preset && isPreset(props.preset) ? props.preset : 'ridges');
    setLandform(lf);
    setCenter(lf ? [500, 500] : (props.center ?? [map.terrain.width / 2, map.terrain.height / 2]));
    setSpan(lf ? 1000 : (props.span ?? 2000));
    setYaw(props.yaw ?? 0);
    setPitch(props.pitch ?? 34);
    setExag(props.exag ?? 1.6);
    setShowSlice(props.showSlice ?? false);
    setSliceZ(props.sliceZ !== undefined ? props.sliceZ : props.showSlice ? Math.round((cropRange.min + cropRange.max) / 20) * 10 : null);
    setLayers({ ...ALL_LAYERS, grid: false, gridLabels: false, hillshade: true, ...props.layers });
    setMarkers(props.markers ?? []);
    setRoutes(props.routes ?? []);
  };

  useEffect(
    () =>
      subscribeSteps(props.id, (st) => {
        fromStep.current = true;
        if (typeof st.preset === 'string' && isPreset(st.preset)) {
          setPreset(st.preset);
          setLandform(null);
        }
        if (typeof st.landform === 'string' && isLandform(st.landform)) {
          setLandform(st.landform);
        } else if (st.landform === null) {
          setLandform(null);
        }
        if (Array.isArray(st.center)) setCenter(st.center as unknown as Pt);
        if (typeof st.span === 'number') setSpan(st.span);
        if (typeof st.yaw === 'number') setYaw(st.yaw);
        if (typeof st.pitch === 'number') setPitch(st.pitch);
        if (typeof st.exag === 'number') setExag(st.exag);
        if (typeof st.showSlice === 'boolean') setShowSlice(st.showSlice);
        if (st.sliceZ === null) setSliceZ(null);
        else if (typeof st.sliceZ === 'number') setSliceZ(st.sliceZ);
        if (st.layers && typeof st.layers === 'object') {
          setLayers({ ...ALL_LAYERS, grid: false, gridLabels: false, hillshade: true, ...props.layers, ...(st.layers as Partial<Layers>) });
        }
        if (Array.isArray(st.markers)) setMarkers(st.markers as MarkerDef[]);
        if (Array.isArray(st.routes)) setRoutes(st.routes as RouteDef[]);
      }),
    [],
  );

  // Guided tasks (learner interaction only)
  const done = (task: string) => props.tasks?.includes(task) && markTask(`${props.id}:${task}`);
  useEffect(() => {
    if (fromStep.current) return;
    if (pitch >= 75) tiltSeen.current.flat = true;
    if (pitch <= 42) tiltSeen.current.tilted = true;
    if (tiltSeen.current.flat && tiltSeen.current.tilted) done('tilt-3d');
  }, [pitch]);

  useEffect(() => {
    if (fromStep.current || sliceZ === null) return;
    sliceRange.current.lo = Math.min(sliceRange.current.lo, sliceZ);
    sliceRange.current.hi = Math.max(sliceRange.current.hi, sliceZ);
    if (sliceRange.current.hi - sliceRange.current.lo >= 80) done('slice-contours');
  }, [sliceZ]);

  useEffect(() => {
    if (fromStep.current || !landform) return;
    visitedLandforms.current.add(landform);
    if (visitedLandforms.current.size >= 4) done('visit-landforms');
  }, [landform]);

  // Three.js scene refs (persisted across camera updates; rebuilt when terrain/crop/texture changes)
  const threeRef = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    mesh: THREE.Mesh;
    slicePlane: THREE.Mesh;
    texture: THREE.CanvasTexture;
  } | null>(null);

  const zMid = (cropRange.min + cropRange.max) / 2;

  // Build / rebuild Three.js scene when terrain or draped texture changes
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (!supportsWebGL()) {
      drawFallback2D(canvas, map, activeCenter[0], activeCenter[1], activeSpan, yaw, pitch, exag, sliceZ);
      return;
    }

    const rect = canvas.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width));
    const h = Math.max(1, Math.round(rect.height));

    let renderer = threeRef.current?.renderer;
    if (!renderer) {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'default' });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setClearColor(0xede6d5, 1);
    }
    renderer.setSize(w, h, false);

    // Clean up old meshes/textures
    if (threeRef.current) {
      threeRef.current.mesh.geometry.dispose();
      (threeRef.current.mesh.material as THREE.Material).dispose();
      threeRef.current.texture.dispose();
      threeRef.current.slicePlane.geometry.dispose();
      (threeRef.current.slicePlane.material as THREE.Material).dispose();
    }

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xede6d5);

    const amb = new THREE.AmbientLight(0xffffff, 0.72);
    scene.add(amb);
    const sun = new THREE.DirectionalLight(0xfff7e6, 0.62);
    sun.position.set(-activeSpan, activeSpan * 1.4, -activeSpan);
    scene.add(sun);

    const segs = 96;
    const geom = new THREE.PlaneGeometry(activeSpan, activeSpan, segs, segs);
    geom.rotateX(-Math.PI / 2);
    const pos = geom.attributes.position as THREE.BufferAttribute;
    for (let k = 0; k < pos.count; k++) {
      const wx = pos.getX(k);
      const wz = pos.getZ(k);
      const mapX = activeCenter[0] + wx;
      const mapY = activeCenter[1] - wz;
      const z = map.terrain.at(mapX, mapY);
      pos.setY(k, (z - zMid) * exag);
    }
    geom.computeVertexNormals();

    const texCanvas = renderMapTexture(map, activeCenter[0], activeCenter[1], activeSpan, layers, markers, routes, sliceZ);
    const texture = new THREE.CanvasTexture(texCanvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;

    const mat = new THREE.MeshStandardMaterial({
      map: texture,
      roughness: 0.92,
      metalness: 0.0,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geom, mat);
    scene.add(mesh);

    // Subtle base plinth wireframe rim at bottom of crop
    const baseY = (cropRange.min - zMid) * exag - activeSpan * 0.03;
    const rimGeom = new THREE.EdgesGeometry(new THREE.BoxGeometry(activeSpan, 2, activeSpan));
    const rimMat = new THREE.LineBasicMaterial({ color: 0xb9aa90 });
    const rim = new THREE.LineSegments(rimGeom, rimMat);
    rim.position.y = baseY;
    scene.add(rim);

    // Horizontal height-slice plane (water plane)
    const sliceGeom = new THREE.PlaneGeometry(activeSpan * 1.02, activeSpan * 1.02);
    sliceGeom.rotateX(-Math.PI / 2);
    const sliceMat = new THREE.MeshBasicMaterial({
      color: 0x0ea5e9,
      transparent: true,
      opacity: 0.36,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const slicePlane = new THREE.Mesh(sliceGeom, sliceMat);
    slicePlane.visible = sliceZ !== null;
    if (sliceZ !== null) slicePlane.position.y = (sliceZ - zMid) * exag;
    scene.add(slicePlane);

    const camera = new THREE.PerspectiveCamera(36, w / h, activeSpan * 0.02, activeSpan * 20);
    threeRef.current = { renderer, scene, camera, mesh, slicePlane, texture };

    // Initial render
    const radYaw = (yaw * Math.PI) / 180;
    const radPitch = (pitch * Math.PI) / 180;
    const distCam = activeSpan * 1.62;
    camera.position.set(
      distCam * Math.cos(radPitch) * Math.sin(radYaw),
      distCam * Math.sin(radPitch),
      distCam * Math.cos(radPitch) * Math.cos(radYaw),
    );
    camera.lookAt(0, 0, 0);
    renderer.render(scene, camera);

    const ro = new ResizeObserver(() => {
      const r = canvas.getBoundingClientRect();
      const nw = Math.max(1, Math.round(r.width));
      const nh = Math.max(1, Math.round(r.height));
      if (!threeRef.current) return;
      threeRef.current.renderer.setSize(nw, nh, false);
      threeRef.current.camera.aspect = nw / nh;
      threeRef.current.camera.updateProjectionMatrix();
      threeRef.current.renderer.render(threeRef.current.scene, threeRef.current.camera);
    });
    ro.observe(canvas);
    return () => {
      ro.disconnect();
    };
  }, [map, activeCenter[0], activeCenter[1], activeSpan, exag, layers, markers, routes, sliceZ]);

  // Update camera only on yaw/pitch change (smooth 60fps orbit without rebuilding mesh!)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (!supportsWebGL()) {
      drawFallback2D(canvas, map, activeCenter[0], activeCenter[1], activeSpan, yaw, pitch, exag, sliceZ);
      return;
    }
    const tr = threeRef.current;
    if (!tr) return;
    const radYaw = (yaw * Math.PI) / 180;
    const radPitch = (pitch * Math.PI) / 180;
    const distCam = activeSpan * 1.62;
    tr.camera.position.set(
      distCam * Math.cos(radPitch) * Math.sin(radYaw),
      distCam * Math.sin(radPitch),
      distCam * Math.cos(radPitch) * Math.cos(radYaw),
    );
    tr.camera.lookAt(0, 0, 0);
    tr.renderer.render(tr.scene, tr.camera);
  }, [yaw, pitch]);

  // Dispose WebGL renderer cleanly on unmount
  useEffect(() => {
    return () => {
      if (threeRef.current) {
        threeRef.current.mesh.geometry.dispose();
        (threeRef.current.mesh.material as THREE.Material).dispose();
        threeRef.current.texture.dispose();
        threeRef.current.slicePlane.geometry.dispose();
        (threeRef.current.slicePlane.material as THREE.Material).dispose();
        threeRef.current.renderer.dispose();
        threeRef.current = null;
      }
    };
  }, []);

  // Pointer orbit
  const drag = useRef<{ x: number; y: number; yaw0: number; pitch0: number } | null>(null);
  const onPointerDown = (e: PointerEvent) => {
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, yaw0: yaw, pitch0: pitch };
  };
  const onPointerMove = (e: PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    fromStep.current = false;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    setYaw((d.yaw0 - dx * 0.45 + 360) % 360);
    setPitch(Math.min(88, Math.max(12, d.pitch0 + dy * 0.35)));
  };
  const onPointerUp = () => {
    drag.current = null;
  };
  const onKeyDown = (e: KeyboardEvent) => {
    fromStep.current = false;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setYaw((y) => (y - 12 + 360) % 360);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      setYaw((y) => (y + 12) % 360);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setPitch((p) => Math.min(88, p + 8));
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setPitch((p) => Math.max(12, p - 8));
    }
  };

  const readout = (
    <p>
      {landform ? (
        <>
          <span>צורת תבליט: </span>
          <b data-readout="landform">{LANDFORM_LABEL[landform]}</b>
          <span> · </span>
        </>
      ) : null}
      <span>זווית מבט: </span>
      <b data-readout="pitch">
        <bdi dir="ltr">{Math.round(pitch)}°</bdi>
      </b>
      <span> ({pitch >= 78 ? 'מבט על — מפה' : 'תלת-ממד'})</span>
      <span> · גבהים: </span>
      <b>
        <bdi dir="ltr">
          {cropRange.min}–{cropRange.max}
        </bdi>{' '}
        מ׳
      </b>
      {sliceZ !== null && (
        <>
          <span> · מישור חתך: </span>
          <b data-readout="slice">
            <bdi dir="ltr">{Math.round(sliceZ)}</bdi> מ׳
          </b>
        </>
      )}
      {exag !== 1 && (
        <>
          <span> · הגזמת גובה: </span>
          <b>
            <bdi dir="ltr">×{exag.toFixed(1)}</bdi>
          </b>
        </>
      )}
    </p>
  );

  const controls = (
    <>
      <div class="group" role="group" aria-label="זווית מבט">
        <Toggle label="מפה (מלמעלה)" on={pitch >= 80} onChange={() => ((fromStep.current = false), setPitch(88), setYaw(0))} />
        <Toggle label="תלת-ממד" on={pitch < 80 && pitch >= 26} onChange={() => ((fromStep.current = false), setPitch(34))} />
        <Toggle label="מבט נמוך" on={pitch < 26} onChange={() => ((fromStep.current = false), setPitch(16))} />
        <Toggle
          label="הצללה"
          on={!!layers.hillshade}
          onChange={(on) => ((fromStep.current = false), setLayers((l) => ({ ...l, hillshade: on })))}
        />
      </div>
      {props.landforms && props.landforms.length > 0 && (
        <div class="group" role="group" aria-label="צורות תבליט">
          {props.landforms.map((lf) => (
            <Toggle
              key={lf}
              label={LANDFORM_LABEL[lf]}
              on={landform === lf}
              onChange={() => ((fromStep.current = false), setLandform(lf))}
            />
          ))}
        </div>
      )}
      {(showSlice || sliceZ !== null) && (
        <Slider
          label="מישור גובה (הצפה)"
          value={sliceZ ?? Math.round((cropRange.min + cropRange.max) / 20) * 10}
          min={cropRange.min}
          max={cropRange.max}
          step={10}
          format={(v) => `${v} מ׳`}
          onChange={(v) => ((fromStep.current = false), setSliceZ(v))}
        />
      )}
      {props.showExag && (
        <Slider
          label="הגזמת גובה"
          value={exag}
          min={1}
          max={3}
          step={0.2}
          format={(v) => `×${v.toFixed(1)}`}
          onChange={(v) => ((fromStep.current = false), setExag(v))}
        />
      )}
    </>
  );

  const tasks: TaskDef[] = (props.tasks ?? []).filter((t) => TASKS[t]).map((t) => ({ id: t, label: TASKS[t] }));
  const live = `מבט ${pitch >= 78 ? 'על' : 'תלת-ממדי'} בזווית ${Math.round(pitch)} מעלות${sliceZ !== null ? `, מישור גובה ${Math.round(sliceZ)} מטר` : ''}`;

  return (
    <div class="relief-sim">
      <SimShell
        fig={props.id}
        label={props.alt ?? 'תצוגת תלת-ממד אינטראקטיבית של התבליט עם קווי הגובה עליו'}
        canvasRef={canvasRef}
        aspect={4 / 3}
        readout={readout}
        controls={controls}
        tasks={tasks}
        live={live}
        onReset={reset}
        onKeyDown={onKeyDown}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        cursor="grab"
      />
    </div>
  );
}
