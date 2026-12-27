// View-only 3D preview of the saved plan, or of the sample house when none is saved.
import {loadPlan} from './model/plan';
import {solveAll} from './solver/solve';
import {createScene} from './render3d/scene';
import {LayerMeshes} from './render3d/layers';
import {planCentre} from './render3d/convert';

// index.html always provides #app.
const app = document.getElementById('app')!;
app.style.cssText = 'position:fixed;inset:0';
const ctx = createScene(app);
const plan = loadPlan();
const layers = new LayerMeshes(ctx.root);
// Peel, explode and the section come from URL parameters, e.g. ?explode=80&extPeel=1&intPeel=0
// or ?section=1&sectionAz=30&sectionTilt=30&sectionOffset=0.
const params = new URLSearchParams(location.search);
function num(k: string): number {
  return Number(params.get(k) ?? 0) || 0;
}
layers.setSection(plan, solveAll(plan), {
  extPeel: num('extPeel'),
  intPeel: num('intPeel'),
  explode: num('explode'),
  hiddenMaterials: new Set(),
  section: params.has('section')
    ? {offset: num('sectionOffset'), azimuthDeg: num('sectionAz'), tiltDeg: num('sectionTilt')}
    : null,
});
ctx.focus(planCentre(plan), 14000);
function loop(): void {
  ctx.render();
  requestAnimationFrame(loop);
}
loop();
