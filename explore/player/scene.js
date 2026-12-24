import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const peaks = [
  [-19, 5.8, 5.5], [-15, 8.4, 4.5], [-11, 7.4, 4.2], [-7, 8.9, 4.4],
  [-3, 7.8, 4.4], [1, 9.3, 4.5], [5, 8.2, 4.4], [9, 7.2, 4.5],
  [13, 8.1, 5.2], [17, 5.5, 5.5],
];

function terrain() {
  const mountain = new THREE.PlaneGeometry(60, 29, 120, 58);
  mountain.rotateX(-Math.PI / 2);
  mountain.translate(0, 0, -16);
  const position = mountain.attributes.position;
  const colours = [];
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i);
    const z = position.getZ(i);
    const ridge = peaks.reduce((height, [center, top, width], j) => {
      const distance = Math.hypot((x - center) / width, (z + 16 + Math.sin(j) * 2) / 10);
      return Math.max(height, top * Math.max(0, 1 - distance));
    }, 0);
    const variation = Math.sin(x * 1.7 + z) * Math.cos(z * 1.4) * .28;
    const y = Math.max(ridge + variation, 0);
    position.setY(i, y - .24);
    const shade = new THREE.Color(y > 5.5 + Math.sin(x * 1.1) * .45 ? '#e1eaf0' : y > 1.7 ? '#637b8c' : '#315b4c');
    colours.push(shade.r, shade.g, shade.b);
  }
  mountain.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  mountain.computeVertexNormals();
  return new THREE.Mesh(mountain, new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true }));
}

function shoreline() {
  const forest = new THREE.Group();
  const needles = new THREE.ConeGeometry(.34, 1.15, 5);
  const instances = new THREE.InstancedMesh(needles, new THREE.MeshStandardMaterial({ color: '#1e5647', flatShading: true }), 132);
  const tree = new THREE.Object3D();
  for (let i = 0; i < instances.count; i++) {
    const side = i % 2 ? 1 : -1;
    const z = 8 - (i % 66) * .32;
    const x = side * (8.7 + Math.cos(z * .24) * 2 + (Math.sin(i * 271) + 1) * 1.8);
    const scale = .55 + (Math.cos(i * 73) + 1) * .37;
    tree.position.set(x, scale * .45, z);
    tree.scale.setScalar(scale);
    tree.updateMatrix();
    instances.setMatrixAt(i, tree.matrix);
  }
  forest.add(instances);
  const bank = new THREE.Mesh(new THREE.PlaneGeometry(65, 44), new THREE.MeshStandardMaterial({ color: '#3b6852' }));
  bank.rotation.x = -Math.PI / 2;
  bank.position.set(0, -.08, 0);
  forest.add(bank);
  return forest;
}

function lakeSurface() {
  const outline = new THREE.Shape();
  outline.moveTo(-8.5, -11);
  outline.bezierCurveTo(-5, -13, 6, -14, 9, -9);
  outline.bezierCurveTo(9, -3, 6, 4, 9, 8);
  outline.bezierCurveTo(8, 13, -7, 13, -10, 8);
  outline.bezierCurveTo(-7, 3, -8, -3, -8.5, -11);
  const lake = new THREE.Mesh(new THREE.ShapeGeometry(outline, 32), new THREE.MeshStandardMaterial({ color: '#259594', roughness: .68 }));
  lake.rotation.x = -Math.PI / 2;
  return lake;
}

export function makeViewer(container) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.65));
  renderer.xr.enabled = true;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#9fcadd');
  scene.fog = new THREE.Fog('#a8cbda', 26, 63);
  const camera = new THREE.PerspectiveCamera(48, 1, .1, 90);
  const rig = new THREE.Group();
  rig.add(camera);
  scene.add(rig);
  camera.position.set(1, 3.6, 11.5);

  const overview = new THREE.Group();
  overview.add(terrain(), shoreline(), lakeSurface());
  scene.add(overview);
  scene.add(new THREE.HemisphereLight('#d6efff', '#809b75', 2.4));
  const sun = new THREE.DirectionalLight('#ffe7c2', 2.05);
  sun.position.set(-10, 16, 5);
  scene.add(sun);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 1.45, -4.5);
  controls.enablePan = false;
  controls.enableDamping = true;
  controls.minDistance = 4;
  controls.maxDistance = 26;
  controls.maxPolarAngle = Math.PI * .49;
  // Arrow keys rotate the scene even though panning is disabled.
  container.addEventListener('keydown', event => {
    const yaw = { ArrowLeft: -.09, ArrowRight: .09, ArrowUp: 0, ArrowDown: 0 }[event.key];
    if (yaw === undefined || renderer.xr.isPresenting) return;
    event.preventDefault();
    const offset = camera.position.clone().sub(controls.target).applyAxisAngle(camera.up, yaw);
    if (event.key === 'ArrowUp') offset.y += .35;
    if (event.key === 'ArrowDown') offset.y = Math.max(.45, offset.y - .35);
    camera.position.copy(controls.target).add(offset);
  });
  new ResizeObserver(() => {
    const width = container.clientWidth;
    const height = container.clientHeight;
    if (!width || !height) return;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
  }).observe(container);

  renderer.setAnimationLoop(() => {
    if (!renderer.xr.isPresenting) controls.update();
    renderer.render(scene, camera);
  });

  let detail;
  let spark;
  let revision = 0;
  return {
    getView: () => camera.position.toArray(),
    setView: position => camera.position.fromArray(position),
    async loadHD(blob) {
      if (detail) return;
      const current = ++revision;
      const { SparkRenderer, SplatMesh } = await import('@sparkjsdev/spark');
      const model = new SplatMesh({ fileBytes: new Uint8Array(await blob.arrayBuffer()), fileName: 'moraine-lake.spz' });
      try {
        await model.initialized;
        if (current !== revision) {
          model.dispose();
          return;
        }
        if (!spark) {
          spark = new SparkRenderer({ renderer });
          scene.add(spark);
        }
        detail = model;
        scene.add(detail);
        overview.visible = false;
      } catch (error) {
        model.dispose();
        throw error;
      }
    },
    resetHD() {
      revision++;
      if (detail) {
        scene.remove(detail);
        detail.dispose();
        detail = undefined;
      }
      overview.visible = true;
      if (renderer.xr.isPresenting) renderer.xr.getSession()?.end().catch(() => {});
    },
    async startMotion() {
      if (typeof DeviceOrientationEvent.requestPermission === 'function'
          && await DeviceOrientationEvent.requestPermission() !== 'granted') return false;
      let origin = null;
      const offset = camera.position.clone().sub(controls.target);
      window.addEventListener('deviceorientation', event => {
        if (event.alpha === null || renderer.xr.isPresenting) return;
        origin ??= event.alpha;
        camera.position.copy(controls.target).add(offset.clone().applyAxisAngle(camera.up, (event.alpha - origin) * Math.PI / 180));
      });
      return true;
    },
    async enterHeadset() {
      if (!navigator.xr || !await navigator.xr.isSessionSupported('immersive-vr')) return false;
      const session = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor'] });
      const position = camera.position.clone();
      const rotation = camera.rotation.clone();
      rig.position.copy(position);
      rig.rotation.set(0, rotation.y, 0);
      camera.position.set(0, 0, 0);
      camera.rotation.set(0, 0, 0);
      session.addEventListener('end', () => {
        rig.position.set(0, 0, 0);
        rig.rotation.set(0, 0, 0);
        camera.position.copy(position);
        camera.rotation.copy(rotation);
      }, { once: true });
      await renderer.xr.setSession(session);
      return true;
    },
  };
}
