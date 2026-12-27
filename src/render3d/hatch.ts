import * as THREE from 'three';
import {type Plane, type Vec3, planeBasis} from '../geom3d/solid';
import type {HatchKind} from '../model/types';

const KINDS: HatchKind[] = [
  'solid',
  'diagonal',
  'diagonal-steep',
  'cross',
  'zigzag',
  'dots',
  'stipple',
];

/** One period of the pattern, in metres. */
const PERIOD_M = 0.04;

const VERTEX = /* glsl */ `
varying vec3 vPos;
void main() {
  vPos = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

// The pattern is a function of position along the plane only, so caps of the same material in
// neighbouring walls continue each other's lines. Coverage is antialiased with fwidth, and fades to
// the pattern's average ink once its lines get closer than a pixel or two, so distant caps don't
// shimmer.
const FRAGMENT = /* glsl */ `
precision highp float;
uniform vec3 uColor;
uniform vec3 uE1;
uniform vec3 uE2;
uniform float uScale;
uniform int uKind;
varying vec3 vPos;

float fade(float ink, float average, float fw) {
  return mix(ink, average, smoothstep(0.25, 0.6, fw));
}
float lines(float t, float halfWidth) {
  float fw = fwidth(t);
  float d = abs(fract(t + 0.5) - 0.5);
  return fade(1.0 - smoothstep(halfWidth - fw, halfWidth + fw, d), 2.0 * halfWidth, fw);
}
float dots(vec2 p, float r) {
  float fw = fwidth(p.x);
  float d = length(fract(p + 0.5) - 0.5);
  return fade(1.0 - smoothstep(r - fw, r + fw, d), 3.14159 * r * r, fw);
}
float hash(vec2 c) {
  return fract(sin(dot(c, vec2(127.1, 311.7))) * 43758.5453);
}
float stipple(vec2 p) {
  vec2 cell = floor(p * 1.5);
  vec2 jitter = vec2(hash(cell), hash(cell + 17.0)) * 0.6 + 0.2;
  float fw = fwidth(p.x) * 1.5;
  float d = length(p * 1.5 - cell - jitter);
  float on = step(0.45, hash(cell + 31.0));
  return fade(on * (1.0 - smoothstep(0.1 - fw, 0.1 + fw, d)), 0.017, fw);
}

void main() {
  vec2 p = vec2(dot(vPos, uE1), dot(vPos, uE2)) / uScale;
  float ink = 0.0;
  if (uKind == 1) {
    ink = lines((p.x + p.y) * 0.7071, 0.08);
  } else if (uKind == 2) {
    ink = lines(p.x * 0.866 + p.y * 0.5, 0.08);
  } else if (uKind == 3) {
    ink = max(lines((p.x + p.y) * 0.7071, 0.07), lines((p.x - p.y) * 0.7071, 0.07));
  } else if (uKind == 4) {
    ink = lines(p.y * 0.5 - abs(fract(p.x) - 0.5), 0.05);
  } else if (uKind == 5) {
    ink = dots(p * 0.75, 0.13);
  } else if (uKind == 6) {
    ink = stipple(p);
  }
  gl_FragColor = vec4(mix(uColor, uColor * 0.3, ink * 0.85), 1.0);
  #include <colorspace_fragment>
}
`;

/** Plan directions (Z up) as Three directions (Y up). Unlike toThree, no mm → m scaling. */
function dirToThree(d: Vec3): THREE.Vector3 {
  return new THREE.Vector3(d.x, d.z, -d.y);
}

/** Two unit axes along the section plane, in Three coordinates. */
export function hatchBasis(plane: Plane): {e1: THREE.Vector3; e2: THREE.Vector3} {
  const {e1, e2} = planeBasis(plane.n);
  return {e1: dirToThree(e1), e2: dirToThree(e2)};
}

export function createHatchMaterial(color: number, hatch: HatchKind): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: {value: new THREE.Color(color)},
      uE1: {value: new THREE.Vector3(1, 0, 0)},
      uE2: {value: new THREE.Vector3(0, 1, 0)},
      uScale: {value: PERIOD_M},
      uKind: {value: KINDS.indexOf(hatch)},
    },
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
  });
}

export function setHatchPlane(material: THREE.ShaderMaterial, plane: Plane): void {
  const {e1, e2} = hatchBasis(plane);
  material.uniforms.uE1.value.copy(e1);
  material.uniforms.uE2.value.copy(e2);
}
