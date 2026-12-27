import * as THREE from 'three';
import {OrbitControls} from 'three/examples/jsm/controls/OrbitControls.js';
import type {Vec2} from '../geom2d/vec';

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
  scene.background = new THREE.Color(0xeef0f2);
  const camera = new THREE.PerspectiveCamera(40, 1, 0.05, 500);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;

  scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8f99, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6);
  sun.position.set(-8, 14, 10);
  scene.add(sun);
  const grid = new THREE.GridHelper(40, 40, 0xc4c8ce, 0xd9dce0);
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
      camera.position.set(target.x - 0.55 * r, target.y + 0.75 * r, target.z + 0.95 * r);
      controls.update();
    },
  };
}
