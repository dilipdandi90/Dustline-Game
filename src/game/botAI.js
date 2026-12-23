import { WAYPOINTS, BOMB_SITES, hasLineOfSight, raycastWorld, resolvePlayerPhysics } from '../../shared/mapData.js';
import { WEAPONS } from '../../shared/weapons.js';
import { GAME_MODES, PLAYER_CONSTANTS } from '../../shared/protocol.js';

const WP_MAP = new Map(WAYPOINTS.map((w) => [w.id, w]));

const BOT_NAMES_CT = ['Viper', 'Frost', 'Ghost', 'Sentinel', 'Hawk', 'Aegis', 'Kestrel', 'Delta'];
const BOT_NAMES_T = ['Kobra', 'Mirage', 'Dune', 'Scorpion', 'Nomad', 'Cipher', 'Ash', 'Rift'];

export function pickBotName(team, index) {
  const list = team === 'ct' ? BOT_NAMES_CT : BOT_NAMES_T;
  return `${list[index % list.length]} [BOT]`;
}

export function findNearestWaypoint(x, z) {
  let best = WAYPOINTS[0];
  let bestD = Infinity;
  for (const w of WAYPOINTS) {
    const d = Math.hypot(w.x - x, w.z - z);
    if (d < bestD) {
      bestD = d;
      best = w;
    }
  }
  return best;
}

function bfsPath(startId, goalId) {
  if (startId === goalId) return [goalId];
  const queue = [[startId]];
  const seen = new Set([startId]);
  while (queue.length > 0) {
    const path = queue.shift();
    const last = path[path.length - 1];
    const node = WP_MAP.get(last);
    if (!node) continue;
    for (const nb of node.neighbors) {
      if (seen.has(nb)) continue;
      const next = [...path, nb];
      if (nb === goalId) return next;
      seen.add(nb);
      queue.push(next);
    }
  }
  return [goalId];
}

export const BOT_DIFFICULTIES = {
  easy: {
    id: 'easy',
    label: 'Easy',
    reaction: 1.2,
    spread: 0.165,
    fireDelay: 2.6,
    speedMult: 0.68,
    headshotChance: 0.0,
    damageMult: 0.42,
    strafeAmount: 0.0,
    allowAwp: false,
  },
  medium: {
    id: 'medium',
    label: 'Medium',
    reaction: 0.62,
    spread: 0.088,
    fireDelay: 1.65,
    speedMult: 0.84,
    headshotChance: 0.1,
    damageMult: 0.72,
    strafeAmount: 0.28,
    allowAwp: false,
  },
  expert: {
    id: 'expert',
    label: 'Expert',
    reaction: 0.2,
    spread: 0.03,
    fireDelay: 0.92,
    speedMult: 0.98,
    headshotChance: 0.3,
    damageMult: 1.0,
    strafeAmount: 0.72,
    allowAwp: true,
  },
};

export function normalizeDifficulty(d) {
  if (d === 'easy') return 'easy';
  if (d === 'expert' || d === 'hard') return 'expert';
  return 'medium';
}

export function getBotDifficultyConfig(d) {
  return BOT_DIFFICULTIES[normalizeDifficulty(d)];
}

export function pickBotWeapon(team, idx, difficulty = 'medium') {
  const diff = getBotDifficultyConfig(difficulty);
  const roll = idx % 4;
  if (roll === 0) return team === 'ct' ? 'm4a1' : 'ak47';
  if (roll === 1) return 'mp5';
  if (roll === 2) return diff.id === 'easy' ? 'mp5' : team === 'ct' ? 'm4a1' : 'ak47';
  return diff.allowAwp ? 'awp' : team === 'ct' ? 'm4a1' : 'ak47';
}

export function createBotEntity(id, team, index, spawn, difficulty = 'medium') {
  const weapon = pickBotWeapon(team, index, difficulty);
  return {
    id,
    name: pickBotName(team, index),
    team,
    isBot: true,
    x: spawn.x,
    y: spawn.y,
    z: spawn.z,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw: spawn.yaw,
    pitch: 0,
    crouch: false,
    moving: false,
    hp: 100,
    armor: 100,
    alive: true,
    weapon,
    kills: 0,
    deaths: 0,
    score: 0,
    hasBomb: false,
    respawnAt: 0,
    // AI brain state
    path: [],
    targetWp: null,
    strafeDir: Math.random() > 0.5 ? 1 : -1,
    strafeTimer: 0.6 + Math.random() * 1.1,
    avoidDir: 0,
    avoidTimer: 0,
    evadeTimer: 0,
    lastHp: 100,
    fireCooldown: 0.6,
    reactionTimer: 0,
    lastTargetId: null,
    stuckTimer: 0,
    lastPosX: spawn.x,
    lastPosZ: spawn.z,
    repathTimer: Math.random() * 0.6,
    plantProgress: 0,
    defuseProgress: 0,
    preferredSite: Math.random() > 0.5 ? 'A' : 'B',
  };
}

function angleDiff(a, b) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export function stepBotAI(bot, dt, context) {
  if (!bot.alive) return;
  const {
    entities,
    mode,
    phase,
    bomb,
    difficulty = 'medium',
    onFire,
    onBombPlant,
    onBombDefuse,
  } = context;

  const diff = getBotDifficultyConfig(difficulty);
  bot.fireCooldown = Math.max(0, bot.fireCooldown - dt);
  bot.repathTimer = Math.max(0, bot.repathTimer - dt);
  bot.avoidTimer = Math.max(0, (bot.avoidTimer || 0) - dt);
  bot.evadeTimer = Math.max(0, (bot.evadeTimer || 0) - dt);

  // Detect fresh incoming damage so bots react situationally
  if (typeof bot.lastHp === 'number' && bot.hp < bot.lastHp) {
    bot.evadeTimer = diff.id === 'easy' ? 0.55 : diff.id === 'medium' ? 0.85 : 1.1;
  }
  bot.lastHp = bot.hp;

  // Helper: pick the clearer lateral side (1 = right, -1 = left, 0 = neither)
  const checkClearSide = (fwdX, fwdZ, probeDist = 2.8) => {
    const chestY = bot.y + 0.95;
    const rightX = -fwdZ;
    const rightZ = fwdX;
    const rHit = raycastWorld(bot.x, chestY, bot.z, rightX, 0, rightZ, probeDist);
    const lHit = raycastWorld(bot.x, chestY, bot.z, -rightX, 0, -rightZ, probeDist);
    const rDist = rHit ? rHit.distance : probeDist;
    const lDist = lHit ? lHit.distance : probeDist;
    if (rDist < 1.1 && lDist < 1.1) return 0;
    if (Math.abs(rDist - lDist) < 0.25) return bot.avoidDir || bot.strafeDir || 1;
    return rDist > lDist ? 1 : -1;
  };

  // Freeze during buy phase
  if (phase === 'buy') {
    bot.moving = false;
    bot.action = null;
    return;
  }

  // 1. Scan for closest visible enemy
  let target = null;
  let targetDist = Infinity;
  const eyeY = bot.y + 1.52;
  for (const e of entities) {
    if (!e.alive || e.id === bot.id || e.team === bot.team) continue;
    const d = Math.hypot(e.x - bot.x, e.z - bot.z);
    if (d > 58 || d >= targetDist) continue;
    if (hasLineOfSight(bot.x, eyeY, bot.z, e.x, e.y + 1.25, e.z)) {
      target = e;
      targetDist = d;
    }
  }

  // 2. Choose objective waypoint
  if (bot.repathTimer <= 0 || bot.path.length === 0) {
    const startWp = findNearestWaypoint(bot.x, bot.z);
    let goalId = null;

    if (mode === 'defusal') {
      if (bomb.state === 'planted') {
        goalId = bomb.site === 'A' ? 'a_site' : 'b_site';
      } else if (bot.team === 't') {
        if (bot.hasBomb) {
          goalId = bot.preferredSite === 'A' ? 'a_site' : 'b_site';
        } else {
          const choices = ['a_site', 'b_site', 'mid_door', 'cat_a', 'b_tun_n'];
          goalId = choices[Math.floor(Math.random() * choices.length)];
        }
      } else {
        const choices = ['a_site', 'b_site', 'mid_n', 'a_west', 'b_east'];
        goalId = choices[Math.floor(Math.random() * choices.length)];
      }
    } else {
      const choices = ['mid_n', 'mid_s', 'a_site', 'b_site', 'a_long_m', 'b_tun_n', 'cat_a', 'tun_mid'];
      goalId = choices[Math.floor(Math.random() * choices.length)];
    }

    bot.path = bfsPath(startWp.id, goalId);
    bot.repathTimer = 3.2 + Math.random() * 2.4;
  }

  // 3. Movement vector
  let moveX = 0;
  let moveZ = 0;
  const speed = PLAYER_CONSTANTS.walkSpeed * diff.speedMult * (WEAPONS[bot.weapon]?.moveSpeedMult || 0.92);

  // Bomb plant / defuse checks (bot kneels; the character model animates the action)
  const wasActing = bot.action;
  bot.action = null;
  if (mode === 'defusal' && phase === 'live') {
    if (bot.team === 't' && bot.hasBomb && bomb.state !== 'planted' && !target) {
      for (const site of Object.values(BOMB_SITES)) {
        if (Math.hypot(bot.x - site.x, bot.z - site.z) < site.radius - 0.8) {
          if (wasActing !== 'plant') bot.plantProgress = 0;
          bot.plantProgress += dt;
          bot.moving = false;
          bot.crouch = false;
          bot.action = 'plant';
          if (bot.plantProgress >= GAME_MODES.defusal.plantTime) {
            bot.plantProgress = 0;
            bot.action = null;
            onBombPlant?.(bot, site);
          }
          return;
        }
      }
    }
    if (bot.team === 'ct' && bomb.state === 'planted' && !target) {
      if (Math.hypot(bot.x - bomb.x, bot.z - bomb.z) < 2.8) {
        if (wasActing !== 'defuse') bot.defuseProgress = 0;
        bot.defuseProgress += dt;
        bot.moving = false;
        bot.crouch = false;
        bot.action = 'defuse';
        // Face the charge while working on it
        bot.yaw = Math.atan2(-(bomb.x - bot.x), -(bomb.z - bot.z));
        bot.pitch = -0.6;
        if (bot.defuseProgress >= GAME_MODES.defusal.defuseTime) {
          bot.defuseProgress = 0;
          bot.action = null;
          onBombDefuse?.(bot);
        }
        return;
      }
    }
  }
  bot.crouch = false;
  bot.plantProgress = 0;
  bot.defuseProgress = 0;

  if (target) {
    // Combat strafing & aiming
    const dx = target.x - bot.x;
    const dz = target.z - bot.z;
    const dy = (target.y + 1.25) - eyeY;
    const desiredYaw = Math.atan2(-dx, -dz);
    const desiredPitch = Math.atan2(dy, Math.max(0.1, targetDist));

    bot.yaw += angleDiff(bot.yaw, desiredYaw) * Math.min(1, dt * 8.5);
    bot.pitch += (desiredPitch - bot.pitch) * Math.min(1, dt * 7.5);

    if (bot.lastTargetId !== target.id) {
      bot.lastTargetId = target.id;
      bot.reactionTimer = diff.reaction;
    } else {
      bot.reactionTimer = Math.max(0, bot.reactionTimer - dt);
    }

    // Situational left/right movement (never blindly oscillating every frame)
    const fwdX = dx / Math.max(0.001, targetDist);
    const fwdZ = dz / Math.max(0.001, targetDist);
    const rightX = Math.cos(desiredYaw);
    const rightZ = -Math.sin(desiredYaw);
    const chestY = bot.y + 0.95;

    const advanceDist = diff.id === 'easy' ? 22 : 16;
    let wantFwd = 0;
    if (targetDist > advanceDist) wantFwd = 0.45;
    else if (diff.id !== 'easy' && targetDist < 5.5) wantFwd = -0.4;

    const fwdBlocked =
      wantFwd > 0 && raycastWorld(bot.x, chestY, bot.z, fwdX, 0, fwdZ, 2.2) !== null;
    const underFire = (bot.evadeTimer || 0) > 0;

    if (fwdBlocked) {
      // Go left or right around obstacle in front
      if (bot.avoidTimer <= 0 || bot.avoidDir === 0) {
        bot.avoidDir = checkClearSide(fwdX, fwdZ, 3.2);
        bot.avoidTimer = 0.65;
      }
      const side = bot.avoidDir || 0;
      if (side !== 0) {
        moveX = rightX * side * 0.72;
        moveZ = rightZ * side * 0.72;
      }
    } else if (diff.id === 'expert') {
      // Expert: full tactical strafing, flipping away from nearby walls
      bot.strafeTimer -= dt;
      const sideHit = raycastWorld(
        bot.x,
        chestY,
        bot.z,
        rightX * bot.strafeDir,
        0,
        rightZ * bot.strafeDir,
        1.5
      );
      if (sideHit || bot.strafeTimer <= 0) {
        bot.strafeDir = -bot.strafeDir;
        bot.strafeTimer = 0.45 + Math.random() * 0.9;
      }
      moveX = rightX * bot.strafeDir * diff.strafeAmount;
      moveZ = rightZ * bot.strafeDir * diff.strafeAmount;
      moveX += fwdX * wantFwd;
      moveZ += fwdZ * wantFwd;
    } else if (underFire) {
      // Easy & Medium: only sidestep briefly toward open space when actually getting shot
      if (bot.avoidTimer <= 0 || bot.avoidDir === 0) {
        bot.avoidDir = checkClearSide(fwdX, fwdZ, 2.6);
        bot.avoidTimer = 0.5;
      }
      const sideAmt = diff.id === 'easy' ? 0.36 : 0.48;
      if (bot.avoidDir !== 0) {
        moveX = rightX * bot.avoidDir * sideAmt;
        moveZ = rightZ * bot.avoidDir * sideAmt;
      }
      moveX += fwdX * wantFwd;
      moveZ += fwdZ * wantFwd;
    } else {
      // No obstacle & not taking fire: stay steady (no constant left/right dancing)
      moveX = fwdX * wantFwd;
      moveZ = fwdZ * wantFwd;
    }

    // Fire when aligned and past reaction delay
    const aimErr = Math.abs(angleDiff(bot.yaw, desiredYaw));
    if (bot.reactionTimer <= 0 && bot.fireCooldown <= 0 && aimErr < 0.24) {
      const w = WEAPONS[bot.weapon] || WEAPONS.m4a1;
      const spread = diff.spread * (targetDist > 26 ? 0.85 : 1.0);
      const sx = dx / targetDist + (Math.random() - 0.5) * spread;
      const sy = dy / targetDist + (Math.random() - 0.5) * spread;
      const sz = dz / targetDist + (Math.random() - 0.5) * spread;
      const sLen = Math.hypot(sx, sy, sz) || 1;
      onFire?.(bot, { x: bot.x, y: eyeY, z: bot.z }, { x: sx / sLen, y: sy / sLen, z: sz / sLen });
      bot.fireCooldown = Math.max(0.14, (w.fireRate || 0.12) * diff.fireDelay * (1.2 + Math.random() * 0.9));
    }
  } else {
    bot.lastTargetId = null;
    // Follow navigation path
    const nextId = bot.path[0];
    const wp = WP_MAP.get(nextId);
    if (wp) {
      const dx = wp.x - bot.x;
      const dz = wp.z - bot.z;
      const d = Math.hypot(dx, dz);
      if (d < 2.2) {
        bot.path.shift();
        bot.avoidDir = 0;
        bot.avoidTimer = 0;
      } else {
        const dirX = dx / d;
        const dirZ = dz / d;
        const chestY = bot.y + 0.95;
        const obsHit = raycastWorld(bot.x, chestY, bot.z, dirX, 0, dirZ, 2.3);

        if (obsHit) {
          // Obstacle directly ahead: steer cleanly left or right around whichever side is open
          if (bot.avoidTimer <= 0 || bot.avoidDir === 0) {
            bot.avoidDir = checkClearSide(dirX, dirZ, 3.6);
            bot.avoidTimer = 0.65;
          }
          const side = bot.avoidDir || 0;
          const rightX = -dirZ;
          const rightZ = dirX;
          moveX = dirX * 0.3 + rightX * side * 0.95;
          moveZ = dirZ * 0.3 + rightZ * side * 0.95;
        } else if (bot.avoidTimer > 0 && bot.avoidDir !== 0) {
          // Briefly hold gentle clearance while finishing pass around corner
          const rightX = -dirZ;
          const rightZ = dirX;
          moveX = dirX * 0.8 + rightX * bot.avoidDir * 0.45;
          moveZ = dirZ * 0.8 + rightZ * bot.avoidDir * 0.45;
        } else {
          moveX = dirX;
          moveZ = dirZ;
        }
        const desiredYaw = Math.atan2(-moveX, -moveZ);
        bot.yaw += angleDiff(bot.yaw, desiredYaw) * Math.min(1, dt * 6);
        bot.pitch *= 0.88;
      }
    }
  }

  // Apply velocity & physics
  const mLen = Math.hypot(moveX, moveZ);
  if (mLen > 0.05) {
    bot.x += (moveX / mLen) * speed * dt;
    bot.z += (moveZ / mLen) * speed * dt;
    bot.moving = true;
  } else {
    bot.moving = false;
  }

  bot.vy -= PLAYER_CONSTANTS.gravity * dt;
  bot.y += bot.vy * dt;
  const pos = { x: bot.x, y: bot.y, z: bot.z };
  const vel = { x: 0, y: bot.vy, z: 0 };
  resolvePlayerPhysics(pos, vel, PLAYER_CONSTANTS.radius, PLAYER_CONSTANTS.standHeight, PLAYER_CONSTANTS.stepHeight);
  bot.x = pos.x;
  bot.y = pos.y;
  bot.z = pos.z;
  bot.vy = vel.y;

  // Stuck detector -> pick a fresh waypoint
  const moved = Math.hypot(bot.x - bot.lastPosX, bot.z - bot.lastPosZ);
  if (bot.moving && moved < 0.02) {
    bot.stuckTimer += dt;
    if (bot.stuckTimer > 0.8) {
      bot.stuckTimer = 0;
      bot.repathTimer = 0;
      bot.strafeDir = -bot.strafeDir;
      bot.x += (Math.random() - 0.5) * 0.6;
      bot.z += (Math.random() - 0.5) * 0.6;
    }
  } else {
    bot.stuckTimer = 0;
  }
  bot.lastPosX = bot.x;
  bot.lastPosZ = bot.z;
}
