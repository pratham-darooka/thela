"use client";

import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";

/** Point the default camera at the middle of the cart. */
function CameraAim() {
  const camera = useThree((state) => state.camera);
  useLayoutEffect(() => {
    camera.lookAt(0, 0.55, 0);
    camera.updateProjectionMatrix();
  }, [camera]);
  return null;
}

const BAR_HEIGHTS = [0.8, 1.15, 1.5, 1.85, 2.2];
const BAR_SPACING = 0.68;
const BAR_RADIUS = 0.18;
const SLAB_RADIUS = 0.12;
const SLAB_LENGTH = 3.36;
const SLAB_Y = 0.05;
const SLAB_TOP = SLAB_Y + SLAB_RADIUS;
const WHEEL_X = 1.05;
const WHEEL_Y = -0.585;
const WHEEL_RADIUS = 0.42;
const WHEEL_TUBE = 0.095;

/** The Thela mark in three dimensions: five canopy bars, a paper slab, and two wheels. */
function CartModel() {
  const group = useRef<THREE.Group>(null);
  const bars = useMemo(
    () =>
      BAR_HEIGHTS.map((height, index) => ({
        x: (index - 2) * BAR_SPACING,
        y: SLAB_TOP + height / 2,
        length: height - BAR_RADIUS * 2,
      })),
    [],
  );

  useFrame((state, delta) => {
    const node = group.current;
    if (!node) return;
    const step = Math.min(delta, 0.05);
    const elapsed = state.clock.elapsedTime;
    const targetRotY = -0.42 + Math.sin(elapsed * 0.3) * 0.3;
    const targetRotX = 0.07 + Math.sin(elapsed * 0.22) * 0.03;
    const targetY = Math.sin(elapsed * 0.75) * 0.06;
    node.rotation.y = THREE.MathUtils.damp(node.rotation.y, targetRotY, 2.6, step);
    node.rotation.x = THREE.MathUtils.damp(node.rotation.x, targetRotX, 2.6, step);
    node.position.y = THREE.MathUtils.damp(node.position.y, targetY, 2.4, step);
  });

  return (
    <group ref={group} rotation={[-0.06, -0.42, 0]} scale={0.94}>
      {bars.map((bar, index) => (
        <mesh key={index} position={[bar.x, bar.y, 0]}>
          <capsuleGeometry args={[BAR_RADIUS, bar.length, 10, 28]} />
          <meshStandardMaterial color="#FFB43A" roughness={0.34} metalness={0.16} emissive="#FFB43A" emissiveIntensity={0.05} />
        </mesh>
      ))}

      <mesh position={[0, SLAB_Y, 0]} rotation={[0, 0, Math.PI / 2]}>
        <capsuleGeometry args={[SLAB_RADIUS, SLAB_LENGTH, 10, 28]} />
        <meshStandardMaterial color="#F6F3EC" roughness={0.46} metalness={0.06} />
      </mesh>

      {[-WHEEL_X, WHEEL_X].map((x) => (
        <group key={x} position={[x, WHEEL_Y, 0]}>
          <mesh>
            <torusGeometry args={[WHEEL_RADIUS, WHEEL_TUBE, 20, 64]} />
            <meshStandardMaterial color="#F6F3EC" roughness={0.46} metalness={0.06} />
          </mesh>
          <mesh>
            <sphereGeometry args={[0.105, 24, 24]} />
            <meshStandardMaterial color="#FFB43A" roughness={0.34} metalness={0.16} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/** Lazy WebGL canvas. It renders only while the hero is on screen. */
export function CartCanvas({ active }: { active: boolean }) {
  return (
    <Canvas
      camera={{ position: [0, 0.55, 7.6], fov: 30 }}
      dpr={[1, 1.6]}
      frameloop={active ? "always" : "never"}
      gl={{ antialias: true, alpha: true, powerPreference: "high-performance" }}
      style={{ pointerEvents: "none" }}
      fallback={null}
    >
      <CameraAim />
      <ambientLight intensity={0.55} />
      <directionalLight position={[4, 6, 6]} intensity={2.6} color="#fff1dd" />
      <directionalLight position={[-4, 2, 3]} intensity={1.5} color="#ffb43a" />
      <directionalLight position={[0, -3, 4]} intensity={0.35} color="#ffd9a0" />
      <CartModel />
    </Canvas>
  );
}
