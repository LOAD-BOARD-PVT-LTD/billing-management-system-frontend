'use client';

import { useEffect, useRef, useState } from 'react';
import { RotateCw } from 'lucide-react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

import { LoadingSpinner } from '@/components/common/LoadingSpinner';
import { PlatformTruckArtScene } from '@/features/platform/components/PlatformTruckArtScene';
import { cn } from '@/utils/cn';

const FLEET_MODELS = [
  { id: 'freight', label: 'Freight Truck', url: '/models/freight-truck.gltf' },
  { id: 'flatbed', label: 'Flatbed Cargo', url: '/models/flatbed-truck.gltf' },
  { id: 'cargo', label: 'Heavy Carrier', url: '/models/cargo-truck.gltf' },
] as const;

type FleetModelId = (typeof FLEET_MODELS)[number]['id'];

function disposeObject3D(root: THREE.Object3D): void {
  root.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.geometry?.dispose();
      const materials = Array.isArray(child.material) ? child.material : [child.material];
      for (const material of materials) {
        if (!material) continue;
        const std = material as THREE.MeshStandardMaterial;
        std.map?.dispose();
        std.normalMap?.dispose();
        std.roughnessMap?.dispose();
        std.metalnessMap?.dispose();
        std.emissiveMap?.dispose();
        material.dispose();
      }
    }
  });
}

function applyLodbodMaterialFinish(root: THREE.Object3D): void {
  root.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    child.castShadow = true;
    child.receiveShadow = true;

    const materials = Array.isArray(child.material) ? child.material : [child.material];
    const cloned = materials.map((mat) => {
      if (!(mat instanceof THREE.MeshStandardMaterial)) return mat;
      const next = mat.clone();
      const name = (next.name || '').toLowerCase();

      if (name.includes('paintgreen') || name.includes('paintred') || name.includes('paintblue')) {
        next.color.set('#EA5A29');
        next.metalness = 0.35;
        next.roughness = 0.28;
      } else if (name.includes('paintwhite')) {
        next.color.set('#EEF2F6');
        next.metalness = 0.16;
        next.roughness = 0.34;
      } else if (name.includes('window')) {
        next.color.set('#161B24');
        next.metalness = 0.85;
        next.roughness = 0.12;
      } else if (name.includes('lightfront')) {
        next.color.set('#FFE4B5');
        next.emissive.set('#FFE4B5');
        next.emissiveIntensity = 1.1;
      } else if (name.includes('lightback')) {
        next.color.set('#EF4444');
        next.emissive.set('#EF4444');
        next.emissiveIntensity = 0.9;
      } else if (name.includes('cartire')) {
        next.color.set('#15171C');
        next.metalness = 0.08;
        next.roughness = 0.86;
      } else if (name.includes('plastic')) {
        next.color.set('#22262F');
        next.metalness = 0.15;
        next.roughness = 0.65;
      }
      return next;
    });

    child.material = Array.isArray(child.material) ? cloned : cloned[0];
  });
}

function buildShippingContainer(colorHex: string, accentHex: string, width: number, height: number, depth: number): THREE.Group {
  const group = new THREE.Group();
  const bodyGeo = new THREE.BoxGeometry(width, height, depth);
  const bodyMat = new THREE.MeshStandardMaterial({
    color: colorHex,
    metalness: 0.42,
    roughness: 0.48,
  });
  const body = new THREE.Mesh(bodyGeo, bodyMat);
  body.position.y = height / 2;
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);

  const ribCount = Math.max(4, Math.floor(width / 0.16));
  const ribGeo = new THREE.BoxGeometry(0.025, height * 0.84, depth + 0.02);
  const ribMat = new THREE.MeshStandardMaterial({
    color: accentHex,
    metalness: 0.35,
    roughness: 0.42,
  });
  for (let i = 0; i < ribCount; i += 1) {
    const t = ribCount === 1 ? 0 : i / (ribCount - 1) - 0.5;
    const rib = new THREE.Mesh(ribGeo, ribMat);
    rib.position.set(t * (width * 0.82), height / 2, 0);
    rib.castShadow = true;
    group.add(rib);
  }

  return group;
}

function buildFreightPropsGroup(): THREE.Group {
  const props = new THREE.Group();

  // Back-left matte charcoal container with Lodbod orange ribs
  const darkContainer = buildShippingContainer('#1C1F28', '#EA5A29', 1.45, 0.72, 0.68);
  darkContainer.position.set(-1.15, 0, -1.18);
  darkContainer.rotation.y = 0.24;
  props.add(darkContainer);

  // Stacked Lodbod orange container resting above & offset
  const orangeContainer = buildShippingContainer('#EA5A29', '#CE4522', 0.92, 0.48, 0.54);
  orangeContainer.position.set(-1.32, 0.72, -1.2);
  orangeContainer.rotation.y = 0.24;
  props.add(orangeContainer);

  // Pallet + stacked freight crates on right rear
  const pallet = new THREE.Mesh(
    new THREE.BoxGeometry(0.76, 0.07, 0.56),
    new THREE.MeshStandardMaterial({ color: '#47362A', roughness: 0.88, metalness: 0.04 }),
  );
  pallet.position.set(1.25, 0.035, -1.02);
  pallet.rotation.y = -0.2;
  pallet.castShadow = true;
  pallet.receiveShadow = true;
  props.add(pallet);

  const crateMatA = new THREE.MeshStandardMaterial({ color: '#272C37', roughness: 0.62, metalness: 0.25 });
  const crateMatB = new THREE.MeshStandardMaterial({ color: '#D96B43', roughness: 0.55, metalness: 0.2 });

  const crateOne = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.34, 0.34), crateMatA);
  crateOne.position.set(1.12, 0.24, -1.0);
  crateOne.rotation.y = -0.18;
  crateOne.castShadow = true;
  props.add(crateOne);

  const crateTwo = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.26, 0.28), crateMatB);
  crateTwo.position.set(1.42, 0.2, -1.08);
  crateTwo.rotation.y = -0.05;
  crateTwo.castShadow = true;
  props.add(crateTwo);

  const crateTop = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.22, 0.24), crateMatA);
  crateTop.position.set(1.15, 0.52, -1.02);
  crateTop.rotation.y = 0.14;
  crateTop.castShadow = true;
  props.add(crateTop);

  return props;
}

export function Platform3DFreightScene({ className }: { className?: string }) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [selectedId, setSelectedId] = useState<FleetModelId>('freight');
  const [isLoadingModel, setIsLoadingModel] = useState(true);
  const [hasFallbackError, setHasFallbackError] = useState(false);
  const activeModel = FLEET_MODELS.find((entry) => entry.id === selectedId) ?? FLEET_MODELS[0];

  const handleSelectModel = (nextId: FleetModelId) => {
    if (nextId === selectedId) return;
    setIsLoadingModel(true);
    setHasFallbackError(false);
    setSelectedId(nextId);
  };

  useEffect(() => {
    const mount = containerRef.current;
    if (!mount) return;

    let disposed = false;
    let rafId = 0;
    let resizeObserver: ResizeObserver | null = null;
    let renderer: THREE.WebGLRenderer | null = null;
    let controls: OrbitControls | null = null;
    let loadedTruckGroup: THREE.Group | null = null;

    const prefersReducedMotion = typeof window !== 'undefined'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const scene = new THREE.Scene();

    const initialWidth = Math.max(mount.clientWidth || 420, 260);
    const initialHeight = Math.max(mount.clientHeight || 290, 220);

    const camera = new THREE.PerspectiveCamera(34, initialWidth / initialHeight, 0.1, 100);
    camera.position.set(4.1, 2.25, 4.4);

    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      queueMicrotask(() => {
        if (!disposed) {
          setHasFallbackError(true);
          setIsLoadingModel(false);
        }
      });
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(initialWidth, initialHeight);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    mount.innerHTML = '';
    mount.appendChild(renderer.domElement);

    // 3-point Lodbod studio lighting
    const hemiLight = new THREE.HemisphereLight('#E2E8F0', '#181A20', 0.9);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight('#FFFFFF', 2.2);
    keyLight.position.set(5, 7, 4.5);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 20;
    keyLight.shadow.bias = -0.0005;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight('#EA5A29', 2.6);
    rimLight.position.set(-4.5, 3.2, -3.5);
    scene.add(rimLight);

    const fillLight = new THREE.PointLight('#F78254', 0.7, 14);
    fillLight.position.set(2.5, 1.4, 3.2);
    scene.add(fillLight);

    // Sleek obsidian turntable stage + Lodbod orange accent ring
    const turntableGroup = new THREE.Group();
    const deck = new THREE.Mesh(
      new THREE.CylinderGeometry(2.38, 2.55, 0.14, 64),
      new THREE.MeshStandardMaterial({
        color: '#14161C',
        metalness: 0.55,
        roughness: 0.42,
      }),
    );
    deck.position.y = -0.075;
    deck.receiveShadow = true;
    turntableGroup.add(deck);

    const accentRing = new THREE.Mesh(
      new THREE.RingGeometry(2.18, 2.24, 72),
      new THREE.MeshBasicMaterial({
        color: '#EA5A29',
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
      }),
    );
    accentRing.rotation.x = -Math.PI / 2;
    accentRing.position.y = 0.004;
    turntableGroup.add(accentRing);

    const outerGlowRing = new THREE.Mesh(
      new THREE.RingGeometry(2.26, 2.48, 72),
      new THREE.MeshBasicMaterial({
        color: '#EA5A29',
        transparent: true,
        opacity: 0.16,
        side: THREE.DoubleSide,
      }),
    );
    outerGlowRing.rotation.x = -Math.PI / 2;
    outerGlowRing.position.y = 0.002;
    turntableGroup.add(outerGlowRing);

    const shadowCatcher = new THREE.Mesh(
      new THREE.CircleGeometry(2.22, 64),
      new THREE.ShadowMaterial({ opacity: 0.42 }),
    );
    shadowCatcher.rotation.x = -Math.PI / 2;
    shadowCatcher.position.y = 0.003;
    shadowCatcher.receiveShadow = true;
    turntableGroup.add(shadowCatcher);

    // Freight containers & cargo crate props
    const freightProps = buildFreightPropsGroup();
    turntableGroup.add(freightProps);
    scene.add(turntableGroup);

    controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.enableZoom = false;
    controls.enablePan = false;
    controls.autoRotate = !prefersReducedMotion;
    controls.autoRotateSpeed = 1.15;
    controls.minPolarAngle = Math.PI / 4;
    controls.maxPolarAngle = Math.PI / 2.15;
    controls.target.set(0, 0.55, 0);
    controls.update();

    const loader = new GLTFLoader();
    loader.load(
      activeModel.url,
      (gltf) => {
        if (disposed) {
          disposeObject3D(gltf.scene);
          return;
        }
        const wrapper = new THREE.Group();
        const truck = gltf.scene;
        applyLodbodMaterialFinish(truck);

        const box = new THREE.Box3().setFromObject(truck);
        const size = new THREE.Vector3();
        const center = new THREE.Vector3();
        box.getSize(size);
        box.getCenter(center);

        const maxDim = Math.max(size.x, size.y, size.z, 0.001);
        const targetSize = 2.85;
        const scale = targetSize / maxDim;
        truck.scale.setScalar(scale);

        truck.position.set(
          -center.x * scale,
          -box.min.y * scale,
          -center.z * scale,
        );

        wrapper.add(truck);
        wrapper.position.set(0.22, 0.005, 0.32);
        wrapper.rotation.y = Math.PI / 4;
        loadedTruckGroup = wrapper;
        turntableGroup.add(wrapper);
        setIsLoadingModel(false);
      },
      undefined,
      () => {
        if (!disposed) {
          setHasFallbackError(true);
          setIsLoadingModel(false);
        }
      },
    );

    resizeObserver = new ResizeObserver((entries) => {
      if (disposed || !renderer) return;
      const rect = entries[0]?.contentRect;
      const nextWidth = Math.max(rect?.width ?? mount.clientWidth, 220);
      const nextHeight = Math.max(rect?.height ?? mount.clientHeight, 200);
      camera.aspect = nextWidth / nextHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(nextWidth, nextHeight);
    });
    resizeObserver.observe(mount);

    const clock = new THREE.Clock();
    const animate = () => {
      if (disposed || !renderer) return;
      rafId = window.requestAnimationFrame(animate);
      const elapsed = clock.getElapsedTime();
      if (loadedTruckGroup && !prefersReducedMotion) {
        loadedTruckGroup.position.y = 0.005 + Math.sin(elapsed * 2.1) * 0.018;
      }
      controls?.update();
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      disposed = true;
      window.cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
      controls?.dispose();
      if (loadedTruckGroup) {
        turntableGroup.remove(loadedTruckGroup);
        disposeObject3D(loadedTruckGroup);
        loadedTruckGroup = null;
      }
      disposeObject3D(turntableGroup);
      scene.clear();
      renderer?.dispose();
      if (renderer?.domElement.parentNode === mount) {
        mount.removeChild(renderer.domElement);
      }
    };
  }, [activeModel.url]);

  if (hasFallbackError) {
    return (
      <div className={cn('space-y-3', className)}>
        <PlatformTruckArtScene variant="banner" />
      </div>
    );
  }

  return (
    <div className={cn('relative flex flex-col items-center', className)}>
      <div className="relative h-[260px] w-full sm:h-[300px]">
        <div
          ref={containerRef}
          className="h-full w-full cursor-grab active:cursor-grabbing"
          aria-label={`Interactive 3D ${activeModel.label} showcase`}
        />
        {isLoadingModel ? (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div className="rounded-xl border border-white/10 bg-[#0B0C10]/80 px-4 py-2.5 backdrop-blur-md">
              <LoadingSpinner
                size="sm"
                label="Loading 3D fleet..."
                className="text-neutral-200 [&_.text-foreground]:text-white"
              />
            </div>
          </div>
        ) : null}
        <span className="pointer-events-none absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-full border border-white/10 bg-black/45 px-2.5 py-0.5 text-[10px] font-medium text-neutral-300 backdrop-blur-md">
          <RotateCw className="h-2.5 w-2.5 text-[#EA5A29]" aria-hidden="true" />
          Drag to orbit 3D
        </span>
      </div>

      <div
        role="tablist"
        aria-label="Select 3D fleet model"
        className="mt-2 inline-flex flex-wrap items-center justify-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] p-1 backdrop-blur-md"
      >
        {FLEET_MODELS.map((model) => {
          const isActive = model.id === selectedId;
          return (
            <button
              key={model.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => handleSelectModel(model.id)}
              className={cn(
                'rounded-full px-3 py-1 text-[11px] font-medium transition-all',
                isActive
                  ? 'bg-[#EA5A29] text-white shadow-[0_6px_16px_-4px_rgba(234,90,41,0.55)]'
                  : 'text-neutral-300 hover:bg-white/10 hover:text-white',
              )}
            >
              {model.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
