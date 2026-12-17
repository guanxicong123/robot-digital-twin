import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { HOME, type JointMapping } from "./domain";

export interface SceneStats {
  fps: number;
  triangles: number;
  tcp: number[];
  calls: number;
}
export class RobotScene {
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(38, 1, 0.05, 60);
  private renderer: THREE.WebGLRenderer;
  private controls: OrbitControls;
  private robot?: THREE.Object3D;
  private mapping: JointMapping[] = [];
  private nodes: THREE.Object3D[] = [];
  private bindRotations = new Map<string, THREE.Quaternion>();
  private target = [...HOME];
  private current = [...HOME];
  private frame = 0;
  private disposed = false;
  private resize: ResizeObserver;
  private grid: THREE.GridHelper;
  private marker = new THREE.AxesHelper(0.22);
  private trail: THREE.Line;
  private trailData = new Float32Array(600 * 3);
  private trailPoints: THREE.Vector3[] = [];
  private trailEnabled = true;
  private environment: THREE.WebGLRenderTarget;
  private last = performance.now();
  private statAt = this.last;
  private frames = 0;
  private highlight = 0;
  onStats: (s: SceneStats) => void = () => {};
  constructor(private container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: "high-performance",
    });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.setClearColor("#141e24");
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.25;
    container.appendChild(this.renderer.domElement);
    this.camera.position.set(3.0, 2.35, 3.2);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(0.45, 0.85, 0);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.075;
    this.controls.minDistance = 1.5;
    this.controls.maxDistance = 9;
    this.controls.maxPolarAngle = Math.PI * 0.49;
    const pmrem = new THREE.PMREMGenerator(this.renderer),
      room = new RoomEnvironment();
    this.environment = pmrem.fromScene(room, 0.04);
    this.scene.environment = this.environment.texture;
    pmrem.dispose();
    room.dispose();
    this.scene.fog = new THREE.Fog("#141e24", 8, 18);
    this.scene.add(new THREE.HemisphereLight("#d5e7ed", "#253137", 2));
    const sun = new THREE.DirectionalLight("#fff2df", 3);
    sun.position.set(2, 6, 3);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.left = -3;
    sun.shadow.camera.right = 3;
    sun.shadow.camera.top = 3;
    sun.shadow.camera.bottom = -3;
    sun.shadow.normalBias = 0.015;
    this.scene.add(sun);
    const fill = new THREE.DirectionalLight("#8bdfd3", 1.5);
    fill.position.set(-3, 2, -2);
    this.scene.add(fill);
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(30, 30),
      new THREE.MeshStandardMaterial({
        color: "#0b1318",
        roughness: 1,
        metalness: 0,
        envMapIntensity: 0.15,
      }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.015;
    ground.receiveShadow = true;
    this.scene.add(ground);
    this.grid = new THREE.GridHelper(10, 40, "#43555e", "#2c3c44");
    this.grid.position.y = 0.001;
    this.scene.add(this.grid);
    const platform = new THREE.Mesh(
      new THREE.CylinderGeometry(0.5, 0.53, 0.045, 64),
      new THREE.MeshStandardMaterial({
        color: "#33444b",
        metalness: 0.7,
        roughness: 0.4,
      }),
    );
    platform.position.y = 0.015;
    platform.receiveShadow = true;
    this.scene.add(platform);
    for (const [x, z] of [
      [-0.7, 0.7],
      [1, -0.65],
    ]) {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.22, 0.225, 64),
        new THREE.MeshBasicMaterial({
          color: "#5a7d83",
          side: THREE.DoubleSide,
        }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(x, 0.004, z);
      this.scene.add(ring);
      const cross = new THREE.AxesHelper(0.12);
      cross.position.set(x, 0.005, z);
      this.scene.add(cross);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(this.trailData, 3));
    geo.setDrawRange(0, 0);
    this.trail = new THREE.Line(
      geo,
      new THREE.LineBasicMaterial({
        color: "#75d6bf",
        transparent: true,
        opacity: 0.8,
      }),
    );
    this.trail.frustumCulled = false;
    this.scene.add(this.trail);
    this.scene.add(this.marker);
    this.resize = new ResizeObserver(() => {
      const { clientWidth: w, clientHeight: h } = container;
      if (!w || !h) return;
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
    });
    this.resize.observe(container);
    this.animate();
  }
  async load(url: string, mapping: JointMapping[]) {
    const gltf = await new GLTFLoader().loadAsync(url);
    if (this.disposed) {
      this.disposeObject(gltf.scene);
      return;
    }
    const nodes = mapping.map((j) => gltf.scene.getObjectByName(j.node));
    if (nodes.some((n) => !n)) {
      this.disposeObject(gltf.scene);
      throw new Error(
        `模型缺少关节节点：${mapping
          .filter((_, i) => !nodes[i])
          .map((j) => j.node)
          .join(", ")}`,
      );
    }
    if (this.robot) {
      this.scene.remove(this.robot);
      this.disposeObject(this.robot);
    }
    this.robot = gltf.scene;
    this.mapping = mapping;
    this.nodes = nodes as THREE.Object3D[];
    this.bindRotations.clear();
    this.robot.traverse((o) =>
      this.bindRotations.set(o.uuid, o.quaternion.clone()),
    );
    this.robot.traverse((object) => {
      if (object instanceof THREE.Mesh) {
        object.castShadow = true;
        object.receiveShadow = true;
      }
    });
    this.scene.add(this.robot);
    this.current = [...this.target];
    this.clearTrail();
  }
  setMapping(mapping: JointMapping[]) {
    if (!this.robot) return;
    const nodes = mapping.map((j) => this.robot!.getObjectByName(j.node));
    if (nodes.some((n) => !n)) throw new Error("映射的模型节点不存在");
    this.nodes.forEach((n) =>
      n.quaternion.copy(this.bindRotations.get(n.uuid)!),
    );
    this.mapping = mapping;
    this.nodes = nodes as THREE.Object3D[];
    this.clearTrail();
  }
  setPose(positions: number[]) {
    this.target = [...positions];
  }
  select(index: number) {
    this.highlight = index;
  }
  setGrid(show: boolean) {
    this.grid.visible = show;
  }
  setTrail(show: boolean) {
    this.trailEnabled = show;
    this.trail.visible = show;
  }
  setWireframe(enabled: boolean) {
    this.robot?.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        const materials = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of materials)
          if ("wireframe" in m)
            (m as THREE.MeshStandardMaterial).wireframe = enabled;
      }
    });
  }
  resetCamera() {
    this.camera.position.set(3, 2.35, 3.2);
    this.controls.target.set(0.45, 0.85, 0);
    this.controls.update();
  }
  clearTrail() {
    this.trailPoints = [];
    this.trail.geometry.setDrawRange(0, 0);
  }
  private animate = () => {
    if (this.disposed) return;
    this.frame = requestAnimationFrame(this.animate);
    const now = performance.now(),
      dt = Math.min((now - this.last) / 1000, 0.1);
    this.last = now;
    // Hide work while the tab is backgrounded, but keep the latest target pose.
    if (document.hidden) return;
    this.current = this.current.map((v, i) =>
      THREE.MathUtils.lerp(v, this.target[i] ?? v, 1 - Math.exp(-22 * dt)),
    );
    this.nodes.forEach((n, i) => {
      const j = this.mapping[i];
      const axis = new THREE.Vector3(
        j.axis === "x" ? 1 : 0,
        j.axis === "y" ? 1 : 0,
        j.axis === "z" ? 1 : 0,
      );
      n.quaternion
        .copy(this.bindRotations.get(n.uuid)!)
        .multiply(
          new THREE.Quaternion().setFromAxisAngle(
            axis,
            this.current[i] * j.sign + j.offset,
          ),
        );
    });
    this.scene.updateMatrixWorld();
    if (this.nodes[this.highlight]) {
      this.nodes[this.highlight].getWorldPosition(this.marker.position);
      this.nodes[this.highlight].getWorldQuaternion(this.marker.quaternion);
    }
    const tcp =
      this.robot
        ?.getObjectByName("tool_tip")
        ?.getWorldPosition(new THREE.Vector3()) ?? new THREE.Vector3();
    if (
      this.robot &&
      this.trailEnabled &&
      (!this.trailPoints.length ||
        tcp.distanceTo(this.trailPoints.at(-1)!) > 0.008)
    ) {
      this.trailPoints.push(tcp.clone());
      if (this.trailPoints.length > 600) this.trailPoints.shift();
      this.trailPoints.forEach((p, i) => p.toArray(this.trailData, i * 3));
      this.trail.geometry.attributes.position.needsUpdate = true;
      this.trail.geometry.setDrawRange(0, this.trailPoints.length);
    }
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
    this.frames++;
    if (now - this.statAt >= 500) {
      this.onStats({
        fps: Math.round((this.frames * 1000) / (now - this.statAt)),
        triangles: this.renderer.info.render.triangles,
        calls: this.renderer.info.render.calls,
        tcp: tcp.toArray(),
      });
      this.statAt = now;
      this.frames = 0;
    }
  };
  private disposeObject(object: THREE.Object3D) {
    const materials = new Set<THREE.Material>();
    object.traverse((o) => {
      if (o instanceof THREE.Mesh || o instanceof THREE.Line) {
        o.geometry?.dispose();
        for (const material of Array.isArray(o.material)
          ? o.material
          : [o.material])
          materials.add(material);
      }
    });
    for (const m of materials) {
      for (const value of Object.values(m))
        if (value instanceof THREE.Texture) value.dispose();
      m.dispose();
    }
  }
  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frame);
    this.resize.disconnect();
    this.controls.dispose();
    this.disposeObject(this.scene);
    this.environment.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
