// viewer.js · simple three.js view of the features (IFC local coordinates, Z up -> three.js Y up)
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

export class Viewer {
  constructor(container, { onPick } = {}) {
    this.container = container; this.onPick = onPick;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    this.renderer.setClearColor(0xf5f5f5);
    container.appendChild(this.renderer.domElement);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100000);
    this.camera.up.set(0, 1, 0);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0xb0b0b0, 2.2));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6); sun.position.set(0.5, 1, 0.3); this.scene.add(sun);
    this.root = new THREE.Group(); this.scene.add(this.root);
    // IFC is Z up; three.js is Y up. Rotating the root keeps feature geometry in IFC coordinates.
    this.root.rotation.x = -Math.PI / 2;
    this.meshes = []; this.selected = null; this.colorMode = 'status';
    this.raycaster = new THREE.Raycaster();
    this._down = null;
    const el = this.renderer.domElement;
    el.addEventListener('pointerdown', e => { this._down = [e.clientX, e.clientY]; });
    el.addEventListener('pointerup', e => { if (this._down && Math.hypot(e.clientX - this._down[0], e.clientY - this._down[1]) < 4) this.pick(e); });
    new ResizeObserver(() => this.resize()).observe(container);
    this.resize();
    const loop = () => { this.controls.update(); this.renderer.render(this.scene, this.camera); requestAnimationFrame(loop); };
    loop();
  }
  resize() {
    const w = this.container.clientWidth || 1, h = this.container.clientHeight || 1;
    this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }
  clear() {
    for (const m of this.meshes) { m.geometry.dispose(); m.material.dispose(); this.root.remove(m); }
    this.meshes = []; this.selected = null;
  }
  /** features: from scene-data.buildScene. Geometry is reused between calls when the source object is the same. */
  setFeatures(features, { fit = false } = {}) {
    const keep = new Map(this.meshes.filter(m => m.userData.feature.source).map(m => [m.userData.feature.source, m]));
    const selectedSource = this.selected?.userData.feature.source;
    const next = [];
    for (const f of features) {
      let mesh = f.source ? keep.get(f.source) : null;
      if (mesh) keep.delete(f.source);
      else {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(f.positions, 3));
        g.setAttribute('normal', new THREE.BufferAttribute(f.normals, 3));
        g.setIndex(new THREE.BufferAttribute(f.indices, 1));
        mesh = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }));
        this.root.add(mesh);
      }
      mesh.userData.feature = f;
      mesh.position.set(f.offset[0], f.offset[1], 0);
      // 'original' shows the IFC colours; markers have none, so they keep their status colour.
      const useStatus = f.color && (this.colorMode !== 'original' || !f.ifcColors);
      const c = useStatus ? f.color.map(v => v / 255) : [f.ifcColors[0], f.ifcColors[1], f.ifcColors[2]];
      const alpha = useStatus ? 1 : f.ifcColors[3];
      mesh.material.color.setRGB(c[0], c[1], c[2], THREE.SRGBColorSpace);
      mesh.material.transparent = alpha < 0.99; mesh.material.opacity = alpha;
      mesh.userData.baseColor = mesh.material.color.clone();
      next.push(mesh);
    }
    for (const m of [...keep.values(), ...this.meshes.filter(m => !m.userData.feature.source && !next.includes(m))]) {
      m.geometry.dispose(); m.material.dispose(); this.root.remove(m);
    }
    this.meshes = next;
    this.selected = null;
    const again = selectedSource ? next.find(m => m.userData.feature.source === selectedSource) : null;
    if (again) this.highlight(again);
    if (fit) this.fit();
    return again?.userData.feature || null;
  }
  fit() {
    const box = new THREE.Box3().setFromObject(this.root);
    if (box.isEmpty()) return;
    const c = box.getCenter(new THREE.Vector3()), r = box.getSize(new THREE.Vector3()).length() / 2;
    this.controls.target.copy(c);
    this.camera.position.copy(c).add(new THREE.Vector3(r * 0.9, r * 0.8, r * 0.9));
    this.camera.near = Math.max(0.1, r / 1000); this.camera.far = r * 20; this.camera.updateProjectionMatrix();
  }
  highlight(mesh) {
    if (this.selected && this.selected !== mesh) this.selected.material.color.copy(this.selected.userData.baseColor);
    this.selected = mesh;
    if (mesh) mesh.material.color.set(0x0696d7);
  }
  /** Next click on the model resolves with that point in IFC local coordinates {x, y, z}; Escape resolves null. */
  pickPoint() {
    this.cancelPickPoint?.();
    this.renderer.domElement.style.cursor = 'crosshair';
    return new Promise(resolve => {
      const done = v => { this._pointResolve = null; this.cancelPickPoint = null; this.renderer.domElement.style.cursor = ''; window.removeEventListener('keydown', esc); resolve(v); };
      const esc = e => { if (e.key === 'Escape') done(null); };
      window.addEventListener('keydown', esc);
      this._pointResolve = done;
      this.cancelPickPoint = () => done(null);
    });
  }
  /** Shows numbered reference points (IFC local coordinates). */
  setPointMarkers(points) {
    if (!this.markerGroup) { this.markerGroup = new THREE.Group(); this.root.add(this.markerGroup); }
    this.markerGroup.clear();
    const box = new THREE.Box3().setFromObject(this.root), r = Math.max(0.3, box.getSize(new THREE.Vector3()).length() / 250);
    const colors = [0xd74e26, 0x0696d7];
    points.forEach((p, i) => {
      if (!p) return;
      const s = new THREE.Mesh(new THREE.SphereGeometry(r, 20, 14), new THREE.MeshBasicMaterial({ color: colors[i % 2], depthTest: false }));
      s.position.set(p.x, p.y, p.z); s.renderOrder = 10;
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(r / 5, r / 5, r * 6, 8), new THREE.MeshBasicMaterial({ color: colors[i % 2], depthTest: false }));
      stem.rotation.x = Math.PI / 2; stem.position.set(p.x, p.y, p.z + r * 3); stem.renderOrder = 10;
      this.markerGroup.add(s, stem);
    });
  }
  pick(e) {
    const r = this.renderer.domElement.getBoundingClientRect();
    const p = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(p, this.camera);
    const hits = this.raycaster.intersectObjects(this.meshes, false);
    if (this._pointResolve) {
      if (!hits[0]) return;
      // Hit point in model (IFC) coordinates, without the display offset of moved assets.
      const q = hits[0].object.worldToLocal(hits[0].point.clone());
      this._pointResolve({ x: q.x, y: q.y, z: q.z });
      return;
    }
    const hit = hits[0];
    this.highlight(hit?.object || null);
    this.onPick?.(hit ? hit.object.userData.feature : null);
  }
}
