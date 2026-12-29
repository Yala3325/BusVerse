import { OrbitControls } from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Crosshair, Eye, Layers, Map as MapIcon, RotateCcw } from 'lucide-react';
import { type ComponentRef, useEffect, useMemo, useRef, useState } from 'react';
import { Vector3 } from 'three';
import type { Language, RouteDetail, ThemeMode, VehicleObservation } from '@/types/transit';
import {
  isWebGLAvailable,
  projectVehiclesTo3D,
  type ProjectedBus3D,
  type ProjectedRoadSegment3D,
  type ProjectedStop3D,
} from '@/utils/geo3d';
import { getCategoryLabel, t } from '@/utils/i18n';
import { EmptyState } from './StateViews';

interface Bus3DExplorerProps {
  language: Language;
  theme: ThemeMode;
  vehicles: VehicleObservation[];
  selectedVehicleId: string | null;
  routeOverlay: RouteDetail | null;
  onSelectVehicle: (vehicleId: string) => void;
  onFallbackTo2D: (reason?: string) => void;
}

/**
 * Monitors rendered FPS and triggers graceful fallback to 2D MapLibre on low-end devices.
 */
function FpsWatchdog({ onLowFps }: { onLowFps: () => void }) {
  const framesRef = useRef(0);
  const lastCheckRef = useRef(performance.now());
  const lowWindowsRef = useRef(0);

  useFrame(() => {
    framesRef.current += 1;
    const now = performance.now();
    const elapsed = now - lastCheckRef.current;
    if (elapsed >= 1200) {
      const fps = (framesRef.current * 1000) / elapsed;
      framesRef.current = 0;
      lastCheckRef.current = now;
      if (fps < 16) {
        lowWindowsRef.current += 1;
        if (lowWindowsRef.current >= 3) {
          onLowFps();
        }
      } else {
        lowWindowsRef.current = 0;
      }
    }
  });

  return null;
}

/**
 * Third-person chase camera aligned behind the focused bus heading when Follow is active,
 * updating by position deltas so users can orbit/zoom freely without camera fight.
 */
function FollowCameraSync({
  controlsRef,
  targetItem,
  followEnabled,
  resetSignal,
}: {
  controlsRef: React.RefObject<ComponentRef<typeof OrbitControls> | null>;
  targetItem: ProjectedBus3D | null;
  followEnabled: boolean;
  resetSignal: number;
}) {
  const { camera } = useThree();
  const prevTargetRef = useRef<{ id: string; x: number; z: number } | null>(null);

  const placeThirdPerson = (item: ProjectedBus3D) => {
    if (!controlsRef.current) return;
    // Place camera behind the bus (+Z in bus local space rotated by yawRad).
    const behindDist = 16;
    const height = 8.5;
    const offsetX = Math.sin(item.yawRad) * behindDist;
    const offsetZ = Math.cos(item.yawRad) * behindDist;

    controlsRef.current.target.set(item.x, 1.0, item.z);
    camera.position.set(item.x + offsetX, height, item.z + offsetZ);
    controlsRef.current.update();
  };

  useEffect(() => {
    if (!targetItem) return;
    placeThirdPerson(targetItem);
    prevTargetRef.current = { id: targetItem.vehicle.vehicleId, x: targetItem.x, z: targetItem.z };
  }, [resetSignal]);

  useEffect(() => {
    if (!followEnabled || !targetItem || !controlsRef.current) return;
    const prev = prevTargetRef.current;
    if (!prev || prev.id !== targetItem.vehicle.vehicleId) {
      placeThirdPerson(targetItem);
    } else {
      const dx = targetItem.x - prev.x;
      const dz = targetItem.z - prev.z;
      if (Math.abs(dx) > 0.001 || Math.abs(dz) > 0.001) {
        const deltaVec = new Vector3(dx, 0, dz);
        controlsRef.current.target.add(deltaVec);
        camera.position.add(deltaVec);
        controlsRef.current.update();
      }
    }
    prevTargetRef.current = { id: targetItem.vehicle.vehicleId, x: targetItem.x, z: targetItem.z };
  }, [followEnabled, targetItem?.vehicle.vehicleId, targetItem?.x, targetItem?.z]);

  return null;
}

/**
 * Original low-poly BusVerse coach mesh (~220 triangles per bus) with directional lights.
 */
function BusModel({
  item,
  isSelected,
  onSelect,
}: {
  item: ProjectedBus3D;
  isSelected: boolean;
  onSelect: () => void;
}) {
  return (
    <group
      position={[item.x, 0, item.z]}
      rotation={[0, item.yawRad, 0]}
      onClick={(e) => {
        e.stopPropagation();
        onSelect();
      }}
    >
      <mesh position={[0, 1.15, 0]}>
        <boxGeometry args={[1.9, 1.7, 5.2]} />
        <meshStandardMaterial color={item.bodyColor} roughness={0.45} metalness={0.2} />
      </mesh>
      <mesh position={[0, 1.4, -2.58]}>
        <boxGeometry args={[1.68, 0.78, 0.08]} />
        <meshStandardMaterial color="#0F172A" roughness={0.15} metalness={0.5} />
      </mesh>
      <mesh position={[-0.65, 0.68, -2.62]}>
        <boxGeometry args={[0.32, 0.16, 0.05]} />
        <meshBasicMaterial color="#FEF08A" />
      </mesh>
      <mesh position={[0.65, 0.68, -2.62]}>
        <boxGeometry args={[0.32, 0.16, 0.05]} />
        <meshBasicMaterial color="#FEF08A" />
      </mesh>
      <mesh position={[-0.65, 0.72, 2.62]}>
        <boxGeometry args={[0.3, 0.16, 0.05]} />
        <meshBasicMaterial color="#EF4444" />
      </mesh>
      <mesh position={[0.65, 0.72, 2.62]}>
        <boxGeometry args={[0.3, 0.16, 0.05]} />
        <meshBasicMaterial color="#EF4444" />
      </mesh>
      {item.vehicle.ac && (
        <mesh position={[0, 2.1, -0.3]}>
          <boxGeometry args={[1.2, 0.24, 2.3]} />
          <meshStandardMaterial color="#E2E8F0" roughness={0.5} />
        </mesh>
      )}
      <mesh position={[0, 2.18, 1.7]}>
        <sphereGeometry args={[0.2, 12, 12]} />
        <meshStandardMaterial
          color={item.beaconColor}
          emissive={item.beaconColor}
          emissiveIntensity={0.9}
        />
      </mesh>
      {[
        [-0.9, 0.35, -1.6],
        [0.9, 0.35, -1.6],
        [-0.9, 0.35, 1.6],
        [0.9, 0.35, 1.6],
      ].map(([wx, wy, wz], idx) => (
        <mesh key={idx} position={[wx, wy, wz]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.35, 0.35, 0.26, 12]} />
          <meshStandardMaterial color="#1E293B" roughness={0.8} />
        </mesh>
      ))}
      {isSelected && (
        <mesh position={[0, 0.05, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[2.9, 3.4, 32]} />
          <meshBasicMaterial color="#38BDF8" />
        </mesh>
      )}
    </group>
  );
}

/**
 * Lightweight illustrative roadside buildings & stop shelters around corridor stops.
 */
function CorridorScenery({
  roadSegments,
  stops3D,
  theme,
}: {
  roadSegments: ProjectedRoadSegment3D[];
  stops3D: ProjectedStop3D[];
  theme: ThemeMode;
}) {
  const buildingColor = theme === 'dark' ? '#17283B' : '#94A3B8';
  return (
    <group>
      {roadSegments.map((seg, idx) => (
        <group key={idx} position={[seg.midX, 0.02, seg.midZ]} rotation={[0, seg.yawRad, 0]}>
          <mesh rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[7.5, seg.length]} />
            <meshStandardMaterial color="#1E293B" roughness={0.85} />
          </mesh>
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.01, 0]}>
            <planeGeometry args={[0.25, seg.length]} />
            <meshBasicMaterial color="#38BDF8" />
          </mesh>
        </group>
      ))}

      {stops3D.slice(0, 18).map((stop, idx) => {
        const side = idx % 2 === 0 ? 7.5 : -7.5;
        const height = 4 + (idx % 4) * 2.2;
        return (
          <group key={stop.stopId} position={[stop.x, 0, stop.z]}>
            {/* Bus Stop Pylon */}
            <mesh position={[0, 1.8, 0]}>
              <cylinderGeometry args={[0.22, 0.22, 3.6, 8]} />
              <meshStandardMaterial color="#38BDF8" emissive="#38BDF8" emissiveIntensity={0.35} />
            </mesh>
            {/* Illustrative nearby building block */}
            <mesh position={[side, height / 2, (idx % 3) - 1]}>
              <boxGeometry args={[4.5, height, 4.5]} />
              <meshStandardMaterial color={buildingColor} roughness={0.85} />
            </mesh>
          </group>
        );
      })}
    </group>
  );
}

/**
 * Lazy-loaded illustrative 3D Bus Explorer synchronized to real GPS coordinates, bearing,
 * and verified route geometry with third-person follow camera and mobile 2D fallback.
 */
export default function Bus3DExplorer({
  language,
  theme,
  vehicles,
  selectedVehicleId,
  routeOverlay,
  onSelectVehicle,
  onFallbackTo2D,
}: Bus3DExplorerProps) {
  const [followCam, setFollowCam] = useState(true);
  const [resetSignal, setResetSignal] = useState(0);
  const [lockedAnchorId, setLockedAnchorId] = useState<string | null>(selectedVehicleId);
  const controlsRef = useRef<ComponentRef<typeof OrbitControls> | null>(null);
  const isUnmountingRef = useRef(false);

  useEffect(() => {
    isUnmountingRef.current = false;
    if (!isWebGLAvailable()) {
      onFallbackTo2D(t(language, 'webglFallbackNotice'));
    }
    return () => {
      isUnmountingRef.current = true;
    };
  }, [language, onFallbackTo2D]);

  useEffect(() => {
    if (selectedVehicleId) {
      setLockedAnchorId(selectedVehicleId);
    }
  }, [selectedVehicleId]);

  const activeAnchorId = selectedVehicleId ?? lockedAnchorId;
  const { anchor, items, roadSegments, stops3D } = useMemo(
    () => projectVehiclesTo3D(vehicles, activeAnchorId, routeOverlay),
    [vehicles, activeAnchorId, routeOverlay],
  );

  useEffect(() => {
    if (!lockedAnchorId && anchor) {
      setLockedAnchorId(anchor.vehicleId);
    }
  }, [lockedAnchorId, anchor]);

  const focusedItem =
    items.find((item) => item.vehicle.vehicleId === activeAnchorId) ?? items[0] ?? null;

  if (!anchor || items.length === 0) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center bg-bv-bg p-6">
        <div className="max-w-sm space-y-3 text-center">
          <EmptyState
            title={t(language, 'illustrative3dBadge')}
            body={t(language, 'noLiveBuses3d')}
            icon={<Layers className="h-5 w-5" aria-hidden="true" />}
          />
          <button
            type="button"
            onClick={() => onFallbackTo2D()}
            className="inline-flex h-10 items-center gap-2 rounded-xl bg-bv-teal px-4 text-xs font-semibold text-[#08131E]"
          >
            <MapIcon className="h-4 w-4" aria-hidden="true" />
            <span>{t(language, 'switchTo2d')}</span>
          </button>
        </div>
      </div>
    );
  }

  const skyColor = theme === 'dark' ? '#08131E' : '#E2E8F0';
  const groundColor = theme === 'dark' ? '#0F1F2E' : '#CBD5E1';

  return (
    <div className="relative h-full w-full overflow-hidden bg-bv-bg">
      <Canvas
        dpr={[1, 1.5]}
        camera={{ position: [11, 9, 14], fov: 48, near: 0.2, far: 500 }}
        onCreated={({ gl }) => {
          gl.domElement.addEventListener('webglcontextlost', (event) => {
            event.preventDefault();
            if (!isUnmountingRef.current) {
              onFallbackTo2D(t(language, 'webglFallbackNotice'));
            }
          });
        }}
      >
        <color attach="background" args={[skyColor]} />
        <fog attach="fog" args={[skyColor, 45, 220]} />
        <ambientLight intensity={0.8} />
        <directionalLight position={[18, 28, 12]} intensity={1.15} />

        {/* Stylized illustrative terrain */}
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.02, 0]}>
          <planeGeometry args={[420, 420]} />
          <meshStandardMaterial color={groundColor} roughness={0.95} />
        </mesh>
        <gridHelper args={[360, 45, '#14B8A6', '#1E293B']} position={[0, 0.01, 0]} />

        {/* Road-aligned route geometry when available; fallback corridor aligned to bus heading */}
        {roadSegments.length > 0 ? (
          <CorridorScenery roadSegments={roadSegments} stops3D={stops3D} theme={theme} />
        ) : (
          <group rotation={[0, focusedItem ? focusedItem.yawRad : 0, 0]}>
            <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]}>
              <planeGeometry args={[9, 360]} />
              <meshStandardMaterial color="#1E293B" roughness={0.85} />
            </mesh>
            <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.03, 0]}>
              <planeGeometry args={[0.2, 360]} />
              <meshBasicMaterial color="#F59E0B" />
            </mesh>
          </group>
        )}

        {items.map((item) => (
          <BusModel
            key={item.vehicle.vehicleId}
            item={item}
            isSelected={item.vehicle.vehicleId === focusedItem?.vehicle.vehicleId}
            onSelect={() => {
              setLockedAnchorId(item.vehicle.vehicleId);
              onSelectVehicle(item.vehicle.vehicleId);
            }}
          />
        ))}

        <OrbitControls
          ref={controlsRef}
          enableDamping
          dampingFactor={0.08}
          maxPolarAngle={Math.PI / 2.1}
          minDistance={5}
          maxDistance={90}
        />
        <FollowCameraSync
          controlsRef={controlsRef}
          targetItem={focusedItem}
          followEnabled={followCam}
          resetSignal={resetSignal}
        />
        <FpsWatchdog onLowFps={() => onFallbackTo2D(t(language, 'webglFallbackNotice'))} />
      </Canvas>

      {/* Mandatory Illustrative 3D Environment & Motion Label + Live 3D HUD */}
      <div className="pointer-events-none absolute left-3 top-3 z-20 flex flex-col gap-2 max-w-[calc(100%-24px)]">
        <div className="inline-flex items-center gap-1.5 self-start rounded-xl border border-teal-500/40 bg-bv-surface px-3 py-1.5 text-[11px] font-semibold text-bv-teal shadow">
          <Eye className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate">{t(language, 'illustrative3dMotionBadge')}</span>
        </div>

        {focusedItem && (
          <div className="inline-flex flex-wrap items-center gap-2 self-start rounded-xl border border-bv-border bg-bv-surface px-3 py-1.5 text-[11px] text-bv-text shadow">
            <span className="font-bold text-bv-sky">
              {focusedItem.vehicle.registrationNumber ?? focusedItem.vehicle.vehicleId}
            </span>
            <span>·</span>
            <span>{getCategoryLabel(language, focusedItem.vehicle.busCategory)}</span>
            {focusedItem.vehicle.speedKmh !== null && (
              <>
                <span>·</span>
                <span className="font-semibold text-bv-teal">
                  {focusedItem.vehicle.speedKmh.toFixed(1)} km/h
                </span>
              </>
            )}
            <span>·</span>
            <span className="text-bv-muted">
              {items.length} {t(language, 'nearbyBuses3d')}
            </span>
          </div>
        )}
      </div>

      {/* 3D Camera & 2D Fallback Controls */}
      <div className="absolute bottom-[134px] lg:bottom-4 left-3 z-20 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setFollowCam((prev) => !prev)}
          aria-pressed={followCam}
          className={`inline-flex h-10 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold ${
            followCam
              ? 'border-bv-sky bg-sky-400/15 text-bv-sky'
              : 'border-bv-border bg-bv-surface text-bv-text'
          }`}
        >
          <Crosshair className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{followCam ? t(language, 'followCamera3d') : t(language, 'orbitCamera3d')}</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setFollowCam(true);
            setResetSignal((n) => n + 1);
          }}
          className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-bv-border bg-bv-surface px-3 text-xs font-semibold text-bv-text hover:border-bv-teal"
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{t(language, 'recenter3d')}</span>
        </button>

        <button
          type="button"
          onClick={() => onFallbackTo2D()}
          className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-bv-border bg-bv-surface px-3 text-xs font-semibold text-bv-text hover:border-bv-teal"
        >
          <MapIcon className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{t(language, 'switchTo2d')}</span>
        </button>
      </div>
    </div>
  );
}
