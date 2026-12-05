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

  useEffect(() => {
    stateRef.current = { mood, speaking, thinking };
  }, [mood, speaking, thinking]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const width = container.clientWidth || (compact ? 64 : 260);
    const height = container.clientHeight || (compact ? 64 : 168);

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
    camera.position.set(0, 0.1, 4.3);

    const ambientLight = new THREE.AmbientLight(0xffffff, 0.9);
    scene.add(ambientLight);

    const keyLight = new THREE.DirectionalLight(0x93c5fd, 1.5);
    keyLight.position.set(2.5, 3, 4);
    scene.add(keyLight);

    const rimLight = new THREE.PointLight(MOOD_HEX[mood], 2.4, 12);
    rimLight.position.set(-2.2, -1.2, 2.5);
    scene.add(rimLight);

    // Main avatar group
    const avatarGroup = new THREE.Group();
    scene.add(avatarGroup);

    // Outer holographic wireframe head
    const shellGeo = new THREE.IcosahedronGeometry(0.95, 2);
    const shellMat = new THREE.MeshStandardMaterial({
      color: 0x14243a,
      emissive: MOOD_HEX[mood],
      emissiveIntensity: 0.35,
      roughness: 0.25,
      metalness: 0.75,
      transparent: true,
      opacity: 0.88,
    });
    const shellMesh = new THREE.Mesh(shellGeo, shellMat);
    avatarGroup.add(shellMesh);

    const wireGeo = new THREE.IcosahedronGeometry(1.01, 1);
    const wireMat = new THREE.MeshBasicMaterial({
      color: MOOD_HEX[mood],
      wireframe: true,
      transparent: true,
      opacity: 0.32,
    });
    const wireMesh = new THREE.Mesh(wireGeo, wireMat);
    avatarGroup.add(wireMesh);

    // Dark front visor
    const visorGeo = new THREE.SphereGeometry(0.76, 24, 16, -Math.PI / 2.6, Math.PI / 1.3, Math.PI / 3, Math.PI / 3);
    const visorMat = new THREE.MeshStandardMaterial({
      color: 0x091322,
      roughness: 0.15,
      metalness: 0.9,
    });
    const visorMesh = new THREE.Mesh(visorGeo, visorMat);
    visorMesh.position.z = 0.28;
    avatarGroup.add(visorMesh);

    // Expressive glowing eyes
    const eyeGeo = new THREE.CapsuleGeometry(0.085, 0.11, 6, 12);
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0xe0f2fe });
    const leftEye = new THREE.Mesh(eyeGeo, eyeMat);
    leftEye.position.set(-0.27, 0.14, 0.96);
    const rightEye = new THREE.Mesh(eyeGeo, eyeMat);
    rightEye.position.set(0.27, 0.14, 0.96);
    avatarGroup.add(leftEye, rightEye);

    // 5-bar voice equalizer inside visor mouth area
    const eqBars: THREE.Mesh[] = [];
    const barGeo = new THREE.BoxGeometry(0.06, 0.18, 0.06);
    const barMat = new THREE.MeshBasicMaterial({ color: MOOD_HEX[mood] });
    for (let i = 0; i < 5; i += 1) {
      const bar = new THREE.Mesh(barGeo, barMat);
      bar.position.set((i - 2) * 0.11, -0.22, 0.97);
      avatarGroup.add(bar);
      eqBars.push(bar);
    }

    // Dual orbiting gyroscope neural rings
    const ring1Geo = new THREE.TorusGeometry(1.38, 0.024, 12, 72);
    const ring1Mat = new THREE.MeshBasicMaterial({
      color: MOOD_HEX[mood],
      transparent: true,
      opacity: 0.65,
    });
    const ring1 = new THREE.Mesh(ring1Geo, ring1Mat);
    ring1.rotation.x = Math.PI / 2.6;
    scene.add(ring1);

    const ring2Geo = new THREE.TorusGeometry(1.56, 0.018, 12, 72);
    const ring2Mat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.45,
    });
    const ring2 = new THREE.Mesh(ring2Geo, ring2Mat);
    ring2.rotation.y = Math.PI / 3;
    ring2.rotation.x = -Math.PI / 4;
    scene.add(ring2);

    // Floating particle cloud
    const particleCount = compact ? 24 : 56;
    const positions = new Float32Array(particleCount * 3);
    for (let i = 0; i < particleCount; i += 1) {
      const angle = (i / particleCount) * Math.PI * 2;
      const radius = 1.65 + (i % 5) * 0.18;
      positions[i * 3] = Math.cos(angle) * radius;
      positions[i * 3 + 1] = ((i % 7) - 3) * 0.35;
      positions[i * 3 + 2] = Math.sin(angle) * radius;
    }
    const particleGeo = new THREE.BufferGeometry();
    particleGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const particleMat = new THREE.PointsMaterial({
      color: 0x7dd3fc,
      size: compact ? 0.065 : 0.045,
      transparent: true,
      opacity: 0.75,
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
      wireMat.color.lerp(targetColor, 0.08);
      barMat.color.lerp(targetColor, 0.08);
      ring1Mat.color.lerp(targetColor, 0.08);
      rimLight.color.lerp(targetColor, 0.08);

      // Gentle breathing float + pointer look
      avatarGroup.position.y = Math.sin(t * 2.1) * 0.07;
      const targetRotY = pointer.x * 0.28 + Math.sin(t * 0.7) * 0.06;
      const targetRotX = -pointer.y * 0.16;
      avatarGroup.rotation.y += (targetRotY - avatarGroup.rotation.y) * 0.07;
      avatarGroup.rotation.x += (targetRotX - avatarGroup.rotation.x) * 0.07;

      // Natural eye blinking
      const blinkCycle = t % 3.8;
      const eyeScaleY = blinkCycle > 3.65 ? 0.12 : 1.0;
      leftEye.scale.y = eyeScaleY;
      rightEye.scale.y = eyeScaleY;

      // Voice-reactive equalizer animation
      eqBars.forEach((bar, idx) => {
        if (isSpeaking) {
          const wave = 0.55 + Math.abs(Math.sin(t * 14 + idx * 1.15)) * 1.45;
          bar.scale.y = wave;
        } else if (isThinking) {
          bar.scale.y = 0.4 + Math.abs(Math.sin(t * 6 + idx * 0.8)) * 0.65;
        } else {
          bar.scale.y += (0.28 - bar.scale.y) * 0.15;
        }
      });

      const spinSpeed = isSpeaking ? 1.8 : isThinking ? 2.4 : 0.55;
      ring1.rotation.z += 0.012 * spinSpeed;
      ring2.rotation.z -= 0.009 * spinSpeed;
      ring2.rotation.y += 0.006 * spinSpeed;
      particles.rotation.y = t * 0.18;

      renderer.render(scene, camera);
    };

    animate();

    return () => {
      window.cancelAnimationFrame(frameId);
      window.removeEventListener('pointermove', handlePointerMove);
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
      particleGeo.dispose();
      particleMat.dispose();
      renderer.dispose();
      container.innerHTML = '';
    };
  }, [compact, mood]);

  return (
    <div
      ref={mountRef}
      className={`w-full h-full flex items-center justify-center select-none ${
        compact ? 'min-h-14 min-w-14' : 'min-h-40'
      }`}
      aria-label="3D AI Assistant Avatar"
    />
  );
}
