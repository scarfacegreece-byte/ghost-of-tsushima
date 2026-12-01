export interface AABB {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  id?: string;
}

export interface Point2D {
  x: number;
  z: number;
}

export interface DoorSpec {
  baseRotation: number;
  openAngle: number;
  isOpen: boolean;
}

export type DifficultyMode = 'SAMURAI' | 'LETHAL';

export function resolveCircleVsAABB(
  x: number,
  z: number,
  radius: number,
  colliders: readonly AABB[],
  passes = 4
): Point2D {
  let px = x;
  let pz = z;

  for (let pass = 0; pass < passes; pass++) {
    for (let i = 0; i < colliders.length; i++) {
      const box = colliders[i];
      const closestX = Math.max(box.minX, Math.min(px, box.maxX));
      const closestZ = Math.max(box.minZ, Math.min(pz, box.maxZ));

      const dx = px - closestX;
      const dz = pz - closestZ;
      const distSq = dx * dx + dz * dz;

      if (distSq < radius * radius) {
        if (distSq > 1e-8) {
          const dist = Math.sqrt(distSq);
          const overlap = radius - dist;
          px += (dx / dist) * overlap;
          pz += (dz / dist) * overlap;
        } else {
          // Circle center is inside AABB; push out along minimum penetration axis
          const penLeft = Math.abs(px - box.minX);
          const penRight = Math.abs(box.maxX - px);
          const penTop = Math.abs(pz - box.minZ);
          const penBottom = Math.abs(box.maxZ - pz);
          const minPen = Math.min(penLeft, penRight, penTop, penBottom);

          if (minPen === penLeft) px = box.minX - radius;
          else if (minPen === penRight) px = box.maxX + radius;
          else if (minPen === penTop) pz = box.minZ - radius;
          else pz = box.maxZ + radius;
        }
      }
    }
  }

  return { x: px, z: pz };
}

export function isPointClearOfColliders(
  x: number,
  z: number,
  clearance: number,
  colliders: readonly AABB[]
): boolean {
  for (let i = 0; i < colliders.length; i++) {
    const b = colliders[i];
    const closestX = Math.max(b.minX, Math.min(x, b.maxX));
    const closestZ = Math.max(b.minZ, Math.min(z, b.maxZ));
    const dx = x - closestX;
    const dz = z - closestZ;
    if (dx * dx + dz * dz < clearance * clearance) {
      return false;
    }
  }
  return true;
}

export function computeDoorRotation(door: DoorSpec, openProgress: number): number {
  const clamped = Math.max(0, Math.min(1, openProgress));
  return door.baseRotation + door.openAngle * clamped;
}

export function computeRotatedDoorAABB(
  hingeX: number,
  hingeZ: number,
  width: number,
  thickness: number,
  rotationRad: number,
  id?: string
): AABB {
  const cosR = Math.cos(rotationRad);
  const sinR = Math.sin(rotationRad);
  const x2 = hingeX + width * cosR;
  const z2 = hingeZ - width * sinR;
  const pad = thickness * 0.5 + 0.08;
  return {
    minX: Math.min(hingeX, x2) - pad,
    maxX: Math.max(hingeX, x2) + pad,
    minZ: Math.min(hingeZ, z2) - pad,
    maxZ: Math.max(hingeZ, z2) + pad,
    id,
  };
}

export interface StealthCheckInput {
  dist: number;
  inTallGrass: boolean;
  crouching: boolean;
  smokeActive: boolean;
  inFrontArc: boolean;
  hasLOS: boolean;
  dt: number;
  currentSuspicion: number;
  aggroMult: number;
}

export function evaluateStealthDetection(input: StealthCheckInput): {
  suspicion: number;
  detected: boolean;
  concealed: boolean;
} {
  const concealed = input.smokeActive || (input.inTallGrass && input.crouching);
  if (!input.hasLOS || input.smokeActive) {
    return {
      suspicion: Math.max(0, input.currentSuspicion - input.dt * 0.45),
      detected: false,
      concealed,
    };
  }

  let effectiveRange = (input.crouching ? 10.5 : 17.5) * input.aggroMult;
  if (input.inTallGrass && input.crouching) effectiveRange = 2.6;
  else if (input.inTallGrass) effectiveRange *= 0.65;
  if (!input.inFrontArc) effectiveRange *= 0.32;

  if (input.dist > effectiveRange) {
    return {
      suspicion: Math.max(0, input.currentSuspicion - input.dt * 0.38),
      detected: false,
      concealed,
    };
  }

  const closeness = Math.max(0.15, 1 - input.dist / Math.max(1, effectiveRange));
  const fillRate = (0.75 + closeness * 1.95) * (input.inFrontArc ? 1.0 : 0.45);
  const next = Math.min(1, input.currentSuspicion + fillRate * input.dt);
  return {
    suspicion: next,
    detected: next >= 1,
    concealed,
  };
}

export function computeSeparationVector(
  x: number,
  z: number,
  others: readonly Point2D[],
  minDist = 1.05
): Point2D {
  let sx = 0;
  let sz = 0;
  for (let i = 0; i < others.length; i++) {
    const dx = x - others[i].x;
    const dz = z - others[i].z;
    const d = Math.hypot(dx, dz);
    if (d > 1e-4 && d < minDist) {
      const push = (minDist - d) / minDist;
      sx += (dx / d) * push;
      sz += (dz / d) * push;
    }
  }
  return { x: sx, z: sz };
}

export function slerpAngle(current: number, target: number, alpha: number): number {
  let diff = ((target - current + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * Math.max(0, Math.min(1, alpha));
}

export function evaluateParry(
  timeSinceParryPressed: number,
  parryWindow: number,
  isHoldingBlock: boolean
): 'PERFECT_PARRY' | 'BLOCK' | 'HIT' {
  if (timeSinceParryPressed >= 0 && timeSinceParryPressed <= parryWindow) {
    return 'PERFECT_PARRY';
  }
  if (isHoldingBlock) {
    return 'BLOCK';
  }
  return 'HIT';
}

export function getDifficultyConfig(mode: DifficultyMode) {
  if (mode === 'LETHAL') {
    return {
      playerDamageMult: 2.2,
      enemyDamageTakenMult: 1.85,
      parryWindowSec: 0.21,
      enemyAggroMult: 1.25,
    };
  }
  return {
    playerDamageMult: 1.0,
    enemyDamageTakenMult: 1.0,
    parryWindowSec: 0.30,
    enemyAggroMult: 1.0,
  };
}

export function computeStereoPan(
  listenerX: number,
  listenerZ: number,
  listenerYaw: number,
  sourceX: number,
  sourceZ: number
): number {
  const dx = sourceX - listenerX;
  const dz = sourceZ - listenerZ;
  const len = Math.hypot(dx, dz);
  if (len < 1e-4) return 0;
  // Camera right vector for Three.js YXZ yaw rotation: (cos(yaw), 0, -sin(yaw))
  const rightX = Math.cos(listenerYaw);
  const rightZ = -Math.sin(listenerYaw);
  const dot = (dx / len) * rightX + (dz / len) * rightZ;
  return Math.max(-1, Math.min(1, dot));
}

export function computeGuidingWindYaw(
  playerX: number,
  playerZ: number,
  targetX: number,
  targetZ: number
): number {
  return Math.atan2(targetX - playerX, targetZ - playerZ);
}

export interface ComboStepConfig {
  step: number;
  damage: number;
  postureDamage: number;
  reach: number;
  windupSec: number;
  activeSec: number;
  recoverSec: number;
  isFinisher: boolean;
}

export function getComboStepConfig(comboStep: number, isHeavy: boolean): ComboStepConfig {
  if (isHeavy) {
    return {
      step: 2,
      damage: 48,
      postureDamage: 46,
      reach: 3.55,
      windupSec: 0.11,
      activeSec: 0.11,
      recoverSec: 0.14,
      isFinisher: true,
    };
  }
  const idx = ((comboStep % 3) + 3) % 3;
  if (idx === 0) {
    return { step: 0, damage: 26, postureDamage: 22, reach: 3.1, windupSec: 0.06, activeSec: 0.09, recoverSec: 0.10, isFinisher: false };
  }
  if (idx === 1) {
    return { step: 1, damage: 32, postureDamage: 28, reach: 3.2, windupSec: 0.055, activeSec: 0.09, recoverSec: 0.10, isFinisher: false };
  }
  return { step: 2, damage: 46, postureDamage: 44, reach: 3.45, windupSec: 0.085, activeSec: 0.11, recoverSec: 0.14, isFinisher: true };
}

export interface StealthAssassinationCheck {
  dist: number;
  enemyState: 'PATROL' | 'INVESTIGATE' | 'ALERT' | 'STAGGERED' | 'DEAD';
  isBoss: boolean;
  smokeActive: boolean;
  playerY: number;
  enemyY: number;
  playerVy: number;
  hasLOS: boolean;
}

export function isStealthAssassinationEligible(input: StealthAssassinationCheck): {
  eligible: boolean;
  isDropAssassination: boolean;
} {
  if (input.isBoss || input.enemyState === 'DEAD' || !input.hasLOS) {
    return { eligible: false, isDropAssassination: false };
  }
  const dropAbove = input.playerY > input.enemyY + 0.65 && input.playerVy < -0.5;
  const isDropAssassination = dropAbove && input.dist <= 3.35 && input.enemyState !== 'ALERT';
  if (isDropAssassination) {
    return { eligible: true, isDropAssassination: true };
  }
  const groundUnaware =
    input.enemyState === 'PATROL' ||
    input.enemyState === 'INVESTIGATE' ||
    input.enemyState === 'STAGGERED' ||
    input.smokeActive;
  return {
    eligible: groundUnaware && input.dist <= 2.75,
    isDropAssassination: false,
  };
}

export type BotManeuver = 'APPROACH' | 'STRAFE' | 'LUNGE' | 'BACKSTEP' | 'KITE';

export function evaluateBotCombatManeuver(input: {
  dist: number;
  enemyType: 'VANGUARD' | 'ARCHER' | 'RONIN' | 'BOSS';
  inRecovery: boolean;
  maneuverCooldown: number;
}): BotManeuver {
  if (input.enemyType === 'ARCHER') {
    if (input.dist < 7.2) return 'KITE';
    if (input.dist > 15.5) return 'APPROACH';
    return 'STRAFE';
  }
  if (input.inRecovery && (input.enemyType === 'RONIN' || input.enemyType === 'BOSS') && input.dist < 3.0) {
    return 'BACKSTEP';
  }
  if (input.maneuverCooldown <= 0 && input.dist >= 3.2 && input.dist <= 6.2) {
    return 'LUNGE';
  }
  if (input.dist > (input.enemyType === 'BOSS' ? 3.1 : 2.55)) {
    return 'APPROACH';
  }
  return 'STRAFE';
}

export function computeDodgeDirection(
  playerYaw: number,
  moveX: number,
  moveZ: number
): Point2D {
  const fwdX = -Math.sin(playerYaw);
  const fwdZ = -Math.cos(playerYaw);
  const rightX = Math.cos(playerYaw);
  const rightZ = -Math.sin(playerYaw);

  const len = Math.hypot(moveX, moveZ);
  if (len < 0.15) {
    // Neutral dodge steps briskly backward/evade
    return { x: -fwdX, z: -fwdZ };
  }
  const nx = moveX / len;
  const nz = moveZ / len;
  const dx = rightX * nx + fwdX * (-nz);
  const dz = rightZ * nx + fwdZ * (-nz);
  const dLen = Math.hypot(dx, dz) || 1;
  return { x: dx / dLen, z: dz / dLen };
}

export function applyPostureDamage(
  currentPosture: number,
  maxPosture: number,
  postureDmg: number
): { posture: number; guardBroken: boolean } {
  const next = currentPosture + postureDmg;
  if (next >= maxPosture) {
    return { posture: 0, guardBroken: true };
  }
  return { posture: next, guardBroken: false };
}

export function segmentIntersectsAABB(
  x1: number,
  z1: number,
  x2: number,
  z2: number,
  box: AABB
): boolean {
  const dx = x2 - x1;
  const dz = z2 - z1;
  let tMin = 0;
  let tMax = 1;

  if (Math.abs(dx) < 1e-8) {
    if (x1 < box.minX || x1 > box.maxX) return false;
  } else {
    const invD = 1 / dx;
    let t1 = (box.minX - x1) * invD;
    let t2 = (box.maxX - x1) * invD;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return false;
  }

  if (Math.abs(dz) < 1e-8) {
    if (z1 < box.minZ || z1 > box.maxZ) return false;
  } else {
    const invD = 1 / dz;
    let t1 = (box.minZ - z1) * invD;
    let t2 = (box.maxZ - z1) * invD;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return false;
  }

  return tMin <= tMax && tMax >= 0 && tMin <= 1;
}

export function hasLineOfSight(
  x1: number,
  z1: number,
  x2: number,
  z2: number,
  colliders: readonly AABB[]
): boolean {
  for (let i = 0; i < colliders.length; i++) {
    if (segmentIntersectsAABB(x1, z1, x2, z2, colliders[i])) {
      return false;
    }
  }
  return true;
}

export interface StageProgressInput {
  monksRescued: number;
  monksTotal: number;
  scrollsCollected: number;
  scrollsTotal: number;
  sabotagedCount?: number;
  sabotagedTotal?: number;
  aliveEnemies: number;
  requireAllEnemiesDefeated: boolean;
  bossAlive: boolean;
}

export function isStageExitUnlocked(state: StageProgressInput): boolean {
  if (state.monksRescued < state.monksTotal) return false;
  if (state.scrollsCollected < state.scrollsTotal) return false;
  if ((state.sabotagedCount ?? 0) < (state.sabotagedTotal ?? 0)) return false;
  if (state.bossAlive) return false;
  if (state.requireAllEnemiesDefeated && state.aliveEnemies > 0) return false;
  return true;
}

export interface AchievementStats {
  kills: number;
  parries: number;
  stealthKills: number;
  guardBreaks: number;
  monksRescuedTotal: number;
  chaptersCleared: number[];
  bossDefeated: boolean;
}

export function getUnlockedAchievementIds(stats: AchievementStats): string[] {
  const unlocked: string[] = [];
  if (stats.kills >= 1) unlocked.push('first_blood');
  if (stats.parries >= 5) unlocked.push('steel_singing');
  if (stats.stealthKills >= 3) unlocked.push('ghost_shadow');
  if (stats.guardBreaks >= 2) unlocked.push('unbroken_guard');
  if (stats.monksRescuedTotal >= 3) unlocked.push('monk_protector');
  if (stats.chaptersCleared.includes(0)) unlocked.push('chapter_1_clear');
  if (stats.chaptersCleared.includes(1)) unlocked.push('chapter_2_clear');
  if (stats.bossDefeated && stats.chaptersCleared.includes(2)) unlocked.push('legend_of_tsushima');
  return unlocked;
}

export interface SavePayload {
  version: number;
  chapterIndex: number;
  highestChapter: number;
  hp: number;
  resolve: number;
  arrows: number;
  kunai: number;
  smoke: number;
}

export function parseSavePayload(raw: string | null): SavePayload | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<SavePayload>;
    if (typeof parsed.chapterIndex !== 'number' || parsed.chapterIndex < 0 || parsed.chapterIndex > 2) {
      return null;
    }
    return {
      version: typeof parsed.version === 'number' ? parsed.version : 1,
      chapterIndex: Math.floor(parsed.chapterIndex),
      highestChapter: Math.max(Math.floor(parsed.chapterIndex), Math.min(2, Math.floor(Number(parsed.highestChapter) || 0))),
      hp: Math.max(1, Math.min(100, Number(parsed.hp) || 100)),
      resolve: Math.max(0, Math.min(100, Number(parsed.resolve) || 100)),
      arrows: Math.max(0, Math.floor(Number(parsed.arrows) || 0)),
      kunai: Math.max(0, Math.floor(Number(parsed.kunai) || 0)),
      smoke: Math.max(0, Math.floor(Number(parsed.smoke) || 0)),
    };
  } catch {
    return null;
  }
}


