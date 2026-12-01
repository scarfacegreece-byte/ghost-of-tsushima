import test from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveCircleVsAABB,
  isPointClearOfColliders,
  computeDoorRotation,
  computeRotatedDoorAABB,
  evaluateStealthDetection,
  computeSeparationVector,
  slerpAngle,
  evaluateParry,
  getDifficultyConfig,
  computeStereoPan,
  computeGuidingWindYaw,
  getComboStepConfig,
  isStealthAssassinationEligible,
  evaluateBotCombatManeuver,
  computeDodgeDirection,
  applyPostureDamage,
  hasLineOfSight,
  isStageExitUnlocked,
  getUnlockedAchievementIds,
  parseSavePayload,
  type AABB,
} from './rules';

test('circle-vs-AABB sliding collision prevents wall penetration with radius 0.48', () => {
  const walls: AABB[] = [
    { minX: 2, maxX: 4, minZ: -5, maxZ: 5, id: 'east-wall' },
  ];
  const resolved = resolveCircleVsAABB(1.75, 1.2, 0.48, walls);
  assert.ok(resolved.x <= 2 - 0.48 + 1e-6, `Expected x <= 1.52, got ${resolved.x}`);
  assert.equal(resolved.z, 1.2);
});

test('circle-vs-AABB resolves corner intersections smoothly', () => {
  const walls: AABB[] = [
    { minX: 0, maxX: 4, minZ: 0, maxZ: 0.4 },
    { minX: 0, maxX: 0.4, minZ: 0, maxZ: 4 },
  ];
  const resolved = resolveCircleVsAABB(0.5, 0.5, 0.48, walls);
  assert.equal(isPointClearOfColliders(resolved.x, resolved.z, 0.479, walls), true);
});

test('hinged door rotation strictly uses baseRotation + openAngle * progress', () => {
  const door = { baseRotation: Math.PI / 2, openAngle: Math.PI * 0.55, isOpen: true };
  assert.ok(Math.abs(computeDoorRotation(door, 0) - Math.PI / 2) < 1e-6);
  assert.ok(Math.abs(computeDoorRotation(door, 1) - (Math.PI / 2 + Math.PI * 0.55)) < 1e-6);
  assert.ok(Math.abs(computeDoorRotation(door, 0.5) - (Math.PI / 2 + Math.PI * 0.275)) < 1e-6);
});

test('open hinged door keeps a solid rotated collider along its leaf while clearing the doorway', () => {
  // Door hinged at (-19.5, -6), width 3.0, closed rot=0 spans x in [-19.5, -16.5], z around -6
  const closedBox = computeRotatedDoorAABB(-19.5, -6, 3.0, 0.24, 0);
  assert.equal(isPointClearOfColliders(-18.0, -6.0, 0.48, [closedBox]), false);

  // Swung open by -PI/2 -> leaf now runs along +Z from (-19.5, -6) to (-19.5, -3)
  const openBox = computeRotatedDoorAABB(-19.5, -6, 3.0, 0.24, -Math.PI * 0.5);
  // Doorway center (-17.8, -6.0) is now walkable
  assert.equal(isPointClearOfColliders(-17.8, -6.0, 0.48, [openBox]), true);
  // Swung-open door panel at (-19.5, -4.5) remains physically impassable
  assert.equal(isPointClearOfColliders(-19.5, -4.5, 0.48, [openBox]), false);
});

test('tall grass stealth conceals crouched player until close range', () => {
  const concealed = evaluateStealthDetection({
    dist: 6.0,
    inTallGrass: true,
    crouching: true,
    smokeActive: false,
    inFrontArc: true,
    hasLOS: true,
    dt: 0.5,
    currentSuspicion: 0.2,
    aggroMult: 1.0,
  });
  assert.equal(concealed.concealed, true);
  assert.equal(concealed.detected, false);
  assert.ok(concealed.suspicion < 0.2);

  const exposed = evaluateStealthDetection({
    dist: 6.0,
    inTallGrass: false,
    crouching: false,
    smokeActive: false,
    inFrontArc: true,
    hasLOS: true,
    dt: 1.0,
    currentSuspicion: 0.4,
    aggroMult: 1.0,
  });
  assert.equal(exposed.concealed, false);
  assert.equal(exposed.detected, true);
});

test('separation vector pushes overlapping bots apart and slerpAngle turns via shortest arc', () => {
  const sep = computeSeparationVector(0, 0, [{ x: 0.5, z: 0 }], 1.05);
  assert.ok(sep.x < -0.4);
  assert.ok(Math.abs(sep.z) < 1e-6);

  const turned = slerpAngle(Math.PI - 0.1, -Math.PI + 0.1, 0.5);
  assert.ok(Math.abs(Math.abs(turned) - Math.PI) < 0.05);
});

test('parry timing window distinguishes PERFECT_PARRY, BLOCK, and HIT', () => {
  const sam = getDifficultyConfig('SAMURAI');
  const lethal = getDifficultyConfig('LETHAL');

  assert.equal(evaluateParry(0.12, sam.parryWindowSec, true), 'PERFECT_PARRY');
  assert.equal(evaluateParry(0.25, lethal.parryWindowSec, true), 'BLOCK');
  assert.equal(evaluateParry(0.5, sam.parryWindowSec, false), 'HIT');
});

test('stereo pan accurately pans right (+1) and left (-1) relative to listener yaw', () => {
  // Facing -Z (yaw = 0): right vector is +X
  assert.ok(computeStereoPan(0, 0, 0, 10, 0) > 0.99);
  assert.ok(computeStereoPan(0, 0, 0, -10, 0) < -0.99);
  assert.ok(Math.abs(computeStereoPan(0, 0, 0, 0, -10)) < 1e-6);
});

test('guiding wind yaw points directly toward active objective', () => {
  const yawNorth = computeGuidingWindYaw(0, 0, 0, -20);
  assert.ok(Math.abs(yawNorth - Math.PI) < 1e-6);
  const yawEast = computeGuidingWindYaw(0, 0, 20, 0);
  assert.ok(Math.abs(yawEast - Math.PI / 2) < 1e-6);
});

test('3-hit katana combo scales damage, posture break, and marks 3rd hit as finisher', () => {
  const c0 = getComboStepConfig(0, false);
  const c1 = getComboStepConfig(1, false);
  const c2 = getComboStepConfig(2, false);
  assert.ok(c0.damage < c1.damage && c1.damage < c2.damage);
  assert.equal(c0.isFinisher, false);
  assert.equal(c2.isFinisher, true);
});

test('dodge direction maps strafe and neutral evade accurately', () => {
  const rightDodge = computeDodgeDirection(0, 1, 0);
  assert.ok(rightDodge.x > 0.99 && Math.abs(rightDodge.z) < 1e-6);
  const backStep = computeDodgeDirection(0, 0, 0);
  assert.ok(backStep.z > 0.99 && Math.abs(backStep.x) < 1e-6);
});

test('enemy posture damage triggers guard break and resets meter when threshold reached', () => {
  const partial = applyPostureDamage(30, 100, 40);
  assert.equal(partial.guardBroken, false);
  assert.equal(partial.posture, 70);

  const broken = applyPostureDamage(70, 100, 35);
  assert.equal(broken.guardBroken, true);
  assert.equal(broken.posture, 0);
});

test('hasLineOfSight blocks hits and sightlines through walls and closed doors', () => {
  const walls: AABB[] = [
    { minX: -2, maxX: 2, minZ: -0.5, maxZ: 0.5, id: 'wall-1' },
  ];
  assert.equal(hasLineOfSight(0, 2, 0, -2, walls), false);
  assert.equal(hasLineOfSight(3.5, 2, 3.5, -2, walls), true);
});

test('isStageExitUnlocked requires completing all chapter objectives including sabotage', () => {
  assert.equal(isStageExitUnlocked({
    monksRescued: 1, monksTotal: 2, scrollsCollected: 1, scrollsTotal: 1, sabotagedCount: 2, sabotagedTotal: 2, aliveEnemies: 0, requireAllEnemiesDefeated: true, bossAlive: false
  }), false);
  assert.equal(isStageExitUnlocked({
    monksRescued: 2, monksTotal: 2, scrollsCollected: 1, scrollsTotal: 1, sabotagedCount: 1, sabotagedTotal: 2, aliveEnemies: 0, requireAllEnemiesDefeated: true, bossAlive: false
  }), false);
  assert.equal(isStageExitUnlocked({
    monksRescued: 2, monksTotal: 2, scrollsCollected: 1, scrollsTotal: 1, sabotagedCount: 2, sabotagedTotal: 2, aliveEnemies: 0, requireAllEnemiesDefeated: true, bossAlive: false
  }), true);
});

test('achievement evaluation and save payload parsing work reliably', () => {
  const ids = getUnlockedAchievementIds({
    kills: 4, parries: 5, stealthKills: 3, guardBreaks: 2, monksRescuedTotal: 3, chaptersCleared: [0, 1, 2], bossDefeated: true
  });
  assert.ok(ids.includes('first_blood'));
  assert.ok(ids.includes('steel_singing'));
  assert.ok(ids.includes('legend_of_tsushima'));

  const parsed = parseSavePayload(JSON.stringify({ version: 1, chapterIndex: 1, highestChapter: 2, hp: 85, resolve: 60, arrows: 8, kunai: 2, smoke: 1 }));
  assert.ok(parsed);
  assert.equal(parsed.chapterIndex, 1);
  assert.equal(parsed.highestChapter, 2);
  assert.equal(parseSavePayload('not-json'), null);
});

test('drop and ground stealth assassination eligibility rules work accurately', () => {
  const drop = isStealthAssassinationEligible({
    dist: 2.9,
    enemyState: 'PATROL',
    isBoss: false,
    smokeActive: false,
    playerY: 1.9,
    enemyY: 0,
    playerVy: -2.2,
    hasLOS: true,
  });
  assert.equal(drop.eligible, true);
  assert.equal(drop.isDropAssassination, true);

  const alertedNoSmoke = isStealthAssassinationEligible({
    dist: 1.8,
    enemyState: 'ALERT',
    isBoss: false,
    smokeActive: false,
    playerY: 0,
    enemyY: 0,
    playerVy: 0,
    hasLOS: true,
  });
  assert.equal(alertedNoSmoke.eligible, false);

  const smokeOverride = isStealthAssassinationEligible({
    dist: 2.1,
    enemyState: 'ALERT',
    isBoss: false,
    smokeActive: true,
    playerY: 0,
    enemyY: 0,
    playerVy: 0,
    hasLOS: true,
  });
  assert.equal(smokeOverride.eligible, true);
});

test('bot combat maneuvers select archer kiting, ronin backstep, and closing lunge appropriately', () => {
  assert.equal(evaluateBotCombatManeuver({ dist: 5.0, enemyType: 'ARCHER', inRecovery: false, maneuverCooldown: 0 }), 'KITE');
  assert.equal(evaluateBotCombatManeuver({ dist: 2.1, enemyType: 'RONIN', inRecovery: true, maneuverCooldown: 0 }), 'BACKSTEP');
  assert.equal(evaluateBotCombatManeuver({ dist: 4.5, enemyType: 'VANGUARD', inRecovery: false, maneuverCooldown: 0 }), 'LUNGE');
  assert.equal(evaluateBotCombatManeuver({ dist: 2.0, enemyType: 'VANGUARD', inRecovery: false, maneuverCooldown: 2 }), 'STRAFE');
});



