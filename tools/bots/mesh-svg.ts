// Dev helper: prints an SVG path of a synthetic face-mesh wireframe (used for the pitch deck's tech slide).
import { MESH_EDGES } from '../../apps/client/src/net/mesh';
import { synthMesh } from './face';

const pts = synthMesh('ECHT', 0.4, 3);
const S = 360;
const p = (i: number) => [Math.round((pts[i * 2] / 255) * S), Math.round((pts[i * 2 + 1] / 255) * S)];
const d = MESH_EDGES.map(([a, b]) => { const [x1, y1] = p(a); const [x2, y2] = p(b); return `M${x1} ${y1}L${x2} ${y2}`; }).join('');
const dots = Array.from({ length: pts.length / 2 }, (_, i) => p(i)).map(([x, y]) => `M${x} ${y}h0`).join('');
console.log(JSON.stringify({ n: pts.length / 2, edges: MESH_EDGES.length, d, dots }));
