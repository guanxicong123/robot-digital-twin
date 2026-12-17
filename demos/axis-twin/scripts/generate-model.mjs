// Original, self-contained six-axis educational arm; no third-party model assets.
import * as THREE from "three";
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js";
import { mkdir, writeFile } from "node:fs/promises";
class NodeFileReader {
  readAsArrayBuffer(blob) {
    blob.arrayBuffer().then((v) => {
      this.result = v;
      this.onloadend?.();
    });
  }
  readAsDataURL(blob) {
    blob.arrayBuffer().then((v) => {
      this.result = `data:${blob.type};base64,${Buffer.from(v).toString("base64")}`;
      this.onloadend?.();
    });
  }
}
globalThis.FileReader = NodeFileReader;
const root = new THREE.Group();
root.name = "AX6_Industrial_Arm";
const metal = new THREE.MeshStandardMaterial({
  color: 0xd8dfdc,
  metalness: 0.65,
  roughness: 0.3,
});
const dark = new THREE.MeshStandardMaterial({
  color: 0x222c31,
  metalness: 0.7,
  roughness: 0.35,
});
const orange = new THREE.MeshStandardMaterial({
  color: 0xe9a35e,
  metalness: 0.4,
  roughness: 0.28,
});
const rubber = new THREE.MeshStandardMaterial({
  color: 0x101619,
  roughness: 0.8,
});
function mesh(
  parent,
  geometry,
  material,
  pos = [0, 0, 0],
  rotation = [0, 0, 0],
) {
  const m = new THREE.Mesh(geometry, material);
  m.position.set(...pos);
  m.rotation.set(...rotation);
  parent.add(m);
  return m;
}
function cyl(p, r1, r2, h, mat, pos, rot) {
  return mesh(p, new THREE.CylinderGeometry(r1, r2, h, 48), mat, pos, rot);
}
function box(p, x, y, z, mat, pos) {
  return mesh(p, new THREE.BoxGeometry(x, y, z), mat, pos);
}
function joint(parent, name, pos) {
  const group = new THREE.Group();
  group.name = name;
  group.position.set(...pos);
  parent.add(group);
  return group;
}
function cap(parent, r, h, pos, rotation) {
  cyl(parent, r, r, h, dark, pos, rotation);
  cyl(parent, r * 0.72, r * 0.72, h + 0.012, orange, pos, rotation);
}
function rod(parent, start, end, r) {
  const a = new THREE.Vector3(...start),
    b = new THREE.Vector3(...end),
    m = cyl(
      parent,
      r,
      r,
      a.distanceTo(b),
      metal,
      a.clone().add(b).multiplyScalar(0.5).toArray(),
    );
  m.quaternion.setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    b.sub(a).normalize(),
  );
}
cyl(root, 0.34, 0.39, 0.12, dark, [0, 0.06, 0]);
cyl(root, 0.3, 0.3, 0.09, metal, [0, 0.16, 0]);
for (let i = 0; i < 8; i++) {
  const a = (i * Math.PI) / 4;
  cyl(root, 0.017, 0.017, 0.02, orange, [
    Math.cos(a) * 0.31,
    0.13,
    Math.sin(a) * 0.31,
  ]);
}
const j1 = joint(root, "joint_1", [0, 0.22, 0]);
cyl(j1, 0.2, 0.27, 0.34, metal, [0, 0.17, 0]);
cyl(j1, 0.21, 0.21, 0.055, dark, [0, 0.35, 0]);
box(j1, 0.26, 0.21, 0.25, dark, [0, 0.34, 0.01]);
const j2 = joint(j1, "joint_2", [0, 0.43, 0]);
cap(j2, 0.18, 0.32, [0, 0, 0], [Math.PI / 2, 0, 0]);
box(j2, 0.19, 0.61, 0.15, metal, [0, 0.34, 0]);
box(j2, 0.055, 0.56, 0.18, orange, [0.11, 0.34, 0]);
rod(j2, [-0.1, 0.04, -0.105], [-0.1, 0.64, -0.105], 0.022);
const j3 = joint(j2, "joint_3", [0, 0.72, 0]);
cap(j3, 0.15, 0.27, [0, 0, 0], [Math.PI / 2, 0, 0]);
box(j3, 0.48, 0.16, 0.15, metal, [0.28, 0, 0]);
box(j3, 0.45, 0.045, 0.18, orange, [0.28, 0.1, 0]);
rod(j3, [0.02, -0.11, -0.07], [0.51, -0.11, -0.07], 0.019);
const j4 = joint(j3, "joint_4", [0.59, 0, 0]);
cap(j4, 0.12, 0.21, [0, 0, 0], [0, 0, Math.PI / 2]);
box(j4, 0.19, 0.15, 0.16, metal, [0.13, 0, 0]);
const j5 = joint(j4, "joint_5", [0.26, 0, 0]);
cap(j5, 0.11, 0.21, [0, 0, 0], [Math.PI / 2, 0, 0]);
box(j5, 0.13, 0.14, 0.13, metal, [0.1, 0, 0]);
const j6 = joint(j5, "joint_6", [0.2, 0, 0]);
cap(j6, 0.085, 0.09, [0, 0, 0], [0, 0, Math.PI / 2]);
cyl(j6, 0.055, 0.055, 0.095, dark, [0.08, 0, 0], [0, 0, Math.PI / 2]);
for (const s of [-1, 1]) {
  box(j6, 0.09, 0.035, 0.035, metal, [0.15, s * 0.055, 0]);
  box(j6, 0.035, 0.07, 0.035, rubber, [0.2, s * 0.038, 0]);
}
const tool = joint(j6, "tool_tip", [0.23, 0, 0]);
tool.userData.role = "tcp";
root.userData = {
  name: "AX-6",
  author: "Axis Twin demo",
  units: "meters",
  up: "Y",
  jointAxes: ["y", "z", "z", "x", "z", "x"],
  license: "MIT",
};
const exporter = new GLTFExporter();
const data = await exporter.parseAsync(root, { binary: true, trs: true });
await mkdir("public/models", { recursive: true });
await writeFile("public/models/ax6.glb", Buffer.from(data));
console.log(`Generated original AX-6 GLB: ${data.byteLength} bytes`);
