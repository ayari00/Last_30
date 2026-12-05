import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import type { AssistantMood } from '../types/api';

interface AvatarCanvas3DProps {
  mood: AssistantMood;
  speaking: boolean;
  thinking: boolean;
  compact?: boolean;
}

const MOOD_HEX: Record<AssistantMood, number> = {
  calm: 0x148a83,
  analytical: 0x2463a6,
  caution: 0xd97706,
  critical: 0xdc2626,
};

export function AvatarCanvas3D({
  mood,
  speaking,
  thinking,
  compact = false,
}: AvatarCanvas3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const stateRef = useRef({ mood, speaking, thinking });
  const burstRef = useRef(0);

  useEffect(() => {
    stateRef.current = { mood, speaking, thinking };
  }, [mood, speaking, thinking]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const width = container.clientWidth || (compact ? 64 : 260);
    const height = container.clientHeight || (compact ? 64 : 176);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch {
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 100);
    camera.position.set(0, 0.05, 4.45);

    const ambientLight = new THREE.AmbientLight(0xffffff, 0.95);
    scene.add(ambientLight);

    const keyLight = new THREE.DirectionalLight(0xbae6fd, 1.6);
    keyLight.position.set(2.5, 3.2, 4);
    scene.add(keyLight);

    const rimLight = new THREE.PointLight(MOOD_HEX[mood], 2.8, 12);
    rimLight.position.set(-2.2, -1.0, 2.6);
    scene.add(rimLight);

    // Main floating avatar group
    const avatarGroup = new THREE.Group();
    scene.add(avatarGroup);

    // Inner glowing crystalline neural core
    const coreGeo = new THREE.OctahedronGeometry(0.46, 0);
    const coreMat = new THREE.MeshBasicMaterial({
      color: MOOD_HEX[mood],
      wireframe: true,
      transparent: true,
      opacity: 0.72,
    });
    const coreMesh = new THREE.Mesh(coreGeo, coreMat);
    avatarGroup.add(coreMesh);

    // Outer translucent holographic head shell
    const shellGeo = new THREE.IcosahedronGeometry(0.95, 2);
    const shellMat = new THREE.MeshStandardMaterial({
      color: 0x102136,
      emissive: MOOD_HEX[mood],
      emissiveIntensity: 0.36,
      roughness: 0.22,
      metalness: 0.78,
      transparent: true,
      opacity: 0.84,
    });
    const shellMesh = new THREE.Mesh(shellGeo, shellMat);
    avatarGroup.add(shellMesh);

    const wireGeo = new THREE.IcosahedronGeometry(1.03, 1);
    const wireMat = new THREE.MeshBasicMaterial({
      color: MOOD_HEX[mood],
      wireframe: true,
      transparent: true,
      opacity: 0.34,
    });
    const wireMesh = new THREE.Mesh(wireGeo, wireMat);
    avatarGroup.add(wireMesh);

    // Visor faceplate
    const visorGeo = new THREE.SphereGeometry(
      0.77,
      24,
      16,
      -Math.PI / 2.5,
      Math.PI / 1.25,
      Math.PI / 3,
      Math.PI / 3,
    );
    const visorMat = new THREE.MeshStandardMaterial({
      color: 0x07101d,
      roughness: 0.12,
      metalness: 0.92,
    });
    const visorMesh = new THREE.Mesh(visorGeo, visorMat);
    visorMesh.position.z = 0.28;
    avatarGroup.add(visorMesh);

    // Expressive glowing eyes
    const eyeGeo = new THREE.CapsuleGeometry(0.085, 0.11, 6, 12);
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0xe0f2fe });
    const leftEye = new THREE.Mesh(eyeGeo, eyeMat);
    leftEye.position.set(-0.27, 0.14, 0.97);
    const rightEye = new THREE.Mesh(eyeGeo, eyeMat);
    rightEye.position.set(0.27, 0.14, 0.97);
    avatarGroup.add(leftEye, rightEye);

    // 5-bar voice equalizer inside visor
    const eqBars: THREE.Mesh[] = [];
    const barGeo = new THREE.BoxGeometry(0.06, 0.18, 0.06);
    const barMat = new THREE.MeshBasicMaterial({ color: MOOD_HEX[mood] });
    for (let i = 0; i < 5; i += 1) {
      const bar = new THREE.Mesh(barGeo, barMat);
      bar.position.set((i - 2) * 0.11, -0.22, 0.98);
      avatarGroup.add(bar);
      eqBars.push(bar);
    }

    // Orbiting neural gyroscope rings + satellite nodes
    const ring1Group = new THREE.Group();
    ring1Group.rotation.x = Math.PI / 2.55;
    scene.add(ring1Group);

    const ring1Geo = new THREE.TorusGeometry(1.38, 0.024, 12, 72);
    const ring1Mat = new THREE.MeshBasicMaterial({
      color: MOOD_HEX[mood],
      transparent: true,
      opacity: 0.7,
    });
    const ring1 = new THREE.Mesh(ring1Geo, ring1Mat);
    ring1Group.add(ring1);

    const satGeo = new THREE.SphereGeometry(0.075, 12, 12);
    const satMat = new THREE.MeshBasicMaterial({ color: 0x7dd3fc });
    const sat1 = new THREE.Mesh(satGeo, satMat);
    sat1.position.set(1.38, 0, 0);
    const sat2 = new THREE.Mesh(satGeo, satMat);
    sat2.position.set(-1.38, 0, 0);
    ring1Group.add(sat1, sat2);

    const ring2Group = new THREE.Group();
    ring2Group.rotation.y = Math.PI / 3;
    ring2Group.rotation.x = -Math.PI / 4;
    scene.add(ring2Group);

    const ring2Geo = new THREE.TorusGeometry(1.56, 0.018, 12, 72);
    const ring2Mat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.45,
    });
    const ring2 = new THREE.Mesh(ring2Geo, ring2Mat);
    ring2Group.add(ring2);

    const sat3 = new THREE.Mesh(satGeo, satMat);
    sat3.position.set(0, 1.56, 0);
    ring2Group.add(sat3);

    // Hologram scanner pedestal ring underneath
    const baseGeo = new THREE.RingGeometry(0.92, 1.08, 48);
    const baseMat = new THREE.MeshBasicMaterial({
      color: MOOD_HEX[mood],
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.32,
    });
    const baseRing = new THREE.Mesh(baseGeo, baseMat);
    baseRing.rotation.x = Math.PI / 2;
    baseRing.position.y = -1.32;
    scene.add(baseRing);

    // Floating holographic particle cloud
    const particleCount = compact ? 28 : 68;
    const positions = new Float32Array(particleCount * 3);
    for (let i = 0; i < particleCount; i += 1) {
      const angle = (i / particleCount) * Math.PI * 2;
      const radius = 1.65 + (i % 5) * 0.18;
      positions[i * 3] = Math.cos(angle) * radius;
      positions[i * 3 + 1] = ((i % 7) - 3) * 0.34;
      positions[i * 3 + 2] = Math.sin(angle) * radius;
    }
    const particleGeo = new THREE.BufferGeometry();
    particleGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const particleMat = new THREE.PointsMaterial({
      color: 0xbae6fd,
      size: compact ? 0.065 : 0.045,
      transparent: true,
      opacity: 0.8,
    });
    const particles = new THREE.Points(particleGeo, particleMat);
    scene.add(particles);

    const pointer = { x: 0, y: 0 };
    const handlePointerMove = (e: PointerEvent) => {
      const rect = container.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -(((e.clientY - rect.top) / rect.height) * 2 - 1);
    };
    window.addEventListener('pointermove', handlePointerMove);

    let frameId = 0;
    const clock = new THREE.Clock();
    const targetColor = new THREE.Color(MOOD_HEX[mood]);

    const animate = () => {
      frameId = window.requestAnimationFrame(animate);
      const t = clock.getElapsedTime();
      const { mood: activeMood, speaking: isSpeaking, thinking: isThinking } = stateRef.current;

      targetColor.setHex(MOOD_HEX[activeMood]);
      shellMat.emissive.lerp(targetColor, 0.08);
      coreMat.color.lerp(targetColor, 0.08);
      wireMat.color.lerp(targetColor, 0.08);
      barMat.color.lerp(targetColor, 0.08);
      ring1Mat.color.lerp(targetColor, 0.08);
      baseMat.color.lerp(targetColor, 0.08);
      rimLight.color.lerp(targetColor, 0.08);

      // Decay interactive click spin boost
      burstRef.current *= 0.92;

      // Floating breath + lively speaking nod
      const speakNod = isSpeaking ? Math.sin(t * 9) * 0.055 : 0;
      avatarGroup.position.y = Math.sin(t * 2.1) * 0.07 + (isSpeaking ? Math.abs(Math.sin(t * 5)) * 0.04 : 0);
      const targetRotY = pointer.x * 0.28 + Math.sin(t * 0.7) * 0.07 + burstRef.current;
      const targetRotX = -pointer.y * 0.16 + speakNod + (isThinking ? -0.08 : 0);
      avatarGroup.rotation.y += (targetRotY - avatarGroup.rotation.y) * 0.08;
      avatarGroup.rotation.x += (targetRotX - avatarGroup.rotation.x) * 0.08;

      coreMesh.rotation.y = -t * 1.4;
      coreMesh.rotation.x = t * 0.8;
      const coreScale = isSpeaking ? 1.08 + Math.sin(t * 12) * 0.08 : isThinking ? 1.12 : 1.0;
      coreMesh.scale.setScalar(coreScale);

      // Natural blinking
      const blinkCycle = t % 3.8;
      const eyeScaleY = blinkCycle > 3.65 ? 0.12 : 1.0;
      leftEye.scale.y = eyeScaleY;
      rightEye.scale.y = eyeScaleY;

      // Voice-reactive 3D equalizer
      eqBars.forEach((bar, idx) => {
        if (isSpeaking) {
          bar.scale.y = 0.55 + Math.abs(Math.sin(t * 15 + idx * 1.15)) * 1.55;
        } else if (isThinking) {
          bar.scale.y = 0.4 + Math.abs(Math.sin(t * 6.5 + idx * 0.8)) * 0.7;
        } else {
          bar.scale.y += (0.28 - bar.scale.y) * 0.15;
        }
      });

      const spinSpeed = isSpeaking ? 2.0 : isThinking ? 2.7 : 0.65;
      ring1Group.rotation.z += 0.013 * spinSpeed;
      ring2Group.rotation.z -= 0.01 * spinSpeed;
      ring2Group.rotation.y += 0.006 * spinSpeed;
      particles.rotation.y = t * 0.22;
      baseRing.scale.setScalar(1 + Math.sin(t * (isSpeaking ? 7 : 2.2)) * 0.06);

      renderer.render(scene, camera);
    };

    animate();

    return () => {
      window.cancelAnimationFrame(frameId);
      window.removeEventListener('pointermove', handlePointerMove);
      coreGeo.dispose();
      coreMat.dispose();
      shellGeo.dispose();
      shellMat.dispose();
      wireGeo.dispose();
      wireMat.dispose();
      visorGeo.dispose();
      visorMat.dispose();
      eyeGeo.dispose();
      eyeMat.dispose();
      barGeo.dispose();
      barMat.dispose();
      ring1Geo.dispose();
      ring1Mat.dispose();
      ring2Geo.dispose();
      ring2Mat.dispose();
      satGeo.dispose();
      satMat.dispose();
      baseGeo.dispose();
      baseMat.dispose();
      particleGeo.dispose();
      particleMat.dispose();
      renderer.dispose();
      container.innerHTML = '';
    };
  }, [compact, mood]);

  return (
    <div
      ref={mountRef}
      onClick={() => {
        burstRef.current += Math.PI * 2;
      }}
      className={`w-full h-full flex items-center justify-center select-none cursor-pointer ${
        compact ? 'min-h-14 min-w-14' : 'min-h-44'
      }`}
      aria-label="3D AI Assistant Avatar"
      title={compact ? undefined : 'Click avatar for holographic pulse'}
    />
  );
}
