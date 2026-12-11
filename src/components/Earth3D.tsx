import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Compass, Eye, EyeOff, Globe, Pause, Play } from 'lucide-react';
import type { AppState } from '../shared/types.ts';

interface Earth3DProps {
  state: AppState;
  heightClass?: string;
}

const GLOBE_RADIUS = 2.0;

function latLngToVec3(lat: number, lng: number, radius: number, out = new THREE.Vector3()): THREE.Vector3 {
  const phi = THREE.MathUtils.degToRad(90 - lat);
  const theta = THREE.MathUtils.degToRad(lng + 180);
  out.set(
    -radius * Math.sin(phi) * Math.cos(theta),
    radius * Math.cos(phi),
    radius * Math.sin(phi) * Math.sin(theta)
  );
  return out;
}

function createProceduralEarthTexture(anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  // Deep midnight ocean gradient
  const grad = ctx.createLinearGradient(0, 0, 0, canvas.height);
  grad.addColorStop(0, '#071329');
  grad.addColorStop(0.5, '#091b3a');
  grad.addColorStop(1, '#061024');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Subtle lat/lng graticule
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.10)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= canvas.width; x += canvas.width / 12) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, canvas.height);
    ctx.stroke();
  }
  for (let y = 0; y <= canvas.height; y += canvas.height / 6) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(canvas.width, y);
    ctx.stroke();
  }

  // Helper to convert (lat, lng) to equirectangular canvas (x, y)
  const pt = (lat: number, lng: number): [number, number] => [
    ((lng + 180) / 360) * canvas.width,
    ((90 - lat) / 180) * canvas.height,
  ];

  // Simplified crisp world landmass polygons so globe looks geographically authentic with zero 404 assets
  const continents: [number, number][][] = [
    // North America
    [[68, -165], [70, -135], [60, -95], [50, -56], [42, -70], [30, -82], [25, -97], [15, -88], [10, -78], [22, -106], [32, -117], [48, -125], [60, -148]],
    // South America
    [[11, -74], [10, -62], [0, -50], [-8, -35], [-22, -40], [-38, -58], [-54, -68], [-45, -75], [-18, -71], [-4, -81]],
    // Europe
    [[36, -9], [44, -9], [50, 2], [58, 5], [70, 22], [68, 58], [52, 55], [44, 40], [40, 26], [38, 12], [41, 2]],
    // Africa
    [[35, -6], [37, 10], [31, 32], [12, 44], [10, 51], [-10, 40], [-25, 34], [-34, 20], [-22, 14], [-6, 12], [5, 2], [6, -11], [21, -17]],
    // Asia + Indian Subcontinent
    [[68, 58], [73, 105], [68, 165], [60, 162], [45, 138], [35, 130], [22, 114], [10, 106], [8, 98], [22, 91], [17, 83], [8, 77], [22, 68], [25, 60], [30, 48], [40, 40], [52, 55]],
    // Australia
    [[-12, 130], [-14, 142], [-26, 153], [-38, 147], [-34, 116], [-22, 114]],
    // Greenland
    [[60, -45], [72, -22], [82, -32], [76, -68]],
  ];

  ctx.fillStyle = '#11294f';
  ctx.strokeStyle = 'rgba(34, 211, 238, 0.48)';
  ctx.lineWidth = 1.6;

  for (const poly of continents) {
    ctx.beginPath();
    poly.forEach(([lat, lng], idx) => {
      const [x, y] = pt(lat, lng);
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // Highlight Indian coastal relief corridor glow
  const [ix, iy] = pt(16.5, 81.0);
  const pulseGlow = ctx.createRadialGradient(ix, iy, 2, ix, iy, 28);
  pulseGlow.addColorStop(0, 'rgba(34, 211, 238, 0.55)');
  pulseGlow.addColorStop(1, 'rgba(34, 211, 238, 0)');
  ctx.fillStyle = pulseGlow;
  ctx.beginPath();
  ctx.arc(ix, iy, 28, 0, Math.PI * 2);
  ctx.fill();

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = anisotropy;
  return texture;
}

export function Earth3D({ state, heightClass = 'h-[430px]' }: Earth3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const stateRef = useRef<AppState>(state);
  stateRef.current = state;

  const [selectedLabel, setSelectedLabel] = useState<{ title: string; subtitle: string } | null>(null);
  const [autoRotate, setAutoRotate] = useState(true);
  const autoRotateRef = useRef(true);
  autoRotateRef.current = autoRotate;

  const [dockOpen, setDockOpen] = useState(true);
  const [webglFallback, setWebglFallback] = useState(false);

  const focusTargetRef = useRef<{ lat: number; lng: number; distance: number } | null>(null);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    // Detect software WebGL cleanly without altering scene objects
    const isSoftwareGl = (() => {
      try {
        const probe = document.createElement('canvas').getContext('webgl2');
        if (!probe) return true;
        const ext = probe.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
        const gpu = String(probe.getParameter(param));
        probe.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
        alpha: true,
      });
    } catch {
      setWebglFallback(true);
      return;
    }

    const width = container.clientWidth || 640;
    const height = container.clientHeight || 420;
    renderer.setSize(width, height);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;

    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglFallback(true);
    };
    const onContextRestored = () => setWebglFallback(false);
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x040916);
    scene.fog = new THREE.FogExp2(0x040916, 0.05);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envRT = pmremGenerator.fromScene(roomEnv, 0.04);
    scene.environment = envRT.texture;
    roomEnv.dispose();
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 100);
    // Start facing India / Andhra Pradesh relief region
    const initialCamPos = latLngToVec3(18, 81, 5.2);
    camera.position.copy(initialCamPos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.enablePan = false;
    controls.minDistance = 2.75;
    controls.maxDistance = 8.5;
    controls.autoRotate = !isSoftwareGl && autoRotateRef.current;
    controls.autoRotateSpeed = 0.45;
    controls.addEventListener('start', () => {
      focusTargetRef.current = null;
    });

    // Studio lighting rig
    const hemiLight = new THREE.HemisphereLight(0x7dd3fc, 0x091326, 0.9);
    scene.add(hemiLight);
    const keyLight = new THREE.DirectionalLight(0xfff7ed, 2.0);
    keyLight.position.set(6, 4, 6);
    scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight(0x22d3ee, 1.1);
    rimLight.position.set(-5, -2, -4);
    scene.add(rimLight);

    // Subtle deep-space starfield
    const starCount = 350;
    const starPositions = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const r = 14 + Math.random() * 14;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      starPositions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      starPositions[i * 3 + 1] = r * Math.cos(phi);
      starPositions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
    const starMat = new THREE.PointsMaterial({ color: 0x93c5fd, size: 0.06, transparent: true, opacity: 0.75 });
    const stars = new THREE.Points(starGeo, starMat);
    scene.add(stars);

    // Earth composite group
    const earthGroup = new THREE.Group();
    scene.add(earthGroup);

    const earthTex = createProceduralEarthTexture(renderer.capabilities.getMaxAnisotropy());
    const earthGeo = new THREE.SphereGeometry(GLOBE_RADIUS, 64, 48);
    const earthMat = new THREE.MeshStandardMaterial({
      map: earthTex,
      roughness: 0.72,
      metalness: 0.14,
    });
    const earthMesh = new THREE.Mesh(earthGeo, earthMat);
    earthGroup.add(earthMesh);

    // Atmosphere halo
    const atmosGeo = new THREE.SphereGeometry(GLOBE_RADIUS * 1.035, 48, 36);
    const atmosMat = new THREE.MeshBasicMaterial({
      color: 0x22d3ee,
      transparent: true,
      opacity: 0.11,
      side: THREE.BackSide,
      depthWrite: false,
    });
    earthGroup.add(new THREE.Mesh(atmosGeo, atmosMat));

    // Orbital telemetry ring
    const ringGeo = new THREE.TorusGeometry(GLOBE_RADIUS * 1.18, 0.008, 12, 120);
    const ringMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 0.35,
      roughness: 0.3,
      metalness: 0.8,
      transparent: true,
      opacity: 0.4,
    });
    const orbitRing = new THREE.Mesh(ringGeo, ringMat);
    orbitRing.rotation.x = Math.PI / 2.4;
    orbitRing.rotation.y = 0.22;
    earthGroup.add(orbitRing);

    // Dynamic markers + animated delivery arcs container
    const dynamicGroup = new THREE.Group();
    earthGroup.add(dynamicGroup);

    const clickableMeshes: THREE.Object3D[] = [];
    const packetTrackers: { mesh: THREE.Mesh; curve: THREE.CatmullRomCurve3; offset: number }[] = [];

    // Shared geometries/materials for markers & packets
    const baseDiscGeo = new THREE.CylinderGeometry(0.04, 0.048, 0.014, 16);
    const spireGeo = new THREE.ConeGeometry(0.022, 0.11, 12);
    const tipGeo = new THREE.SphereGeometry(0.024, 12, 12);
    const packetGeo = new THREE.SphereGeometry(0.032, 12, 12);

    const matWarehouse = new THREE.MeshStandardMaterial({ color: 0x22d3ee, emissive: 0x0284c7, emissiveIntensity: 0.7, roughness: 0.25, metalness: 0.7 });
    const matCritical = new THREE.MeshStandardMaterial({ color: 0xf87171, emissive: 0xdc2626, emissiveIntensity: 0.85, roughness: 0.3, metalness: 0.4 });
    const matModerate = new THREE.MeshStandardMaterial({ color: 0xfbbf24, emissive: 0xd97706, emissiveIntensity: 0.7, roughness: 0.35, metalness: 0.4 });
    const matNominal = new THREE.MeshStandardMaterial({ color: 0x34d399, emissive: 0x059669, emissiveIntensity: 0.6, roughness: 0.35, metalness: 0.4 });
    const matBaseMetal = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.25, metalness: 0.85 });
    const matPacket = new THREE.MeshStandardMaterial({ color: 0x67e8f9, emissive: 0x22d3ee, emissiveIntensity: 1.1, roughness: 0.2, metalness: 0.3 });

    const upAxis = new THREE.Vector3(0, 1, 0);
    const _vA = new THREE.Vector3();
    const _vB = new THREE.Vector3();
    const _vMid = new THREE.Vector3();
    const _q = new THREE.Quaternion();
    const _targetCam = new THREE.Vector3();

    function buildCompositeMarker(
      lat: number,
      lng: number,
      mat: THREE.Material,
      scale: number,
      title: string,
      subtitle: string
    ) {
      const markerGroup = new THREE.Group();
      const pos = latLngToVec3(lat, lng, GLOBE_RADIUS + 0.008, new THREE.Vector3());
      markerGroup.position.copy(pos);
      const normal = pos.clone().normalize();
      _q.setFromUnitVectors(upAxis, normal);
      markerGroup.quaternion.copy(_q);

      // 3-part composite beacon: metal base collar + vertical spire + glowing sphere cap
      const base = new THREE.Mesh(baseDiscGeo, matBaseMetal);
      base.position.y = 0.007;
      const spire = new THREE.Mesh(spireGeo, mat);
      spire.position.y = 0.065;
      const tip = new THREE.Mesh(tipGeo, mat);
      tip.position.y = 0.13;

      markerGroup.add(base, spire, tip);
      markerGroup.scale.setScalar(scale);

      tip.userData = { title, subtitle };
      spire.userData = { title, subtitle };
      clickableMeshes.push(tip, spire);
      dynamicGroup.add(markerGroup);
    }

    const disposableArcResources: { dispose: () => void }[] = [];

    function rebuildMarkersAndPaths() {
      while (dynamicGroup.children.length > 0) {
        const child = dynamicGroup.children[0];
        dynamicGroup.remove(child);
      }
      while (disposableArcResources.length > 0) {
        disposableArcResources.pop()?.dispose();
      }
      clickableMeshes.length = 0;
      packetTrackers.length = 0;

      const s = stateRef.current;

      // Place location markers
      for (const node of s.nodes) {
        if (node.nodeType === 'Junction') continue;
        const isWarehouse = node.nodeType === 'Warehouse';
        const activeReq = s.requests.find(
          (r) => r.areaId === node.id && r.status !== 'Delivered' && r.status !== 'Cancelled'
        );
        const mat = isWarehouse
          ? matWarehouse
          : activeReq?.urgency === 'Critical' || node.dangerLevel === 'High'
            ? matCritical
            : activeReq
              ? matModerate
              : matNominal;
        const subtitle = isWarehouse
          ? `Supply Warehouse · ${node.district}`
          : activeReq
            ? `${activeReq.disasterType} · ${activeReq.urgency} · ${activeReq.affectedPeople} people`
            : `${node.nodeType} · Nominal`;
        buildCompositeMarker(node.lat, node.lng, mat, isWarehouse ? 1.05 : 1.0, node.name, subtitle);
      }

      // Place vehicle markers for authorized tracked vehicles
      for (const veh of s.vehicles) {
        if (!veh.trackingAuthorized) continue;
        const mat = veh.status === 'Under Repair' ? matCritical : veh.status === 'On the Way' ? matNominal : matWarehouse;
        buildCompositeMarker(
          veh.lat + 0.05,
          veh.lng + 0.05,
          mat,
          0.72,
          veh.name,
          `${veh.type} · ${veh.status} (${veh.trackingSource})`
        );
      }

      // Build animated 3D curved arcs for active/proposed deliveries (or sample relief corridors)
      const nodeMap = new Map(s.nodes.map((n) => [n.id, n]));
      const paths: { fromLat: number; fromLng: number; toLat: number; toLng: number; active: boolean }[] = [];

      for (const del of s.deliveries) {
        if (del.status === 'Rejected' || del.status === 'Cancelled') continue;
        const startNode = nodeMap.get(del.routeNodeIds[0]);
        const endNode = nodeMap.get(del.routeNodeIds[del.routeNodeIds.length - 1]);
        if (startNode && endNode) {
          paths.push({
            fromLat: startNode.lat,
            fromLng: startNode.lng,
            toLat: endNode.lat,
            toLng: endNode.lng,
            active: del.status === 'On the Way' || del.status === 'Approved' || del.status === 'Proposed',
          });
        }
      }

      // Always show subtle regional relief corridor arcs so Earth looks alive on initial load
      if (paths.length === 0) {
        paths.push(
          { fromLat: 16.5062, fromLng: 80.648, toLat: 16.0215, toLng: 80.9192, active: true },
          { fromLat: 17.0005, fromLng: 81.804, toLat: 16.5787, toLng: 82.0061, active: true },
          { fromLat: 17.6868, fromLng: 83.2185, toLat: 16.1875, toLng: 81.1389, active: false }
        );
      }

      paths.forEach((p, idx) => {
        latLngToVec3(p.fromLat, p.fromLng, GLOBE_RADIUS + 0.02, _vA);
        latLngToVec3(p.toLat, p.toLng, GLOBE_RADIUS + 0.02, _vB);
        _vMid.addVectors(_vA, _vB).multiplyScalar(0.5);
        const arcLift = _vA.distanceTo(_vB) * 0.42 + 0.14;
        _vMid.normalize().multiplyScalar(GLOBE_RADIUS + arcLift);

        const curve = new THREE.CatmullRomCurve3([_vA.clone(), _vMid.clone(), _vB.clone()]);
        const tubeGeo = new THREE.TubeGeometry(curve, 32, p.active ? 0.011 : 0.007, 8, false);
        const tubeMat = new THREE.MeshStandardMaterial({
          color: p.active ? 0x22d3ee : 0x38bdf8,
          emissive: p.active ? 0x06b6d4 : 0x0284c7,
          emissiveIntensity: p.active ? 0.8 : 0.35,
          transparent: true,
          opacity: p.active ? 0.92 : 0.45,
          roughness: 0.3,
        });
        disposableArcResources.push(tubeGeo, tubeMat);
        dynamicGroup.add(new THREE.Mesh(tubeGeo, tubeMat));

        if (p.active) {
          const packet = new THREE.Mesh(packetGeo, matPacket);
          dynamicGroup.add(packet);
          packetTrackers.push({ mesh: packet, curve, offset: idx * 0.33 });
        }
      });
    }

    rebuildMarkersAndPaths();

    // Raycasting for clicking markers
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const handlePointerDown = (ev: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(clickableMeshes, false);
      if (hits.length > 0) {
        const data = hits[0].object.userData as { title?: string; subtitle?: string };
        if (data.title) {
          setSelectedLabel({ title: data.title, subtitle: data.subtitle || '' });
        }
      }
    };
    renderer.domElement.addEventListener('pointerdown', handlePointerDown);

    // Resize observer
    const handleResize = () => {
      if (!container) return;
      const w = container.clientWidth || 640;
      const h = container.clientHeight || 420;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    const resizeObs = new ResizeObserver(handleResize);
    resizeObs.observe(container);

    // Animation loop with Software WebGL pacing
    let frameId = 0;
    let disposed = false;
    let lastSnapshotKey = '';
    const clock = new THREE.Clock();

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      if (!sync) {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const poll = () => {
        if (disposed) return;
        const syncState = gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (syncState === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function tick() {
      if (disposed) return;
      const delta = Math.min(clock.getDelta(), 0.1);
      const elapsed = clock.getElapsedTime();

      // Rebuild 3D markers/paths cleanly when app state updates
      const s = stateRef.current;
      const key = `${s.lastUpdated}:${s.deliveries.length}:${s.vehicles.length}`;
      if (key !== lastSnapshotKey) {
        lastSnapshotKey = key;
        rebuildMarkersAndPaths();
      }

      controls.autoRotate = !isSoftwareGl && autoRotateRef.current && !focusTargetRef.current;
      controls.update();

      // Smooth damped camera preset transition
      if (focusTargetRef.current) {
        const ft = focusTargetRef.current;
        latLngToVec3(ft.lat, ft.lng, ft.distance, _targetCam);
        camera.position.x = THREE.MathUtils.damp(camera.position.x, _targetCam.x, 5, delta);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, _targetCam.y, 5, delta);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, _targetCam.z, 5, delta);
        camera.lookAt(0, 0, 0);
        if (camera.position.distanceTo(_targetCam) < 0.04) {
          focusTargetRef.current = null;
        }
      }

      // Animate packets along active 3D arcs
      for (const tracker of packetTrackers) {
        const t = (elapsed * 0.28 + tracker.offset) % 1;
        tracker.curve.getPointAt(t, tracker.mesh.position);
      }

      orbitRing.rotation.z += delta * 0.12;

      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    }

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObs.disconnect();
      renderer.domElement.removeEventListener('pointerdown', handlePointerDown);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      controls.dispose();
      earthGeo.dispose();
      earthMat.dispose();
      earthTex.dispose();
      atmosGeo.dispose();
      atmosMat.dispose();
      ringGeo.dispose();
      ringMat.dispose();
      starGeo.dispose();
      starMat.dispose();
      baseDiscGeo.dispose();
      spireGeo.dispose();
      tipGeo.dispose();
      packetGeo.dispose();
      matWarehouse.dispose();
      matCritical.dispose();
      matModerate.dispose();
      matNominal.dispose();
      matBaseMetal.dispose();
      while (disposableArcResources.length > 0) {
        disposableArcResources.pop()?.dispose();
      }
      envRT.dispose();
      matPacket.dispose();
      renderer.dispose();
    };
  }, []);

  if (webglFallback) {
    return (
      <div className={`relative ${heightClass} w-full overflow-hidden rounded-2xl border border-cyan-500/20 bg-[#040916] flex flex-col items-center justify-center p-6 text-center`}>
        <Globe className="h-12 w-12 text-cyan-400 mb-3" />
        <div className="text-sm font-semibold text-white">3D Global Relief View</div>
        <p className="mt-1 max-w-md text-xs text-slate-400">
          Hardware 3D acceleration is unavailable in this browser session. Use the Live Map tab for full interactive regional routing.
        </p>
      </div>
    );
  }

  return (
    <div className={`relative ${heightClass} w-full overflow-hidden rounded-2xl border border-cyan-500/20 bg-[#040916]`}>
      {/* Dedicated empty Three.js WebGL mount */}
      <div ref={mountRef} className="h-full w-full cursor-grab active:cursor-grabbing" />

      {/* Minimal Top-Left Title (solid rgba, no backdrop-blur over WebGL) */}
      <div className="pointer-events-none absolute top-3 left-3 rounded-lg border border-cyan-400/20 bg-[#060E20]/85 px-3 py-1.5">
        <div className="text-xs font-semibold text-cyan-300">Interactive 3D Earth</div>
        <div className="text-[11px] text-slate-300">
          Drag to spin · Scroll to zoom · Click beacons
        </div>
      </div>

      {/* Selected Marker Info */}
      {selectedLabel && (
        <div className="absolute top-3 right-3 max-w-xs rounded-lg border border-cyan-400/30 bg-[#060E20]/90 px-3 py-2 text-xs">
          <div className="flex items-center justify-between gap-4">
            <span className="font-semibold text-white">{selectedLabel.title}</span>
            <button
              type="button"
              onClick={() => setSelectedLabel(null)}
              className="text-slate-400 hover:text-white"
            >
              Close
            </button>
          </div>
          <div className="mt-0.5 text-slate-300">{selectedLabel.subtitle}</div>
        </div>
      )}

      {/* Collapsible Bottom Control Dock */}
      <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex flex-col items-center">
        <button
          type="button"
          onClick={() => setDockOpen((v) => !v)}
          className="mb-1 inline-flex items-center gap-1 rounded-t-md border border-cyan-400/20 bg-[#060E20]/90 px-2.5 py-0.5 text-[11px] text-slate-300 hover:text-white"
        >
          {dockOpen ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
          {dockOpen ? 'Hide Controls' : 'Show Controls'}
        </button>

        {dockOpen && (
          <div className="flex flex-wrap items-center justify-center gap-1.5 rounded-xl border border-cyan-400/25 bg-[#060E20]/90 px-3 py-2 text-xs">
            <button
              type="button"
              onClick={() => {
                focusTargetRef.current = { lat: 16.5, lng: 81.2, distance: 3.1 };
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-500/15 px-2.5 py-1 font-medium text-cyan-200 hover:bg-cyan-500/25 whitespace-nowrap"
            >
              <Compass className="h-3.5 w-3.5" /> Focus Relief Region
            </button>
            <button
              type="button"
              onClick={() => {
                focusTargetRef.current = { lat: 18, lng: 81, distance: 5.2 };
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800/90 px-2.5 py-1 font-medium text-slate-200 hover:bg-slate-700 whitespace-nowrap"
            >
              <Globe className="h-3.5 w-3.5" /> Global Orbit
            </button>
            <button
              type="button"
              onClick={() => setAutoRotate((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800/90 px-2.5 py-1 font-medium text-slate-200 hover:bg-slate-700 whitespace-nowrap"
            >
              {autoRotate ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              {autoRotate ? 'Pause Spin' : 'Resume Spin'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
