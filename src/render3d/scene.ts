import * as THREE from 'three';
import {OrbitControls} from 'three/examples/jsm/controls/OrbitControls.js';
import type {Vec2} from '../geom2d/vec';

/** The plan direction, from the target, that `focus` puts the camera in. */
export const FOCUS_FROM: Vec2 = {x: -0.55, y: -0.95};

export interface SceneCtx {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  /** All layer meshes live under this group. */
  root: THREE.Group;
  resize(): void;
  render(): void;
  /** Aim the camera at a plan point (mm) from a three-quarter view. */
  focus(centre: Vec2, size: number): void;
}

export function createScene(container: HTMLElement): SceneCtx {
  const renderer = new THREE.WebGLRenderer({antialias: true});
  renderer.setPixelRatio(window.devicePixelRatio);
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  // The same drafting grey as the plan, so the two views read as one sheet.
  scene.background = new THREE.Color(0xe9ecee);
  scene.fog = new THREE.Fog(0xe9ecee, 25, 45);
  const camera = new THREE.PerspectiveCamera(40, 1, 0.05, 500);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;

  scene.add(new THREE.HemisphereLight(0xffffff, 0xc9c4ba, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6);
  sun.position.set(-8, 14, 10);
  scene.add(sun);
  const grid = new THREE.GridHelper(40, 40, 0xc5cbd0, 0xd8dcdf);
  grid.position.y = -0.001;
  scene.add(grid);

  const root = new THREE.Group();
  scene.add(root);

  const resize = () => {
    const w = container.clientWidth;
    const h = container.clientHeight;
    renderer.setSize(w, h, false);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    camera.aspect = w / Math.max(h, 1);
    camera.updateProjectionMatrix();
  };
  new ResizeObserver(resize).observe(container);
  resize();

  return {
    renderer,
    scene,
    camera,
    controls,
    root,
    resize,
    render: () => {
      controls.update();
      renderer.render(scene, camera);
    },
    focus: (centre, size) => {
      const target = new THREE.Vector3(centre.x / 1000, 1.2, -centre.y / 1000);
      const r = size / 1000;
      controls.target.copy(target);
      camera.position.set(
        target.x + FOCUS_FROM.x * r,
        target.y + 0.75 * r,
        target.z - FOCUS_FROM.y * r,
      );
      controls.update();
    },
  };
}
