import * as THREE from "three";

export interface Dem {
  columns: number;
  rows: number;
  corners: number[][]; // [lon, lat] NW, NE, SE, SW
  min_m: number;
  max_m: number;
  dm: number[]; // decimetres, row by row from the north-west corner
}

export interface Block {
  width: number;
  depth: number;
  surface: THREE.BufferGeometry;
  walls: THREE.BufferGeometry;
  /** tile position of a [lon, lat] point, `lift` above the ground */
  at: (lonLat: number[], lift?: number) => THREE.Vector3;
  base: number;
}

const METRES_PER_DEGREE = 111_320;

/** A cut-out block of real terrain, `depth` scene units from north to south. */
/** 3x3 box blur, for display: GLO-30 is a surface model, so trees and roofs read as spikes. */
function smoothed({ columns, rows, dm }: Dem, passes: number): number[] {
  let values = dm;
  for (let pass = 0; pass < passes; pass++) {
    const from = values;
    values = from.map((_, i) => {
      const c = i % columns;
      const r = (i - c) / columns;
      let sum = 0;
      let n = 0;
      for (let y = Math.max(0, r - 1); y <= Math.min(rows - 1, r + 1); y++)
        for (let x = Math.max(0, c - 1); x <= Math.min(columns - 1, c + 1); x++, n++) sum += from[y * columns + x];
      return sum / n;
    });
  }
  return values;
}

export function buildBlock(dem: Dem, depth: number, exaggeration: number, passes = 0, base = -0.09): Block {
  const [nw, ne, , sw] = dem.corners;
  const cos = Math.cos((nw[1] * Math.PI) / 180);
  const widthM = Math.hypot((ne[0] - nw[0]) * cos, ne[1] - nw[1]) * METRES_PER_DEGREE;
  const depthM = Math.hypot((sw[0] - nw[0]) * cos, sw[1] - nw[1]) * METRES_PER_DEGREE;
  const width = (depth * widthM) / depthM;
  const unit = depth / depthM;
  const { columns, rows } = dem;
  const dm = smoothed(dem, passes);

  const height = (u: number, v: number) => {
    const x = Math.min(Math.max(u, 0), 1) * (columns - 1);
    const y = Math.min(Math.max(v, 0), 1) * (rows - 1);
    const x0 = Math.min(Math.floor(x), columns - 2);
    const y0 = Math.min(Math.floor(y), rows - 2);
    const fx = x - x0;
    const fy = y - y0;
    const at = (cx: number, cy: number) => dm[cy * columns + cx] / 10;
    const metres =
      (at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy) +
      (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy;
    return (metres - dem.min_m) * unit * exaggeration;
  };

  const surface = new THREE.PlaneGeometry(width, depth, columns - 1, rows - 1);
  surface.rotateX(-Math.PI / 2);
  const position = surface.attributes.position as THREE.BufferAttribute;
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < columns; c++)
      position.setY(r * columns + c, height(c / (columns - 1), r / (rows - 1)));
  surface.computeVertexNormals();

  // walls: walk the four edges, dropping each edge sample to the base
  const edge: [number, number][] = [];
  const steps = 96;
  for (let i = 0; i < steps; i++) edge.push([i / steps, 0]);
  for (let i = 0; i < steps; i++) edge.push([1, i / steps]);
  for (let i = 0; i < steps; i++) edge.push([1 - i / steps, 1]);
  for (let i = 0; i < steps; i++) edge.push([0, 1 - i / steps]);
  edge.push([0, 0]);
  const points: number[] = [];
  const depths: number[] = [];
  const shade: number[] = [];
  for (let i = 0; i < edge.length - 1; i++) {
    const [a, b] = [edge[i], edge[i + 1]].map(([u, v]) => ({
      x: (u - 0.5) * width,
      y: height(u, v),
      z: (v - 0.5) * depth,
    }));
    const light = i < steps || (i >= 2 * steps && i < 3 * steps) ? 1 : 0.78;
    for (const [p, y] of [
      [a, a.y], [a, base], [b, b.y],
      [b, b.y], [a, base], [b, base],
    ] as const) {
      points.push(p.x, y, p.z);
      depths.push(p.y - y);
      shade.push(light);
    }
  }
  const walls = new THREE.BufferGeometry();
  walls.setAttribute("position", new THREE.Float32BufferAttribute(points, 3));
  walls.setAttribute("below", new THREE.Float32BufferAttribute(depths, 1));
  walls.setAttribute("light", new THREE.Float32BufferAttribute(shade, 1));

  // The corners form a parallelogram, so lon/lat maps to the tile with a 2x2 solve.
  const ax = ne[0] - nw[0];
  const ay = ne[1] - nw[1];
  const bx = sw[0] - nw[0];
  const by = sw[1] - nw[1];
  const det = ax * by - bx * ay;
  const at = ([lon, lat]: number[], lift = 0.006) => {
    const u = ((lon - nw[0]) * by - (lat - nw[1]) * bx) / det;
    const v = ((lat - nw[1]) * ax - (lon - nw[0]) * ay) / det;
    return new THREE.Vector3((u - 0.5) * width, height(u, v) + lift, (v - 0.5) * depth);
  };

  return { width, depth, surface, walls, at, base };
}

export const wallMaterial = () =>
  new THREE.ShaderMaterial({
    transparent: true,
    side: THREE.DoubleSide,
    uniforms: { uOpacity: { value: 1 } },
    vertexShader: /* glsl */ `
      attribute float below;
      attribute float light;
      varying float vBelow;
      varying float vLight;
      void main() {
        vBelow = below;
        vLight = light;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uOpacity;
      varying float vBelow;
      varying float vLight;
      void main() {
        vec3 rock = mix(vec3(0.62, 0.43, 0.27), vec3(0.17, 0.12, 0.11), clamp(vBelow / 0.15, 0.0, 1.0));
        float strata = 1.0 - smoothstep(0.0, 0.0022, abs(mod(vBelow, 0.028) - 0.014));
        rock += strata * 0.05 + (1.0 - smoothstep(0.0, 0.004, vBelow)) * 0.3;
        rock = mix(rock, vec3(0.82, 0.34, 0.23), (1.0 - smoothstep(0.0012, 0.0026, abs(vBelow - 0.017))) * 0.9);
        gl_FragColor = vec4(rock * vLight, uOpacity);
      }`,
  });
