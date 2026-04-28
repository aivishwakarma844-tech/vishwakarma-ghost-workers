"use client";

import React, {
  useRef, useMemo, useState, useEffect, useCallback,
  Component, Suspense,
} from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { OrbitControls, PerspectiveCamera, Environment, Text } from "@react-three/drei";
import {
  EffectComposer, Bloom, ChromaticAberration, Vignette,
} from "@react-three/postprocessing";
import * as THREE from "three";

/* ─────────────────────────────────────────────────────────────────────────────
   DEPARTMENTS + TASKS
───────────────────────────────────────────────────────────────────────────── */

const DEPARTMENTS = [
  { id: 0, name: "SALES",       color: "#ffd700", hex: 0xffd700, count: 112 },
  { id: 1, name: "TECH",        color: "#00ffff", hex: 0x00ffff, count: 111 },
  { id: 2, name: "MARKETING",   color: "#ff00aa", hex: 0xff00aa, count: 111 },
  { id: 3, name: "FINANCE",     color: "#00aaff", hex: 0x00aaff, count: 111 },
  { id: 4, name: "OPERATIONS",  color: "#ff8800", hex: 0xff8800, count: 111 },
  { id: 5, name: "HR",          color: "#00ff88", hex: 0x00ff88, count: 111 },
  { id: 6, name: "LEGAL",       color: "#cc1111", hex: 0xcc1111, count: 111 },
  { id: 7, name: "ADMIN",       color: "#9988ff", hex: 0x9988ff, count: 111 },
  { id: 8, name: "SUPPORT",     color: "#44ffaa", hex: 0x44ffaa, count: 111 },
];

const DEPT_TASKS: Record<string, string[]> = {
  SALES:     ["Closing $2.4M pipeline deal","Drafting enterprise NDA","Cold-calling 500 CEOs","Advancing deal to CLOSE stage","Generating outbound sequences"],
  TECH:      ["Patching CVE-2025-4471","Scaling GPU cluster 4×","Deploying edge inference node","Optimizing API p99 latency","Training neural subnet v8"],
  MARKETING: ["A/B testing 50K ad variants","Launching campaign S2-EP07","Brand sentiment scan across 12 markets","Generating 10K content assets","Publishing viral loop protocol"],
  FINANCE:   ["Auditing ₹420Cr revenue stream","Processing payroll batch","Forecasting Q4 margins","Filing GST compliance report","Compressing tax liability vectors"],
  OPERATIONS:["Optimizing supply chain","Scheduling logistics batch","Scaling infra 2× for peak","Reducing COGS by 12%","Deploying process automations"],
  HR:        ["Screening 840 applicants","Processing NDA contracts","Calibrating performance matrix","Onboarding 20 sub-agents","Decommissioning 200 legacy roles"],
  LEGAL:     ["Reviewing M&A term sheet","Filing DPDP compliance report","Scanning regulatory corpus","Drafting IP assignment deed","Resolving 1,200 policy conflicts"],
  ADMIN:     ["Archiving 12K policy docs","Routing 380 board resolutions","Updating org matrix","Scheduling 200 executive calls","Coordinating cross-dept sync"],
  SUPPORT:   ["Resolving 3.2K open tickets","Escalating SLA breach #4471","Training response model v9","Syncing CRM records","Deflecting 800 tier-1 queries"],
};

/* ─────────────────────────────────────────────────────────────────────────────
   LAYOUT CONSTANTS
───────────────────────────────────────────────────────────────────────────── */

const D_COLS     = 3;      // departments per row
const A_COLS     = 10;     // agents per row inside dept
const SPC_X      = 1.85;   // agent X spacing
const SPC_Z      = 2.0;    // agent Z spacing
const ZONE_GAP_X = 7;
const ZONE_GAP_Z = 8;

// Vertical offsets — sitting baseline
const DESK_H     = 0.04;
const SIT_LEGS_Y = 0.175;
const SIT_BODY_Y = 0.415;
const SIT_NECK_Y = 0.700;
const SIT_HEAD_Y = 0.820;
// Active (standing) offsets
const ACT_LEGS_Y = 0.44;
const ACT_BODY_Y = 0.78;
const ACT_NECK_Y = 1.07;
const ACT_HEAD_Y = 1.20;
// Eye offsets relative to head centre
const EYE_X      = 0.047;
const EYE_Z      = 0.112;
// Screen / desk offsets
const SCREEN_Y   = 0.27;
const SCREEN_Z   = -0.20;

function deptOrigin(id: number): [number, number] {
  const { count } = DEPARTMENTS[id];
  const rows   = Math.ceil(count / A_COLS);
  const zoneW  = (Math.min(count, A_COLS) - 1) * SPC_X;
  const zoneD  = (rows - 1) * SPC_Z;
  const col    = id % D_COLS;
  const row    = Math.floor(id / D_COLS);
  return [
    (col - 1) * (zoneW + ZONE_GAP_X),
    (row - 1) * (zoneD + ZONE_GAP_Z),
  ];
}

/* ─────────────────────────────────────────────────────────────────────────────
   AGENT INFO TABLE  (precomputed at module load — 0 GC during render)
───────────────────────────────────────────────────────────────────────────── */

interface AgentInfo { x: number; z: number; deptIdx: number }

const AGENT_INFOS: AgentInfo[] = (() => {
  const out: AgentInfo[] = [];
  for (let d = 0; d < DEPARTMENTS.length; d++) {
    const { count } = DEPARTMENTS[d];
    const rows   = Math.ceil(count / A_COLS);
    const zoneW  = (Math.min(count, A_COLS) - 1) * SPC_X;
    const zoneD  = (rows - 1) * SPC_Z;
    const [ox, oz] = deptOrigin(d);
    for (let i = 0; i < count; i++) {
      out.push({
        x: ox - zoneW / 2 + (i % A_COLS) * SPC_X,
        z: oz - zoneD / 2 + Math.floor(i / A_COLS) * SPC_Z,
        deptIdx: d,
      });
    }
  }
  return out;
})();

const TOTAL = AGENT_INFOS.length; // 1 000

/* ─────────────────────────────────────────────────────────────────────────────
   WEB AUDIO — Idle Hum | Servo Whirr | Metal Thud
───────────────────────────────────────────────────────────────────────────── */

function useGhostAudio() {
  const acRef = useRef<AudioContext | null>(null);

  /** Must be called from a user-gesture handler */
  const init = useCallback(() => {
    if (acRef.current) return;
    const ac  = new AudioContext();
    acRef.current = ac;
    // 52 Hz sub-bass idle hum — machine room ambience
    const osc = ac.createOscillator();
    const g   = ac.createGain();
    osc.type = "sine";
    osc.frequency.value = 52;
    g.gain.value = 0.030;
    osc.connect(g);
    g.connect(ac.destination);
    osc.start();
  }, []);

  /** Mechanical servo whirr — agent activates */
  const whirr = useCallback(() => {
    const ac = acRef.current; if (!ac) return;
    const osc  = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(180, ac.currentTime);
    osc.frequency.exponentialRampToValueAtTime(720, ac.currentTime + 0.06);
    osc.frequency.exponentialRampToValueAtTime(380, ac.currentTime + 0.14);
    gain.gain.setValueAtTime(0.12, ac.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + 0.18);
    osc.connect(gain);
    gain.connect(ac.destination);
    osc.start();
    osc.stop(ac.currentTime + 0.19);
  }, []);

  /** Noise burst click — keystroke / action */
  const click = useCallback(() => {
    const ac = acRef.current; if (!ac) return;
    const sr  = ac.sampleRate;
    const buf = ac.createBuffer(1, (sr * 0.06) | 0, sr);
    const d   = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++)
      d[i] = (Math.random() * 2 - 1) * Math.exp(-(i / sr) * 100) * 0.55;
    const src = ac.createBufferSource();
    src.buffer = buf;
    src.connect(ac.destination);
    src.start();
  }, []);

  /** Heavy metal thud — task complete */
  const thud = useCallback(() => {
    const ac = acRef.current; if (!ac) return;
    const sr  = ac.sampleRate;
    const buf = ac.createBuffer(1, (sr * 0.22) | 0, sr);
    const d   = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) {
      const t = i / sr;
      d[i] = Math.sin(2 * Math.PI * 68 * Math.exp(-t * 9) * t) * Math.exp(-t * 14) * 0.80;
    }
    const src = ac.createBufferSource();
    src.buffer = buf;
    src.connect(ac.destination);
    src.start();
  }, []);

  return { init, whirr, click, thud };
}

/* ─────────────────────────────────────────────────────────────────────────────
   OBSIDIAN FLOOR
───────────────────────────────────────────────────────────────────────────── */

function ObsidianFloor() {
  const mat = useMemo(() => new THREE.MeshStandardMaterial({
    color: "#040407",
    roughness: 0.05,
    metalness: 0.96,
    envMapIntensity: 1.6,
  }), []);
  useEffect(() => () => { mat.dispose(); }, [mat]);
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.01, 0]}>
      <planeGeometry args={[160, 130]} />
      <primitive object={mat} attach="material" />
    </mesh>
  );
}

/* ─────────────────────────────────────────────────────────────────────────────
   SKYNET CEILING GRID
───────────────────────────────────────────────────────────────────────────── */

function SkynetCeiling() {
  const geo = useMemo(() => {
    const v: number[] = [];
    for (let x = -80; x <= 80; x += 5) v.push(x, 15, -65, x, 15, 65);
    for (let z = -65; z <= 65; z += 5) v.push(-80, 15, z, 80, 15, z);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(v, 3));
    return g;
  }, []);
  const mat = useMemo(() => new THREE.LineBasicMaterial({
    color: "#182030", opacity: 0.55, transparent: true,
  }), []);
  useEffect(() => () => { geo.dispose(); mat.dispose(); }, [geo, mat]);
  return <lineSegments geometry={geo} material={mat} />;
}

/* ─────────────────────────────────────────────────────────────────────────────
   STRUCTURAL PILLARS — cold steel columns
───────────────────────────────────────────────────────────────────────────── */

function Pillars() {
  const positions: [number, number, number][] = [
    [-38,-0,  -30], [38, 0, -30],
    [-38, 0,    0], [38, 0,   0],
    [-38, 0,   30], [38, 0,  30],
  ];
  const mat = useMemo(() => new THREE.MeshStandardMaterial({
    color: "#0e1520", roughness: 0.55, metalness: 0.8,
  }), []);
  return (
    <>
      {positions.map(([x, , z], i) => (
        <mesh key={i} position={[x, 7.5, z]} castShadow>
          <boxGeometry args={[0.9, 15, 0.9]} />
          <primitive object={mat} attach="material" />
        </mesh>
      ))}
    </>
  );
}

/* ─────────────────────────────────────────────────────────────────────────────
   DEPARTMENT ZONES — floor tint + overhead light + floating label
───────────────────────────────────────────────────────────────────────────── */

function DeptZones() {
  return (
    <>
      {DEPARTMENTS.map((dept) => {
        const { count } = dept;
        const rows   = Math.ceil(count / A_COLS);
        const zoneW  = (Math.min(count, A_COLS) - 1) * SPC_X + 3.5;
        const zoneD  = (rows - 1) * SPC_Z + 3.5;
        const [ox, oz] = deptOrigin(dept.id);
        return (
          <group key={dept.name} position={[ox, 0, oz]}>
            {/* Faint dept-colour floor stamp */}
            <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.006, 0]}>
              <planeGeometry args={[zoneW, zoneD]} />
              <meshBasicMaterial color={dept.color} transparent opacity={0.016} />
            </mesh>
            {/* Overhead coloured wash */}
            <pointLight position={[0, 5.5, 0]} color={dept.color} intensity={0.48} distance={24} />
            {/* Floating dept label */}
            <Text
              position={[0, 5.2, -zoneD / 2 - 0.6]}
              fontSize={0.45}
              color={dept.color}
              anchorX="center"
              anchorY="middle"
              font={undefined}
            >
              {dept.name}
            </Text>
          </group>
        );
      })}
    </>
  );
}

/* ─────────────────────────────────────────────────────────────────────────────
   AGENT WORKFORCE — 9 × InstancedMesh, 1 000 instances each
   Body parts: desk | screen | legs | torso | tie | neck | head | opticL | opticR
───────────────────────────────────────────────────────────────────────────── */

function AgentWorkforce({ activeSet }: { activeSet: ReadonlySet<number> }) {
  /* Mesh refs */
  const deskRef   = useRef<THREE.InstancedMesh>(null);
  const screenRef = useRef<THREE.InstancedMesh>(null);
  const legsRef   = useRef<THREE.InstancedMesh>(null);
  const torsoRef  = useRef<THREE.InstancedMesh>(null);
  const tieRef    = useRef<THREE.InstancedMesh>(null);
  const neckRef   = useRef<THREE.InstancedMesh>(null);
  const headRef   = useRef<THREE.InstancedMesh>(null);
  const opticLRef = useRef<THREE.InstancedMesh>(null);
  const opticRRef = useRef<THREE.InstancedMesh>(null);

  /* Geometries */
  const deskGeo   = useMemo(() => new THREE.BoxGeometry(0.65, DESK_H, 0.55), []);
  const screenGeo = useMemo(() => new THREE.BoxGeometry(0.36, 0.24, 0.012), []);
  const legsGeo   = useMemo(() => new THREE.BoxGeometry(0.18, 0.35, 0.12), []);
  const torsoGeo  = useMemo(() => new THREE.BoxGeometry(0.22, 0.33, 0.12), []);
  const tieGeo    = useMemo(() => new THREE.BoxGeometry(0.055, 0.22, 0.016), []);
  const neckGeo   = useMemo(() => new THREE.CylinderGeometry(0.038, 0.042, 0.10, 8), []);
  const headGeo   = useMemo(() => new THREE.SphereGeometry(0.122, 12, 8), []);
  const opticGeo  = useMemo(() => new THREE.SphereGeometry(0.036, 6, 4), []);

  /* Materials */
  const darkMat   = useMemo(() => new THREE.MeshStandardMaterial({ color: "#080a0c", roughness: 0.88, metalness: 0.15 }), []);
  const screenMat = useMemo(() => new THREE.MeshBasicMaterial({ vertexColors: true }), []);
  const suitMat   = useMemo(() => new THREE.MeshStandardMaterial({ color: "#07090b", roughness: 0.95, metalness: 0.0 }), []);
  const tieMat    = useMemo(() => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0.1 }), []);
  const chromeMat = useMemo(() => new THREE.MeshStandardMaterial({ color: "#d2d6da", roughness: 0.05, metalness: 1.0, envMapIntensity: 2.5 }), []);
  const opticMat  = useMemo(() => {
    const m = new THREE.MeshBasicMaterial({ vertexColors: true });
    m.toneMapped = false; // HDR pass-through so Bloom picks up active sensors
    return m;
  }, []);

  /* Per-agent stand progress 0→1 */
  const standT  = useMemo(() => new Float32Array(TOTAL), []);
  const dummy   = useMemo(() => new THREE.Object3D(), []);
  const eyeCol  = useMemo(() => new THREE.Color(), []);
  const scrCol  = useMemo(() => new THREE.Color(), []);
  const tieCol  = useMemo(() => new THREE.Color(), []);
  const SCREEN_ROT = useMemo(() => new THREE.Euler(-0.30, 0, 0), []);

  /* ── Static initialisation ─────────────────────────────────────────────── */
  useEffect(() => {
    const desk    = deskRef.current;
    const screen  = screenRef.current;
    const legs    = legsRef.current;
    const torso   = torsoRef.current;
    const tie     = tieRef.current;
    const neck    = neckRef.current;
    const head    = headRef.current;
    const optL    = opticLRef.current;
    const optR    = opticRRef.current;
    if (!desk||!screen||!legs||!torso||!tie||!neck||!head||!optL||!optR) return;

    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(1);

    for (let i = 0; i < TOTAL; i++) {
      const { x, z, deptIdx } = AGENT_INFOS[i];
      const dept = DEPARTMENTS[deptIdx];
      const az   = z + 0.22; // agent body slightly behind desk

      // Desk (never moves)
      dummy.position.set(x, DESK_H / 2, z);
      dummy.updateMatrix();
      desk.setMatrixAt(i, dummy.matrix);

      // Screen (never moves — leaning back)
      dummy.position.set(x, SCREEN_Y, z + SCREEN_Z);
      dummy.rotation.copy(SCREEN_ROT);
      dummy.updateMatrix();
      screen.setMatrixAt(i, dummy.matrix);
      dummy.rotation.set(0, 0, 0);
      scrCol.set(dept.color);
      screen.setColorAt(i, scrCol);

      // Legs
      dummy.position.set(x, SIT_LEGS_Y, az);
      dummy.updateMatrix();
      legs.setMatrixAt(i, dummy.matrix);

      // Torso
      dummy.position.set(x, SIT_BODY_Y, az);
      dummy.updateMatrix();
      torso.setMatrixAt(i, dummy.matrix);

      // Tie (front of torso, dept-coloured accent)
      dummy.position.set(x, SIT_BODY_Y - 0.04, az + 0.065);
      dummy.updateMatrix();
      tie.setMatrixAt(i, dummy.matrix);
      tieCol.set(dept.color);
      tie.setColorAt(i, tieCol);

      // Neck
      dummy.position.set(x, SIT_NECK_Y, az);
      dummy.updateMatrix();
      neck.setMatrixAt(i, dummy.matrix);

      // Head
      dummy.position.set(x, SIT_HEAD_Y, az);
      dummy.updateMatrix();
      head.setMatrixAt(i, dummy.matrix);

      // Optic sensors
      dummy.position.set(x - EYE_X, SIT_HEAD_Y, az + EYE_Z);
      dummy.updateMatrix();
      optL.setMatrixAt(i, dummy.matrix);
      dummy.position.set(x + EYE_X, SIT_HEAD_Y, az + EYE_Z);
      dummy.updateMatrix();
      optR.setMatrixAt(i, dummy.matrix);

      eyeCol.setRGB(0.10, 0, 0);
      optL.setColorAt(i, eyeCol);
      optR.setColorAt(i, eyeCol);
    }

    [desk, screen, legs, torso, tie, neck, head, optL, optR].forEach((m) => {
      m.instanceMatrix.needsUpdate = true;
    });
    [screen, tie, optL, optR].forEach((m) => {
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    });
  }, [dummy, eyeCol, scrCol, tieCol, SCREEN_ROT]);

  /* ── Per-frame animation ────────────────────────────────────────────────── */
  useFrame(({ clock }, delta) => {
    const legs  = legsRef.current;
    const torso = torsoRef.current;
    const tie   = tieRef.current;
    const neck  = neckRef.current;
    const head  = headRef.current;
    const optL  = opticLRef.current;
    const optR  = opticRRef.current;
    const scr   = screenRef.current;
    if (!legs||!torso||!tie||!neck||!head||!optL||!optR||!scr) return;

    const t    = clock.getElapsedTime();
    const k    = 1 - Math.exp(-5 * Math.min(delta, 0.1)); // smooth lerp factor

    let bodyDirty   = false;
    let opticDirty  = false;
    let screenDirty = false;

    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(1);

    for (let i = 0; i < TOTAL; i++) {
      const isActive = activeSet.has(i);
      const prev     = standT[i];
      standT[i]      = THREE.MathUtils.lerp(prev, isActive ? 1 : 0, k);
      const p        = standT[i];
      const moved    = Math.abs(p - prev) > 0.0003;

      const { x, z, deptIdx } = AGENT_INFOS[i];
      const az = z + 0.22;

      const legsY  = SIT_LEGS_Y + (ACT_LEGS_Y - SIT_LEGS_Y) * p;
      const bodyY  = SIT_BODY_Y + (ACT_BODY_Y - SIT_BODY_Y) * p;
      const neckY  = SIT_NECK_Y + (ACT_NECK_Y - SIT_NECK_Y) * p;
      const headY  = SIT_HEAD_Y + (ACT_HEAD_Y - SIT_HEAD_Y) * p;

      if (moved) {
        dummy.position.set(x, legsY, az);
        dummy.updateMatrix();
        legs.setMatrixAt(i, dummy.matrix);

        dummy.position.set(x, bodyY, az);
        dummy.updateMatrix();
        torso.setMatrixAt(i, dummy.matrix);

        dummy.position.set(x, bodyY - 0.04, az + 0.065);
        dummy.updateMatrix();
        tie.setMatrixAt(i, dummy.matrix);

        dummy.position.set(x, neckY, az);
        dummy.updateMatrix();
        neck.setMatrixAt(i, dummy.matrix);

        dummy.position.set(x, headY, az);
        dummy.updateMatrix();
        head.setMatrixAt(i, dummy.matrix);

        dummy.position.set(x - EYE_X, headY, az + EYE_Z);
        dummy.updateMatrix();
        optL.setMatrixAt(i, dummy.matrix);

        dummy.position.set(x + EYE_X, headY, az + EYE_Z);
        dummy.updateMatrix();
        optR.setMatrixAt(i, dummy.matrix);

        bodyDirty  = true;
        opticDirty = true;
      }

      // Optic sensor color — red dim at rest, menacing HDR flicker when active
      if (isActive) {
        const flk = 0.60 + 0.40 * Math.sin(t * 40 + i * 1.37);
        eyeCol.setRGB(flk * 1.8, 0, 0); // HDR → blooms
      } else {
        eyeCol.setRGB(0.10, 0, 0);
      }
      optL.setColorAt(i, eyeCol);
      optR.setColorAt(i, eyeCol);

      // Screen: gold pulse when active, static dept colour when idle
      if (isActive) {
        const pulse = 0.30 + 0.70 * Math.abs(Math.sin(t * 5.5 + i * 0.41));
        scrCol.setRGB(pulse * 1.2, pulse * 0.84 * 1.2, 0);
      } else {
        scrCol.set(DEPARTMENTS[deptIdx].color);
      }
      scr.setColorAt(i, scrCol);
      screenDirty = true;
    }

    if (bodyDirty) {
      legs.instanceMatrix.needsUpdate  = true;
      torso.instanceMatrix.needsUpdate = true;
      tie.instanceMatrix.needsUpdate   = true;
      neck.instanceMatrix.needsUpdate  = true;
      head.instanceMatrix.needsUpdate  = true;
    }
    if (opticDirty) {
      optL.instanceMatrix.needsUpdate  = true;
      optR.instanceMatrix.needsUpdate  = true;
    }
    if (optL.instanceColor) optL.instanceColor.needsUpdate = true;
    if (optR.instanceColor) optR.instanceColor.needsUpdate = true;
    if (screenDirty && scr.instanceColor) scr.instanceColor.needsUpdate = true;
  });

  /* Cleanup */
  useEffect(() => () => {
    [deskGeo,screenGeo,legsGeo,torsoGeo,tieGeo,neckGeo,headGeo,opticGeo].forEach((g) => g.dispose());
    [darkMat,screenMat,suitMat,tieMat,chromeMat,opticMat].forEach((m) => m.dispose());
  }, [deskGeo,screenGeo,legsGeo,torsoGeo,tieGeo,neckGeo,headGeo,opticGeo,darkMat,screenMat,suitMat,tieMat,chromeMat,opticMat]);

  return (
    <>
      <instancedMesh ref={deskRef}   args={[deskGeo,   darkMat,   TOTAL]} frustumCulled={false} />
      <instancedMesh ref={screenRef} args={[screenGeo, screenMat, TOTAL]} frustumCulled={false} />
      <instancedMesh ref={legsRef}   args={[legsGeo,   suitMat,   TOTAL]} frustumCulled={false} castShadow />
      <instancedMesh ref={torsoRef}  args={[torsoGeo,  suitMat,   TOTAL]} frustumCulled={false} castShadow />
      <instancedMesh ref={tieRef}    args={[tieGeo,    tieMat,    TOTAL]} frustumCulled={false} />
      <instancedMesh ref={neckRef}   args={[neckGeo,   chromeMat, TOTAL]} frustumCulled={false} />
      <instancedMesh ref={headRef}   args={[headGeo,   chromeMat, TOTAL]} frustumCulled={false} castShadow />
      <instancedMesh ref={opticLRef} args={[opticGeo,  opticMat,  TOTAL]} frustumCulled={false} />
      <instancedMesh ref={opticRRef} args={[opticGeo,  opticMat,  TOTAL]} frustumCulled={false} />
    </>
  );
}

/* ─────────────────────────────────────────────────────────────────────────────
   ERROR BOUNDARIES
───────────────────────────────────────────────────────────────────────────── */

class FxBoundary extends Component<{ children: React.ReactNode }, { e: boolean }> {
  constructor(p: { children: React.ReactNode }) { super(p); this.state = { e: false }; }
  static getDerivedStateFromError() { return { e: true }; }
  render() { return this.state.e ? null : this.props.children; }
}

class CanvasBoundary extends Component<{ children: React.ReactNode }, { e: boolean }> {
  constructor(p: { children: React.ReactNode }) { super(p); this.state = { e: false }; }
  static getDerivedStateFromError() { return { e: true }; }
  render() {
    return this.state.e
      ? <div className="w-full h-full" style={{ background: "#000" }} />
      : this.props.children;
  }
}

/* ─────────────────────────────────────────────────────────────────────────────
   SCENE
───────────────────────────────────────────────────────────────────────────── */

function Scene({ activeSet, glReady }: { activeSet: ReadonlySet<number>; glReady: boolean }) {
  const { gl } = useThree();
  const canFx  = glReady && gl?.getContext().getContextAttributes() != null;

  return (
    <>
      <PerspectiveCamera makeDefault position={[0, 22, 42]} fov={60} />
      <OrbitControls
        enableZoom enablePan={false}
        maxPolarAngle={Math.PI / 2.08}
        minPolarAngle={Math.PI / 7}
        minDistance={12} maxDistance={65}
        autoRotate autoRotateSpeed={0.10}
        touches={{ ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_ROTATE }}
      />

      {/* IBL — critical for MeshStandardMaterial metalness reflections */}
      <Environment preset="warehouse" background={false} />

      <ambientLight intensity={0.05} />
      {/* Master overhead — cold industrial blue-white */}
      <pointLight position={[0, 22, 0]} intensity={6} color="#0c1828" distance={100} />
      {/* Front-fill to catch chrome heads */}
      <pointLight position={[0, 8, 35]} intensity={2} color="#112233" distance={60} />

      <ObsidianFloor />
      <SkynetCeiling />
      <Pillars />
      <DeptZones />
      <AgentWorkforce activeSet={activeSet} />

      {canFx && (
        <FxBoundary>
          <EffectComposer>
            {/* HDR optic sensors (toneMapped=false rgb>1) trigger bloom */}
            <Bloom intensity={1.6} luminanceThreshold={0.85} luminanceSmoothing={0.22} mipmapBlur radius={0.38} />
            {/* T-800 visor chromatic fringe */}
            <ChromaticAberration offset={[0.0028, 0.0028] as unknown as THREE.Vector2} radialModulation={false} modulationOffset={0} />
            {/* Industrial depth crush — pulls eye to workforce floor */}
            <Vignette eskil={false} offset={0.06} darkness={1.40} />
          </EffectComposer>
        </FxBoundary>
      )}
    </>
  );
}

/* ─────────────────────────────────────────────────────────────────────────────
   MISSION LOG
───────────────────────────────────────────────────────────────────────────── */

export interface LogEntry {
  id: number; ts: string;
  deptName: string; deptColor: string;
  agentIdx: number; task: string;
}

let _gid = 0;

function useMissionLog(
  onActivate:   (idx: number) => void,
  onDeactivate: (idx: number) => void,
) {
  const [entries, setEntries] = useState<LogEntry[]>([]);

  useEffect(() => {
    const iv = setInterval(() => {
      const idx   = Math.floor(Math.random() * TOTAL);
      const dept  = DEPARTMENTS[AGENT_INFOS[idx].deptIdx];
      const tasks = DEPT_TASKS[dept.name];
      const task  = tasks[Math.floor(Math.random() * tasks.length)];
      setEntries((p) => [{
        id: _gid++,
        ts: new Date().toISOString().slice(11, 19),
        deptName: dept.name, deptColor: dept.color,
        agentIdx: idx, task,
      }, ...p.slice(0, 89)]);
      onActivate(idx);
      setTimeout(() => onDeactivate(idx), 3500);
    }, 680);
    return () => clearInterval(iv);
  }, [onActivate, onDeactivate]);

  return entries;
}

/* ─────────────────────────────────────────────────────────────────────────────
   T-800 VISOR HUD
───────────────────────────────────────────────────────────────────────────── */

function Reticle() {
  return (
    <svg width="48" height="48" viewBox="0 0 48 48" fill="none" style={{ opacity: 0.35 }}>
      <circle cx="24" cy="24" r="20" stroke="#00c8ff" strokeWidth="0.6" />
      <line x1="24" y1="0" x2="24" y2="10" stroke="#00c8ff" strokeWidth="0.8" />
      <line x1="24" y1="38" x2="24" y2="48" stroke="#00c8ff" strokeWidth="0.8" />
      <line x1="0" y1="24" x2="10" y2="24" stroke="#00c8ff" strokeWidth="0.8" />
      <line x1="38" y1="24" x2="48" y2="24" stroke="#00c8ff" strokeWidth="0.8" />
      <circle cx="24" cy="24" r="2" fill="#00c8ff" />
    </svg>
  );
}

function GhostWorkersHUD({
  entries, activeCount, taskTotal, audioReady, onAudioInit,
}: {
  entries: LogEntry[]; activeCount: number; taskTotal: number;
  audioReady: boolean; onAudioInit: () => void;
}) {
  const logRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (logRef.current) logRef.current.scrollTop = 0; }, [entries.length]);

  const glass: React.CSSProperties = {
    background: "rgba(0,6,18,0.84)",
    border: "1px solid rgba(0,170,255,0.10)",
    backdropFilter: "blur(14px)",
    WebkitBackdropFilter: "blur(14px)",
  };

  return (
    <div
      className="absolute inset-0 pointer-events-none select-none overflow-hidden"
      style={{ fontFamily: "'Courier New', monospace" }}
    >
      {/* ── CRT scanline texture ─────────────────────────────────────────── */}
      <div className="absolute inset-0" style={{
        backgroundImage: "repeating-linear-gradient(0deg,transparent,transparent 2px,rgba(0,0,0,0.06) 2px,rgba(0,0,0,0.06) 4px)",
        pointerEvents: "none",
      }} />

      {/* ── Top bar ──────────────────────────────────────────────────────── */}
      <div
        className="absolute top-0 left-0 right-0 h-14 flex items-center justify-between px-5"
        style={{ background: "linear-gradient(180deg,rgba(0,4,14,0.98) 0%,transparent 100%)" }}
      >
        <div className="flex items-center gap-3">
          <Reticle />
          <div>
            <div className="text-base font-bold tracking-[0.32em]" style={{ color: "#00c8ff", lineHeight: 1.1 }}>
              GHOST WORKERS
            </div>
            <div className="text-[9px] tracking-[0.22em]" style={{ color: "rgba(0,200,255,0.45)" }}>
              DIGITAL EMPLOYEES // SOVEREIGN WORKFORCE
            </div>
          </div>
        </div>
        <div className="flex items-center gap-7 text-[11px] tracking-[0.18em]">
          <span style={{ color: "rgba(0,200,255,0.55)" }}>
            TOTAL <span style={{ color: "#fff" }}>1,000</span>
          </span>
          <span style={{ color: activeCount > 0 ? "#ffd700" : "rgba(0,200,255,0.4)" }}>
            ACTIVE <span style={{ color: activeCount > 0 ? "#ffd700" : "rgba(255,255,255,0.6)" }}>{activeCount}</span>
          </span>
          <span style={{ color: "rgba(0,200,255,0.55)" }}>
            TASKS <span style={{ color: "#00ff88" }}>{taskTotal.toLocaleString()}</span>
          </span>
          <span style={{ color: "rgba(0,200,255,0.55)" }}>
            DEPTS <span style={{ color: "#fff" }}>9</span>
          </span>
        </div>
      </div>

      {/* ── Left: dept panel ─────────────────────────────────────────────── */}
      <div className="absolute top-18 left-4 w-54 rounded-sm overflow-hidden" style={{ ...glass, top: "3.75rem" }}>
        <div className="px-3 py-2 text-[9px] tracking-[0.22em] border-b" style={{ color: "rgba(0,200,255,0.5)", borderColor: "rgba(0,170,255,0.10)" }}>
          DEPARTMENT REGISTRY
        </div>
        {DEPARTMENTS.map((d) => (
          <div key={d.name} className="flex items-center justify-between px-3 py-[5px]"
            style={{ borderBottom: "1px solid rgba(255,255,255,0.03)" }}>
            <div className="flex items-center gap-2">
              <div className="w-1.5 h-1.5 rounded-full flex-shrink-0"
                style={{ background: d.color, boxShadow: `0 0 5px ${d.color}` }} />
              <span className="text-[10px] tracking-[0.14em]" style={{ color: "rgba(255,255,255,0.7)" }}>
                {d.name}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <div className="h-1 rounded-full" style={{ width: 36, background: "rgba(255,255,255,0.06)" }}>
                <div className="h-1 rounded-full" style={{ width: `${(d.count / 112) * 100}%`, background: d.color, opacity: 0.7 }} />
              </div>
              <span className="text-[9px] tabular-nums" style={{ color: "rgba(255,255,255,0.35)", minWidth: 22, textAlign: "right" }}>
                {d.count}
              </span>
            </div>
          </div>
        ))}
      </div>

      {/* ── Right: mission log ───────────────────────────────────────────── */}
      <div
        className="absolute right-4 rounded-sm flex flex-col pointer-events-auto"
        style={{ ...glass, top: "3.75rem", bottom: "2.75rem", width: 316 }}
      >
        <div className="px-3 py-2 border-b flex items-center justify-between flex-shrink-0"
          style={{ borderColor: "rgba(0,170,255,0.10)" }}>
          <span className="text-[9px] tracking-[0.22em]" style={{ color: "rgba(0,200,255,0.5)" }}>
            LIVE MISSION FEED
          </span>
          <span className="text-[9px] tracking-widest animate-pulse" style={{ color: "#ff2222" }}>
            ● REC
          </span>
        </div>
        <div
          ref={logRef}
          className="flex-1 overflow-y-auto px-2 py-1"
          style={{ scrollbarWidth: "thin", scrollbarColor: "rgba(0,140,255,0.18) transparent" }}
        >
          {entries.map((e) => (
            <div key={e.id} className="py-[5px] text-[10px] leading-snug border-b"
              style={{ borderColor: "rgba(255,255,255,0.04)" }}>
              <div className="flex items-center gap-1.5 mb-0.5 flex-wrap">
                <span style={{ color: "rgba(255,255,255,0.28)" }}>{e.ts}</span>
                <span className="px-1.5 py-px rounded-sm text-[8px] font-bold tracking-wider"
                  style={{ background: `${e.deptColor}1a`, color: e.deptColor, border: `1px solid ${e.deptColor}40` }}>
                  {e.deptName}
                </span>
                <span style={{ color: "rgba(0,200,255,0.40)" }}>
                  AGENT-{String(e.agentIdx).padStart(3, "0")}
                </span>
              </div>
              <div style={{ color: "rgba(255,255,255,0.72)", paddingLeft: 2 }}>
                {e.task}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* ── Bottom bar ───────────────────────────────────────────────────── */}
      <div
        className="absolute bottom-0 left-0 right-0 h-10 flex items-center justify-between px-5 pointer-events-auto"
        style={{ background: "linear-gradient(0deg,rgba(0,4,14,0.98) 0%,transparent 100%)" }}
      >
        <span className="text-[9px] tracking-[0.18em]" style={{ color: "rgba(0,200,255,0.28)" }}>
          VISHWAKARMA AI — SOVEREIGN COMMAND — AGARTALA
        </span>
        {!audioReady ? (
          <button
            onClick={onAudioInit}
            className="text-[9px] tracking-[0.18em] px-3 py-1 rounded-sm"
            style={{ color: "rgba(0,200,255,0.65)", border: "1px solid rgba(0,200,255,0.18)", background: "rgba(0,25,55,0.5)", cursor: "pointer" }}
          >
            ▶ ACTIVATE AUDIO
          </button>
        ) : (
          <span className="text-[9px] tracking-[0.18em]" style={{ color: "rgba(0,200,255,0.32)" }}>
            ♫ MACHINE HUM ACTIVE
          </span>
        )}
      </div>
    </div>
  );
}

/* ─────────────────────────────────────────────────────────────────────────────
   ROOT EXPORT
───────────────────────────────────────────────────────────────────────────── */

export default function GhostWorkers() {
  const [glReady,    setGlReady]    = useState(false);
  const [audioReady, setAudioReady] = useState(false);
  const [activeSet,  setActiveSet]  = useState<ReadonlySet<number>>(new Set());
  const [taskTotal,  setTaskTotal]  = useState(0);

  const audio = useGhostAudio();

  const activate = useCallback((idx: number) => {
    setActiveSet((p) => { const n = new Set(p); n.add(idx); return n; });
    setTaskTotal((c) => c + 1);
    if (audioReady) audio.whirr();
  }, [audioReady, audio]);

  const deactivate = useCallback((idx: number) => {
    setActiveSet((p) => { const n = new Set(p); n.delete(idx); return n; });
    if (audioReady) audio.thud();
  }, [audioReady, audio]);

  const entries = useMissionLog(activate, deactivate);

  const handleAudio = useCallback(() => {
    audio.init();
    setAudioReady(true);
  }, [audio]);

  return (
    <div className="relative w-full h-full" style={{ background: "#000000" }}>
      <CanvasBoundary>
        <Suspense
          fallback={
            <div className="w-full h-full flex items-center justify-center"
              style={{ background: "#000", color: "rgba(0,200,255,0.28)", fontFamily: "monospace", fontSize: 11, letterSpacing: "0.3em" }}>
              INITIALIZING SOVEREIGN WORKFORCE...
            </div>
          }
        >
          <Canvas
            gl={{ alpha: false, antialias: false, powerPreference: "high-performance", stencil: false }}
            shadows
            dpr={[1, 1.5]}
            onCreated={({ gl }) => { gl.setClearColor("#000000", 1); setGlReady(true); }}
          >
            <color attach="background" args={["#000000"]} />
            <Scene activeSet={activeSet} glReady={glReady} />
          </Canvas>
        </Suspense>
      </CanvasBoundary>

      <GhostWorkersHUD
        entries={entries}
        activeCount={activeSet.size}
        taskTotal={taskTotal}
        audioReady={audioReady}
        onAudioInit={handleAudio}
      />
    </div>
  );
}
