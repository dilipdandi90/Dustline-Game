import * as THREE from 'three';
import {
  BOMB_SITES,
  SPAWNS,
  raycastWorld,
  resolvePlayerPhysics,
  getGroundHeightAt,
} from '../../shared/mapData.js';
import {
  WEAPONS,
  getDefaultLoadout,
  getStartingAmmo,
  computeWeaponDamage,
} from '../../shared/weapons.js';
import { GAME_MODES, MSG_TYPES, PLAYER_CONSTANTS } from '../../shared/protocol.js';
import { buildDustlineMap } from './mapBuilder.js';
import { createOperatorModel } from './characterModel.js';
import { createViewModel } from './viewModel.js';
import { createC4Model } from './c4Model.js';
import { createBotEntity, stepBotAI, getBotDifficultyConfig, normalizeDifficulty } from './botAI.js';
import { createDesertEnvMap } from './envMap.js';
import { soundEngine } from './audio.js';

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

// Ray vs Operator Hitboxes (head sphere + torso cylinder + leg cylinder)
function rayVsEntity(ox, oy, oz, dx, dy, dz, ent, maxDist) {
  if (!ent.alive) return null;
  const crouchOff = ent.crouch ? -0.52 : 0;

  // Head sphere
  const hx = ent.x;
  const hy = ent.y + 1.56 + crouchOff;
  const hz = ent.z;
  const hRad = 0.24;
  {
    const ocx = ox - hx;
    const ocy = oy - hy;
    const ocz = oz - hz;
    const b = ocx * dx + ocy * dy + ocz * dz;
    const c = ocx * ocx + ocy * ocy + ocz * ocz - hRad * hRad;
    const disc = b * b - c;
    if (disc >= 0) {
      const t = -b - Math.sqrt(disc);
      if (t > 0.05 && t < maxDist) {
        return { distance: t, zone: 'head', x: ox + dx * t, y: oy + dy * t, z: oz + dz * t };
      }
    }
  }

  // Torso cylinder
  const torsoMinY = ent.y + 0.78 + crouchOff * 0.45;
  const torsoMaxY = ent.y + 1.44 + crouchOff;
  const checkCyl = (minY, maxY, rad, zone) => {
    const ocx = ox - ent.x;
    const ocz = oz - ent.z;
    const a = dx * dx + dz * dz;
    if (a < 1e-6) return null;
    const b = 2 * (ocx * dx + ocz * dz);
    const c = ocx * ocx + ocz * ocz - rad * rad;
    const disc = b * b - 4 * a * c;
    if (disc < 0) return null;
    const t = (-b - Math.sqrt(disc)) / (2 * a);
    if (t <= 0.05 || t >= maxDist) return null;
    const yHit = oy + dy * t;
    if (yHit >= minY && yHit <= maxY) {
      return { distance: t, zone, x: ox + dx * t, y: yHit, z: oz + dz * t };
    }
    return null;
  };

  const tHit = checkCyl(torsoMinY, torsoMaxY, 0.31, 'chest');
  if (tHit) return tHit;
  const lHit = checkCyl(ent.y, torsoMinY, 0.25, 'leg');
  return lHit;
}

export class GameEngine {
  constructor(container, { onHudUpdate, onEvent } = {}) {
    this.container = container;
    this.onHudUpdate = onHudUpdate || (() => {});
    this.onEvent = onEvent || (() => {});

    // Renderer
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.35));
    this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.autoClear = false;
    container.appendChild(this.renderer.domElement);

    // Scene & Camera
    this.scene = new THREE.Scene();
    try {
      this.envMapTex = createDesertEnvMap(this.renderer);
      this.scene.environment = this.envMapTex;
    } catch {
      this.envMapTex = null;
    }
    const initAspect = (container.clientWidth || window.innerWidth) / Math.max(1, container.clientHeight || window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(76, initAspect, 0.08, 260);
    this.scene.add(this.camera);

    // Dedicated wall-clip-free scene & camera for first-person arms + weapon viewmodel
    this.weaponScene = new THREE.Scene();
    if (this.envMapTex) this.weaponScene.environment = this.envMapTex;
    this.weaponScene.add(new THREE.HemisphereLight(0xfff5e4, 0x3b3530, 1.35));
    const vmDirLight = new THREE.DirectionalLight(0xfff3d6, 1.15);
    vmDirLight.position.set(2, 4, 3);
    this.weaponScene.add(vmDirLight);
    this.weaponCamera = new THREE.PerspectiveCamera(60, initAspect, 0.01, 10);

    // Build Map
    this.mapObj = buildDustlineMap(this.scene);

    // First-Person ViewModel
    this.viewModel = createViewModel(this.weaponScene);
    this.viewModel.setVisible(false);

    // World Effects containers
    this.effectsGroup = new THREE.Group();
    this.scene.add(this.effectsGroup);
    this.tracers = [];
    this.particles = [];
    this.decals = [];
    this.grenades = [];
    this.decalGeo = new THREE.CircleGeometry(0.055, 8);
    this.decalMat = new THREE.MeshBasicMaterial({ color: 0x171717, transparent: true, opacity: 0.78, depthWrite: false });
    this.sparkGeo = new THREE.BoxGeometry(0.06, 0.06, 0.06);
    this.shellGeo = new THREE.CylinderGeometry(0.011, 0.011, 0.045, 8);
    this.brassMat = new THREE.MeshStandardMaterial({ color: 0xeab308, metalness: 0.92, roughness: 0.24 });
    this.shotgunShellMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, metalness: 0.2, roughness: 0.48 });

    // Planted / dropped C4 prop (same model the operators carry and plant)
    this.bombGroup = new THREE.Group();
    this.c4Prop = createC4Model({ withLight: true });
    this.c4Prop.setDisplay('*******');
    this.c4LedMat = this.c4Prop.ledMat;
    this.c4Light = this.c4Prop.light;
    this.bombGroup.add(this.c4Prop.group);
    this.bombGroup.visible = false;
    this.scene.add(this.bombGroup);

    // State
    this.active = false; // false = attract menu orbit
    this.paused = false;
    this.isMultiplayer = false;
    this.isRoomHost = false;
    this.network = null;
    this.roomConfig = null;
    this.mode = 'defusal';
    this.difficulty = 'medium';
    this.teamSize = 4;
    this.phase = 'live';
    this.phaseTimer = 0;
    this.roundTimer = 105;
    this.round = 1;
    this.score = { ct: 0, t: 0 };
    this.winRounds = 7;
    this.winKills = 30;
    this.killFeed = [];
    this.roundBanner = null;
    this.matchResult = null;
    this.bomb = { state: 'carried', carrierId: null, site: null, x: 0, y: 0, z: 0, timer: 40 };
    this.bombBeepAccum = 0;

    // Entities: id -> { data, model, interpPos }
    this.remoteEntities = new Map();
    this.localBots = new Map(); // used in Solo AND by MP Host when botFill is enabled

    // Local Player State
    this.local = {
      id: 'local',
      name: 'Player',
      team: 'ct',
      x: 0,
      y: 0,
      z: -30,
      vx: 0,
      vy: 0,
      vz: 0,
      yaw: 0,
      pitch: 0,
      targetYaw: 0,
      targetPitch: 0,
      crouch: false,
      grounded: true,
      alive: true,
      hp: 100,
      armor: 100,
      money: 3200,
      kills: 0,
      deaths: 0,
      score: 0,
      hasBomb: false,
      respawnAt: 0,
      loadout: getDefaultLoadout('ct'),
      activeSlot: 'primary',
      prevSlot: 'secondary',
      ammo: {
        m4a1: getStartingAmmo('m4a1'),
        ak47: getStartingAmmo('ak47'),
        awp: getStartingAmmo('awp'),
        mp5: getStartingAmmo('mp5'),
        deagle: getStartingAmmo('deagle'),
        knife: { mag: -1, reserve: -1 },
        hegrenade: { mag: 1, reserve: 0 },
      },
      fireCooldown: 0,
      reloading: false,
      reloadTimer: 0,
      ammoCommitted: false,
      shotIndex: 0,
      lastShotTime: -10,
      spread: 0,
      recoilPitchOffset: 0,
      recoilYawOffset: 0,
      adsLevel: 0, // 0, 1, 2 (sniper double zoom)
      useProgress: 0,
      useAction: null,
      eyeHeight: PLAYER_CONSTANTS.eyeStand,
      stepTimer: 0,
      walkBobPhase: 0,
      landDip: 0,
      wasGrounded: true,
      prevVy: 0,
      grenadeCharging: false,
      grenadeCharge: 0,
      hitmarker: 0,
      hitmarkerHead: false,
      damageFlash: 0,
      damageAngle: 0,
      screenShake: 0,
      killFlash: 0,
    };

    // Live 3D grenade trajectory arc preview + ground landing ring
    this.trajPoints = new Float32Array(26 * 3);
    const trajGeo = new THREE.BufferGeometry();
    trajGeo.setAttribute('position', new THREE.BufferAttribute(this.trajPoints, 3));
    this.trajLine = new THREE.Line(
      trajGeo,
      new THREE.LineDashedMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.85, dashSize: 0.35, gapSize: 0.22 })
    );
    this.trajLine.visible = false;
    this.scene.add(this.trajLine);
    this.trajMarker = new THREE.Mesh(
      new THREE.RingGeometry(0.28, 0.42, 24),
      new THREE.MeshBasicMaterial({ color: 0xef4444, transparent: true, opacity: 0.78, side: THREE.DoubleSide })
    );
    this.trajMarker.rotation.x = -Math.PI / 2;
    this.trajMarker.visible = false;
    this.scene.add(this.trajMarker);

    // Controls / Input State
    this.keys = new Set();
    this.mouseDown = false;
    this.pointerLocked = false;
    this.settings = {
      mouseSens: 1.0,
      touchSens: 1.25,
      invertY: false,
      quality: 'high',
    };
    this.touchInput = {
      moveX: 0,
      moveY: 0,
      firing: false,
      crouching: false,
      using: false,
    };

    this.netSendAccum = 0;
    this.hudEmitAccum = 0;
    this.elapsed = 0;
    this.lastFrame = performance.now();
    this.rafId = null;

    this._bindEvents();
    this._loop();
  }

  _bindEvents() {
    this._onResize = () => {
      const w = this.container.clientWidth || window.innerWidth;
      const h = Math.max(1, this.container.clientHeight || window.innerHeight);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.weaponCamera.aspect = w / h;
      this.weaponCamera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
    };
    window.addEventListener('resize', this._onResize);

    this._onKeyDown = (e) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Tab'].includes(e.code)) {
        if (this.active && !this.paused) e.preventDefault();
      }
      this.keys.add(e.code);
      if (!this.active || this.paused) return;

      if (e.code === 'Digit1') this.selectWeapon('ak47');
      else if (e.code === 'Digit2') this.selectWeapon('shotgun');
      else if (e.code === 'Digit3') this.selectWeapon('awp');
      else if (e.code === 'Digit4') this.selectWeapon('deagle');
      else if (e.code === 'Digit5') this.selectWeapon('knife');
      else if (e.code === 'Digit6' || e.code === 'KeyG') this.selectWeapon('hegrenade');
      else if (e.code === 'KeyQ') this.quickSwap();
      else if (e.code === 'KeyR') this.startReload();
      else if (e.code === 'KeyB') this.onEvent('toggleBuy');
      else if (e.code === 'Space') this.triggerJump();
    };

    this._onKeyUp = (e) => {
      this.keys.delete(e.code);
    };

    this._onMouseMove = (e) => {
      if (!this.active || this.paused) return;
      // Support both Pointer Lock AND fallback drag-aim if Pointer Lock isn't active yet
      if (!this.pointerLocked && !this.mouseDown) return;
      const mx = clamp(e.movementX || 0, -140, 140);
      const my = clamp(e.movementY || 0, -140, 140);
      if (mx === 0 && my === 0) return;
      const w = WEAPONS[this.getActiveWeaponId()];
      const scale =
        this.local.adsLevel === 2 && w?.isSniper ? 0.18 :
        this.local.adsLevel === 1 && w?.isSniper ? 0.34 :
        this.local.adsLevel > 0 ? 0.62 : 1.0;
      const sens = 0.0028 * this.settings.mouseSens * scale;
      // Direct 1:1 instant mouse -> camera & gun response (zero smoothing lag!)
      this.local.yaw -= mx * sens;
      const dy = this.settings.invertY ? -my : my;
      this.local.pitch = clamp(this.local.pitch - dy * sens, -1.48, 1.48);
      this.local.targetYaw = this.local.yaw;
      this.local.targetPitch = this.local.pitch;
    };

    this._onMouseDown = (e) => {
      if (!this.active || this.paused) return;
      if (e.target !== this.renderer.domElement) return;
      soundEngine.unlock();
      // Always request Pointer Lock on desktop/laptop mouse clicks (even on touchscreen laptops!)
      if (!this.pointerLocked && e.pointerType !== 'touch') {
        this.requestPointerLock();
      }
      if (e.button === 0) {
        this.mouseDown = true;
        if (!this.pointerLocked) return;
        if (this.getActiveWeaponId() === 'hegrenade') {
          this.startGrenadeHold();
        } else {
          this.tryFire();
        }
      } else if (e.button === 2) {
        this.toggleAds();
      }
    };

    this._onMouseUp = (e) => {
      if (e.button === 0) {
        this.mouseDown = false;
        if (this.local.grenadeCharging) {
          this.releaseGrenadeThrow();
        }
      }
    };

    this._onWheel = (e) => {
      if (!this.active || this.paused) return;
      const order = ['ak47', 'shotgun', 'awp', 'deagle', 'knife', 'hegrenade'].filter(
        (id) => id !== 'hegrenade' || (this.local.ammo.hegrenade?.mag || 0) > 0
      );
      const cur = this.getActiveWeaponId();
      const idx = Math.max(0, order.indexOf(cur));
      const next = order[(idx + (e.deltaY > 0 ? 1 : order.length - 1)) % order.length];
      this.selectWeapon(next);
    };

    this._onPointerLockChange = () => {
      const locked = document.pointerLockElement === this.renderer.domElement;
      this.pointerLocked = locked;
      this.onEvent('pointerLock', locked);
    };

    this._onContextMenu = (e) => {
      if (this.active) e.preventDefault();
    };

    this._onBlur = () => {
      this.keys.clear();
      this.mouseDown = false;
    };

    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('blur', this._onBlur);
    window.addEventListener('mousemove', this._onMouseMove);
    window.addEventListener('mousedown', this._onMouseDown);
    window.addEventListener('mouseup', this._onMouseUp);
    window.addEventListener('wheel', this._onWheel, { passive: true });
    document.addEventListener('pointerlockchange', this._onPointerLockChange);
    this.renderer.domElement.addEventListener('contextmenu', this._onContextMenu);
  }

  requestPointerLock() {
    try {
      this.renderer.domElement.requestPointerLock?.();
    } catch {
      // Mobile browsers don't use pointer lock
    }
  }

  exitPointerLock() {
    try {
      if (document.pointerLockElement) document.exitPointerLock?.();
    } catch {
      // ignore
    }
  }

  setPaused(p) {
    this.paused = !!p;
    this.mouseDown = false;
    this.touchInput.firing = false;
    if (p) {
      this.cancelGrenadeHold();
      this.exitPointerLock();
    }
  }

  updateSettings(partial) {
    Object.assign(this.settings, partial);
    if (partial.quality) {
      const isLow = partial.quality === 'low';
      this.renderer.setPixelRatio(isLow ? 1.0 : Math.min(window.devicePixelRatio || 1, 1.85));
      this.renderer.shadowMap.enabled = !isLow;
    }
  }

  // ---- TOUCH / MOBILE INPUT API ----
  setTouchMove(x, y) {
    this.touchInput.moveX = clamp(x, -1, 1);
    this.touchInput.moveY = clamp(y, -1, 1);
  }

  addTouchLook(dx, dy) {
    if (!this.active || this.paused) return;
    const cx = clamp(dx || 0, -70, 70);
    const cy = clamp(dy || 0, -70, 70);
    const w = WEAPONS[this.getActiveWeaponId()];
    const scale =
      this.local.adsLevel === 2 && w?.isSniper ? 0.2 :
      this.local.adsLevel === 1 && w?.isSniper ? 0.34 :
      this.local.adsLevel > 0 ? 0.6 : 1.0;
    const sens = 0.0045 * this.settings.touchSens * scale;
    this.local.yaw -= cx * sens;
    const ySign = this.settings.invertY ? -1 : 1;
    this.local.pitch = clamp(this.local.pitch - cy * sens * ySign, -1.48, 1.48);
    this.local.targetYaw = this.local.yaw;
    this.local.targetPitch = this.local.pitch;
  }

  setTouchFire(down) {
    soundEngine.unlock();
    this.touchInput.firing = !!down;
    if (this.getActiveWeaponId() === 'hegrenade') {
      if (down) this.startGrenadeHold();
      else if (this.local.grenadeCharging) this.releaseGrenadeThrow();
      return;
    }
    if (down) this.tryFire();
  }

  setTouchCrouch(down) {
    this.touchInput.crouching = !!down;
  }

  setTouchUse(down) {
    this.touchInput.using = !!down;
  }

  setDifficulty(level) {
    this.difficulty = normalizeDifficulty(level);
  }

  // ---- MATCH LIFECYCLE ----
  startSoloMatch({ playerName = 'Operator', team = 'ct', mode = 'defusal', difficulty = 'medium', teamSize = 4 }) {
    this.clearEntities();
    this.isMultiplayer = false;
    this.isRoomHost = true;
    this.network = null;
    this.mode = mode === 'tdm' ? 'tdm' : 'defusal';
    this.difficulty = normalizeDifficulty(difficulty);
    this.teamSize = clamp(teamSize, 2, 5);
    this.winRounds = GAME_MODES.defusal.winRounds;
    this.winKills = GAME_MODES.tdm.winKills;
    this.round = 1;
    this.score = { ct: 0, t: 0 };
    this.killFeed = [];
    this.matchResult = null;
    this.roundBanner = null;

    this.local.id = 'local';
    this.local.name = playerName || 'Operator';
    this.local.team = team === 't' ? 't' : 'ct';
    this.local.kills = 0;
    this.local.deaths = 0;
    this.local.score = 0;
    this.local.money = GAME_MODES[this.mode].startMoney;
    this.local.loadout = getDefaultLoadout(this.local.team);
    this._resetLocalAmmo();

    this._spawnSoloBots();
    this._startLocalRound(true);

    this.active = true;
    this.paused = false;
    this.viewModel.setVisible(true);
    this.viewModel.setWeapon(this.getActiveWeaponId(), this.local.team);
    soundEngine.playRoundWin();
    this._emitHud();
  }

  startMultiplayerMatch(network, room, myId) {
    this.clearEntities();
    this.isMultiplayer = true;
    this.network = network;
    this.roomConfig = room;
    this.isRoomHost = room.hostId === myId;
    this.mode = room.mode === 'tdm' ? 'tdm' : 'defusal';
    this.difficulty = normalizeDifficulty(room.difficulty || 'medium');
    this.teamSize = room.teamSize || 4;
    this.winRounds = room.winRounds || 7;
    this.winKills = room.winKills || 30;
    this.round = 1;
    this.score = { ct: 0, t: 0 };
    this.killFeed = [];
    this.matchResult = null;
    this.roundBanner = null;

    const me = room.players.find((p) => p.id === myId);
    this.local.id = myId;
    this.local.name = me?.name || 'Operator';
    this.local.team = me?.team || 'ct';
    this.local.kills = 0;
    this.local.deaths = 0;
    this.local.score = 0;
    this.local.money = GAME_MODES[this.mode].startMoney;
    this.local.loadout = getDefaultLoadout(this.local.team);
    this._resetLocalAmmo();
    const sp = SPAWNS[this.local.team][0];
    this._placeLocalAt(sp);

    if (this.isRoomHost && room.botFill) {
      this._spawnMpFillBots(room);
    }

    this.active = true;
    this.paused = false;
    this.viewModel.setVisible(true);
    this.viewModel.setWeapon(this.getActiveWeaponId(), this.local.team);
    this._emitHud();
  }

  stopMatch() {
    this.active = false;
    this.paused = false;
    this.mouseDown = false;
    this.touchInput.firing = false;
    this.exitPointerLock();
    this.clearEntities();
    this.viewModel.setVisible(false);
    this.cancelGrenadeHold();
    this.bombGroup.visible = false;
    this.camera.fov = 76;
    this.camera.updateProjectionMatrix();
  }

  clearEntities() {
    for (const entry of this.remoteEntities.values()) {
      this.scene.remove(entry.model.root);
      entry.model.dispose();
    }
    this.remoteEntities.clear();
    for (const entry of this.localBots.values()) {
      this.scene.remove(entry.model.root);
      entry.model.dispose();
    }
    this.localBots.clear();
    for (const g of this.grenades) this.effectsGroup.remove(g.mesh);
    this.grenades = [];
  }

  _spawnSoloBots() {
    const myTeam = this.local.team;
    const otherTeam = myTeam === 'ct' ? 't' : 'ct';
    let botIdx = 0;
    // Allies
    for (let i = 1; i < this.teamSize; i++) {
      const sp = SPAWNS[myTeam][i % SPAWNS[myTeam].length];
      const bot = createBotEntity(`bot_${myTeam}_${i}`, myTeam, botIdx++, sp, this.difficulty);
      const model = createOperatorModel(myTeam, bot.name);
      model.root.position.set(bot.x, bot.y, bot.z);
      model.setWeapon(bot.weapon);
      this.scene.add(model.root);
      this.localBots.set(bot.id, { data: bot, model });
    }
    // Enemies
    for (let i = 0; i < this.teamSize; i++) {
      const sp = SPAWNS[otherTeam][i % SPAWNS[otherTeam].length];
      const bot = createBotEntity(`bot_${otherTeam}_${i}`, otherTeam, botIdx++, sp, this.difficulty);
      const model = createOperatorModel(otherTeam, bot.name);
      model.root.position.set(bot.x, bot.y, bot.z);
      model.setWeapon(bot.weapon);
      this.scene.add(model.root);
      this.localBots.set(bot.id, { data: bot, model });
    }
  }

  _spawnMpFillBots(room) {
    let ctCount = room.players.filter((p) => p.team === 'ct').length;
    let tCount = room.players.filter((p) => p.team === 't').length;
    let idx = 0;
    while (ctCount < this.teamSize) {
      const sp = SPAWNS.ct[ctCount % SPAWNS.ct.length];
      const bot = createBotEntity(`mpbot_ct_${ctCount}`, 'ct', idx++, sp, this.difficulty);
      const model = createOperatorModel('ct', bot.name);
      model.root.position.set(bot.x, bot.y, bot.z);
      model.setWeapon(bot.weapon);
      this.scene.add(model.root);
      this.localBots.set(bot.id, { data: bot, model });
      ctCount++;
    }
    while (tCount < this.teamSize) {
      const sp = SPAWNS.t[tCount % SPAWNS.t.length];
      const bot = createBotEntity(`mpbot_t_${tCount}`, 't', idx++, sp, this.difficulty);
      const model = createOperatorModel('t', bot.name);
      model.root.position.set(bot.x, bot.y, bot.z);
      model.setWeapon(bot.weapon);
      this.scene.add(model.root);
      this.localBots.set(bot.id, { data: bot, model });
      tCount++;
    }
  }

  _resetLocalAmmo() {
    this.local.ammo = {
      ak47: getStartingAmmo('ak47'),
      m4a1: getStartingAmmo('m4a1'),
      shotgun: getStartingAmmo('shotgun'),
      awp: getStartingAmmo('awp'),
      mp5: getStartingAmmo('mp5'),
      deagle: getStartingAmmo('deagle'),
      knife: { mag: -1, reserve: -1 },
      hegrenade: { mag: 1, reserve: 0 },
    };
  }

  _placeLocalAt(sp) {
    this.local.x = sp.x;
    this.local.y = sp.y;
    this.local.z = sp.z;
    this.local.vx = 0;
    this.local.vy = 0;
    this.local.vz = 0;
    this.local.yaw = sp.yaw;
    this.local.pitch = 0;
    this.local.targetYaw = sp.yaw;
    this.local.targetPitch = 0;
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.set(0, sp.yaw, 0);
    this.local.hp = 100;
    this.local.armor = 100;
    this.local.alive = true;
    this.local.reloading = false;
    this.local.adsLevel = 0;
    this.local.spread = 0;
    this.local.recoilPitchOffset = 0;
    this.local.recoilYawOffset = 0;
    this.cancelGrenadeHold();
  }

  _startLocalRound(first = false) {
    const cfg = GAME_MODES[this.mode];
    if (!first) this.round += 1;
    this.phase = this.mode === 'defusal' ? 'buy' : 'live';
    this.phaseTimer = this.mode === 'defusal' ? 6.0 : cfg.roundTime; // crisp 6s solo buy
    this.roundTimer = cfg.roundTime;
    this.roundBanner = null;
    this.bomb = { state: 'carried', carrierId: null, site: null, x: 0, y: 0, z: 0, timer: cfg.bombTimer };
    this.bombGroup.visible = false;

    let ctIdx = 0;
    let tIdx = 0;
    const mySp = this.local.team === 'ct' ? SPAWNS.ct[ctIdx++] : SPAWNS.t[tIdx++];
    this._placeLocalAt(mySp);
    this.local.hasBomb = false;
    this.local.ammo.hegrenade = { mag: 1, reserve: 0 };
    // Refill current guns' mags on new round
    const prim = this.local.loadout.primary;
    this.local.ammo[prim] = getStartingAmmo(prim);
    this.local.ammo.deagle = getStartingAmmo('deagle');
    this.local.activeSlot = 'primary';
    this.viewModel.setWeapon(prim, this.local.team);

    const tList = [];
    if (this.local.team === 't') tList.push(this.local);
    for (const { data: bot } of this.localBots.values()) {
      const sp = bot.team === 'ct' ? SPAWNS.ct[ctIdx++ % SPAWNS.ct.length] : SPAWNS.t[tIdx++ % SPAWNS.t.length];
      bot.x = sp.x; bot.y = sp.y; bot.z = sp.z; bot.yaw = sp.yaw; bot.pitch = 0;
      bot.hp = 100; bot.armor = 100; bot.alive = true; bot.hasBomb = false;
      bot.path = []; bot.repathTimer = 0; bot.plantProgress = 0; bot.defuseProgress = 0; bot.action = null;
      bot.preferredSite = Math.random() > 0.5 ? 'A' : 'B';
      if (bot.team === 't') tList.push(bot);
    }

    if (this.mode === 'defusal' && tList.length > 0) {
      // Give bomb to player if T so player can experience planting immediately!
      const carrier = this.local.team === 't' ? this.local : tList[Math.floor(Math.random() * tList.length)];
      carrier.hasBomb = true;
      this.bomb.carrierId = carrier.id;
    }
  }

  _finishLocalRound(winner, reason) {
    if (this.phase === 'roundEnd' || this.phase === 'matchEnd') return;
    if (winner === 'ct' || winner === 't') this.score[winner] += 1;
    const cfg = GAME_MODES[this.mode];
    if (this.mode === 'defusal') {
      this.local.money = Math.min(16000, this.local.money + (winner === this.local.team ? cfg.roundWinMoney : cfg.roundLossMoney));
    }
    this.roundBanner = { winner, reason };
    if (winner === this.local.team) soundEngine.playRoundWin();
    else soundEngine.playRoundLoss();

    const over =
      this.mode === 'defusal'
        ? this.score.ct >= this.winRounds || this.score.t >= this.winRounds
        : true;
    if (over) {
      this.phase = 'matchEnd';
      this.matchResult = {
        winner: this.score.ct === this.score.t ? 'draw' : this.score.ct > this.score.t ? 'ct' : 't',
        reason,
        score: { ...this.score },
      };
      this.exitPointerLock();
    } else {
      this.phase = 'roundEnd';
      this.phaseTimer = 4.0;
    }
    this._emitHud();
  }

  // ---- NETWORK EVENT HANDLERS ----
  handleNetworkMessage(msg) {
    if (!this.active || !this.isMultiplayer) return;
    switch (msg.type) {
      case MSG_TYPES.EVENT_ROUND_START: {
        this.round = msg.round;
        this.phase = msg.phase;
        this.phaseTimer = msg.phaseTimer;
        this.roundTimer = msg.roundTimer;
        this.score = msg.score || this.score;
        this.bomb = msg.bomb || this.bomb;
        this.bombGroup.visible = false;
        this.roundBanner = null;
        this.matchResult = null;
        const me = msg.players?.find((p) => p.id === this.local.id);
        if (me) {
          this.local.team = me.team;
          this.local.money = me.money ?? this.local.money;
          this.local.hasBomb = !!me.hasBomb;
          this._placeLocalAt({ x: me.x, y: me.y, z: me.z, yaw: me.yaw || 0 });
          this._resetLocalAmmo();
          this.local.activeSlot = 'primary';
          this.local.loadout = getDefaultLoadout(me.team);
          this.viewModel.setWeapon(this.getActiveWeaponId(), me.team);
        }
        soundEngine.playRoundWin();
        break;
      }

      case MSG_TYPES.SNAPSHOT: {
        this.phase = msg.phase;
        this.phaseTimer = msg.phaseTimer;
        this.roundTimer = msg.roundTimer;
        this.round = msg.round;
        if (msg.score) this.score = msg.score;
        if (msg.bomb) {
          this.bomb = msg.bomb;
          if (this.bomb.state === 'planted' || this.bomb.state === 'dropped') {
            this._showBombAt(this.bomb.x, this.bomb.y, this.bomb.z, this.bomb.yaw);
          } else {
            this.bombGroup.visible = false;
          }
        }

        const seen = new Set();
        const allRemote = [...(msg.players || []), ...(msg.bots || [])];
        for (const p of allRemote) {
          if (p.id === this.local.id) {
            this.local.hp = p.hp;
            this.local.armor = p.armor;
            this.local.kills = p.kills;
            this.local.deaths = p.deaths;
            this.local.score = p.score;
            this.local.money = p.money ?? this.local.money;
            this.local.hasBomb = !!p.hasBomb;
            if (!this.local.alive && p.alive) {
              // Respawned in TDM
              this._placeLocalAt({ x: p.x, y: p.y, z: p.z, yaw: p.yaw || 0 });
              this._resetLocalAmmo();
            } else {
              this.local.alive = p.alive;
            }
            continue;
          }
          // Host drives its own localBots directly
          if (this.isRoomHost && p.isBot && this.localBots.has(p.id)) {
            const b = this.localBots.get(p.id).data;
            b.hp = p.hp;
            b.armor = p.armor;
            b.alive = p.alive;
            b.kills = p.kills;
            b.deaths = p.deaths;
            b.score = p.score;
            continue;
          }
          seen.add(p.id);
          let entry = this.remoteEntities.get(p.id);
          if (!entry) {
            const model = createOperatorModel(p.team, p.name);
            model.root.position.set(p.x, p.y, p.z);
            this.scene.add(model.root);
            entry = { data: { ...p }, model, tx: p.x, ty: p.y, tz: p.z, tyaw: p.yaw, tpitch: p.pitch || 0 };
            this.remoteEntities.set(p.id, entry);
          } else {
            entry.data = { ...p };
            entry.tx = p.x;
            entry.ty = p.y;
            entry.tz = p.z;
            entry.tyaw = p.yaw;
            entry.tpitch = p.pitch || 0;
          }
        }
        for (const [id, entry] of this.remoteEntities.entries()) {
          if (!seen.has(id)) {
            this.scene.remove(entry.model.root);
            entry.model.dispose();
            this.remoteEntities.delete(id);
          }
        }
        break;
      }

      case MSG_TYPES.EVENT_FIRE: {
        const shooter = this.remoteEntities.get(msg.shooterId) || this.localBots.get(msg.shooterId);
        if (shooter) {
          shooter.model.triggerFlash();
          const dist = Math.hypot(shooter.data.x - this.local.x, shooter.data.z - this.local.z);
          soundEngine.playShot(msg.weapon, dist);
        }
        if (msg.ox !== undefined && msg.hx !== undefined) {
          this.spawnTracer(msg.ox, msg.oy, msg.oz, msg.hx, msg.hy, msg.hz, WEAPONS[msg.weapon]?.tracerColor || 0xffd27d);
          if (msg.hitType === 'world') this.spawnImpact(msg.hx, msg.hy, msg.hz, false);
          else if (msg.hitType === 'player') this.spawnImpact(msg.hx, msg.hy, msg.hz, true);
        }
        break;
      }

      case MSG_TYPES.EVENT_DAMAGE: {
        if (msg.targetId === this.local.id) {
          this.local.damageFlash = 0.65;
          this.local.screenShake = Math.min(0.18, this.local.screenShake + 0.08);
          soundEngine.playHurt();
        } else {
          const r = this.remoteEntities.get(msg.targetId) || this.localBots.get(msg.targetId);
          r?.model.triggerHurt();
        }
        if (msg.attackerId === this.local.id) {
          this.local.hitmarker = 0.24;
          this.local.hitmarkerHead = msg.hitZone === 'head';
          soundEngine.playHit(msg.hitZone === 'head');
        }
        break;
      }

      case MSG_TYPES.EVENT_KILL: {
        this.killFeed.unshift(msg);
        if (this.killFeed.length > 6) this.killFeed.pop();
        if (msg.killerId === this.local.id) {
          this.local.hitmarker = 0.34;
          this.local.hitmarkerHead = !!msg.headshot;
          this.local.killFlash = 0.45;
          soundEngine.playHit(msg.headshot);
          soundEngine.playKill();
        }
        if (msg.victimId === this.local.id) {
          this.local.alive = false;
          this.local.damageFlash = 0.9;
          this.local.adsLevel = 0;
          soundEngine.playHurt();
        }
        break;
      }

      case MSG_TYPES.EVENT_GRENADE: {
        this._spawnGrenade(msg.throwerId, msg.ox, msg.oy, msg.oz, msg.vx, msg.vy, msg.vz, false);
        break;
      }

      case MSG_TYPES.EVENT_EXPLODE: {
        this._spawnExplosionVisual(msg.x, msg.y, msg.z);
        break;
      }

      case MSG_TYPES.EVENT_BOMB: {
        if (msg.state === 'planted') {
          this.bomb.state = 'planted';
          this.bomb.site = msg.site;
          this.bomb.x = msg.x;
          this.bomb.y = msg.y;
          this.bomb.z = msg.z;
          this.bomb.timer = msg.timer || 40;
          this.bomb.yaw = msg.yaw || 0;
          this._showBombAt(msg.x, msg.y, msg.z, msg.yaw);
          this.roundBanner = { notice: 'The bomb has been planted.' };
          soundEngine.playPlant();
          setTimeout(() => {
            if (this.roundBanner?.notice) this.roundBanner = null;
          }, 2600);
        } else if (msg.state === 'defused') {
          this.bombGroup.visible = false;
          soundEngine.playDefuse();
        } else if (msg.state === 'exploded') {
          this.bombGroup.visible = false;
          this._spawnExplosionVisual(msg.x, msg.y, msg.z, 2.2);
        }
        break;
      }

      case MSG_TYPES.EVENT_ROUND_END: {
        this.phase = 'roundEnd';
        this.score = msg.score || this.score;
        this.roundBanner = { winner: msg.winner, reason: msg.reason };
        if (msg.winner === this.local.team) soundEngine.playRoundWin();
        else soundEngine.playRoundLoss();
        break;
      }

      case MSG_TYPES.EVENT_MATCH_END: {
        this.phase = 'matchEnd';
        this.score = msg.score || this.score;
        this.matchResult = { winner: msg.winner, reason: msg.reason, score: { ...this.score } };
        this.exitPointerLock();
        break;
      }

      default:
        break;
    }
  }

  // ---- WEAPON & BUY ACTIONS ----
  getActiveWeaponId() {
    return this.local.loadout[this.local.activeSlot] || 'knife';
  }

  switchSlot(slot) {
    if (!this.local.alive) return;
    if (slot === this.local.activeSlot) return;
    const wId = this.local.loadout[slot];
    if (!wId) return;
    if (slot === 'grenade' && (this.local.ammo.hegrenade?.mag || 0) <= 0) return;
    this.local.prevSlot = this.local.activeSlot;
    this.local.activeSlot = slot;
    this.local.reloading = false;
    this.local.reloadTimer = 0;
    this.local.adsLevel = 0;
    this.cancelGrenadeHold();
    this.viewModel.cancelReload();
    this.viewModel.setWeapon(wId, this.local.team);
    soundEngine.playClick();
  }

  // Instant gun selector (AK-47, Shotgun, Sniper, Deagle, Knife, HE, M4A1, MP5)
  selectWeapon(weaponId) {
    if (!this.local.alive) return;
    const w = WEAPONS[weaponId];
    if (!w) return;
    if (weaponId === 'hegrenade' && (this.local.ammo.hegrenade?.mag || 0) <= 0) return;
    if (!this.local.ammo[weaponId]) {
      this.local.ammo[weaponId] = getStartingAmmo(weaponId);
    }
    this.local.prevSlot = this.local.activeSlot;
    if (w.slot === 1) {
      this.local.loadout.primary = weaponId;
      this.local.activeSlot = 'primary';
    } else if (w.slot === 2) {
      this.local.loadout.secondary = weaponId;
      this.local.activeSlot = 'secondary';
    } else if (w.slot === 3) {
      this.local.activeSlot = 'melee';
    } else if (w.slot === 4) {
      this.local.activeSlot = 'grenade';
    }
    this.local.reloading = false;
    this.local.reloadTimer = 0;
    this.local.adsLevel = 0;
    this.cancelGrenadeHold();
    this.viewModel.cancelReload();
    this.viewModel.setWeapon(weaponId, this.local.team);
    soundEngine.playClick();
  }

  quickSwap() {
    this.switchSlot(this.local.prevSlot || 'secondary');
  }

  toggleAds() {
    if (!this.local.alive) return;
    const w = WEAPONS[this.getActiveWeaponId()];
    if (!w || w.category === 'melee' || w.category === 'grenade') return;
    if (w.isSniper) {
      this.local.adsLevel = (this.local.adsLevel + 1) % 3;
    } else {
      this.local.adsLevel = this.local.adsLevel === 0 ? 1 : 0;
    }
    soundEngine.playClick();
  }

  startReload() {
    if (!this.local.alive || this.local.reloading) return;
    const wId = this.getActiveWeaponId();
    const w = WEAPONS[wId];
    if (!w || w.magSize <= 0) return;
    const ammo = this.local.ammo[wId];
    if (!ammo || ammo.mag >= w.magSize || ammo.reserve <= 0) return;
    this.local.reloading = true;
    this.local.reloadTimer = w.reloadTime;
    this.local.ammoCommitted = false;
    this.local.adsLevel = 0;
    this.viewModel.triggerReload();
    soundEngine.playReload();
  }

  buyItem(itemId) {
    if (!this.local.alive) return false;
    if (itemId === 'kevlar') {
      if (this.mode !== 'tdm' && this.local.money < 1000) return false;
      if (this.mode !== 'tdm') this.local.money -= 1000;
      this.local.armor = 100;
      if (this.isMultiplayer) this.network?.send({ type: MSG_TYPES.BUY_WEAPON, item: 'kevlar' });
      soundEngine.playClick();
      return true;
    }
    const w = WEAPONS[itemId];
    if (!w) return false;
    if (this.mode !== 'tdm' && this.local.money < w.price) return false;
    if (this.mode !== 'tdm') this.local.money -= w.price;

    if (w.slot === 1) {
      this.local.loadout.primary = w.id;
      this.local.activeSlot = 'primary';
    } else if (w.slot === 2) {
      this.local.loadout.secondary = w.id;
      this.local.activeSlot = 'secondary';
    } else if (w.slot === 4) {
      this.local.loadout.grenade = 'hegrenade';
    }
    this.local.ammo[w.id] = getStartingAmmo(w.id);
    this.local.reloading = false;
    this.viewModel.setWeapon(this.getActiveWeaponId(), this.local.team);
    if (this.isMultiplayer) this.network?.send({ type: MSG_TYPES.BUY_WEAPON, item: w.id });
    soundEngine.playClick();
    return true;
  }

  triggerJump() {
    if (!this.local.alive || !this.local.grounded) return;
    this.local.vy = PLAYER_CONSTANTS.jumpSpeed;
    this.local.grounded = false;
  }

  // ---- GRENADE HOLD & RELEASE THROW ----
  startGrenadeHold() {
    if (!this.active || this.paused || !this.local.alive) return;
    if (this.phase === 'roundEnd' || this.phase === 'matchEnd') return;
    if (this.local.fireCooldown > 0) return;
    if ((this.local.ammo.hegrenade?.mag || 0) <= 0) return;
    if (this.local.grenadeCharging) return;
    this.local.grenadeCharging = true;
    this.local.grenadeCharge = 0.08;
    soundEngine.playPinPull();
  }

  cancelGrenadeHold() {
    this.local.grenadeCharging = false;
    this.local.grenadeCharge = 0;
    if (this.trajLine) this.trajLine.visible = false;
    if (this.trajMarker) this.trajMarker.visible = false;
  }

  _computeGrenadeLaunch(charge) {
    const dir = new THREE.Vector3();
    this.camera.getWorldDirection(dir);
    const ox = this.local.x + dir.x * 0.55;
    const oy = this.local.y + this.local.eyeHeight - 0.1 + dir.y * 0.4;
    const oz = this.local.z + dir.z * 0.55;
    // Short tap = gentle lob (10.5 m/s), full hold = strong long throw (26 m/s)
    const speed = 10.5 + clamp(charge, 0, 1) * 15.5;
    const lift = 2.6 + clamp(charge, 0, 1) * 3.4;
    return {
      ox, oy, oz,
      vx: dir.x * speed,
      vy: dir.y * speed + lift,
      vz: dir.z * speed,
    };
  }

  _updateGrenadeTrajectoryPreview() {
    if (!this.local.grenadeCharging || !this.local.alive || this.getActiveWeaponId() !== 'hegrenade') {
      this.trajLine.visible = false;
      this.trajMarker.visible = false;
      return;
    }
    const { ox, oy, oz, vx, vy, vz } = this._computeGrenadeLaunch(this.local.grenadeCharge);
    let x = ox, y = oy, z = oz;
    let cvx = vx, cvy = vy, cvz = vz;
    const stepDt = 0.055;
    let landed = false;
    let landX = x, landY = y, landZ = z;
    let landNx = 0, landNy = 1, landNz = 0;

    for (let i = 0; i < 26; i++) {
      this.trajPoints[i * 3] = x;
      this.trajPoints[i * 3 + 1] = y;
      this.trajPoints[i * 3 + 2] = z;
      if (landed) continue;

      cvy -= 18 * stepDt;
      const nx = x + cvx * stepDt;
      const ny = y + cvy * stepDt;
      const nz = z + cvz * stepDt;
      const dx = nx - x, dy = ny - y, dz = nz - z;
      const d = Math.hypot(dx, dy, dz);
      if (d > 0.001) {
        const hit = raycastWorld(x, y, z, dx / d, dy / d, dz / d, d + 0.08);
        if (hit) {
          x = hit.x + hit.nx * 0.06;
          y = hit.y + hit.ny * 0.06;
          z = hit.z + hit.nz * 0.06;
          landX = x; landY = y; landZ = z;
          landNx = hit.nx; landNy = hit.ny; landNz = hit.nz;
          landed = true;
          continue;
        }
      }
      x = nx; y = ny; z = nz;
      landX = x; landY = y; landZ = z;
    }

    this.trajLine.geometry.attributes.position.needsUpdate = true;
    this.trajLine.computeLineDistances();
    this.trajLine.visible = true;

    this.trajMarker.position.set(landX + landNx * 0.03, landY + landNy * 0.03, landZ + landNz * 0.03);
    this.trajMarker.lookAt(landX + landNx * 2, landY + landNy * 2, landZ + landNz * 2);
    this.trajMarker.visible = true;
  }

  releaseGrenadeThrow() {
    if (!this.local.grenadeCharging) return;
    const charge = this.local.grenadeCharge;
    this.cancelGrenadeHold();
    if (!this.local.alive || this.getActiveWeaponId() !== 'hegrenade') return;
    if ((this.local.ammo.hegrenade?.mag || 0) <= 0) return;

    this.local.ammo.hegrenade.mag = 0;
    const { ox, oy, oz, vx, vy, vz } = this._computeGrenadeLaunch(charge);
    this._spawnGrenade(this.local.id, ox, oy, oz, vx, vy, vz, true);
    if (this.isMultiplayer) {
      this.network?.send({ type: MSG_TYPES.PLAYER_GRENADE, ox, oy, oz, vx, vy, vz });
    }
    soundEngine.playThrow();
    this.local.fireCooldown = 0.45;
    this.selectWeapon('ak47');
  }

  tryFire() {
    if (!this.active || this.paused || !this.local.alive) return;
    if (this.phase === 'roundEnd' || this.phase === 'matchEnd') return;
    if (this.local.fireCooldown > 0 || this.local.reloading || this.local.actionActive) return;

    const wId = this.getActiveWeaponId();
    const w = WEAPONS[wId];
    if (!w) return;

    // Grenade uses hold-to-charge, release-to-throw!
    if (wId === 'hegrenade') {
      this.startGrenadeHold();
      return;
    }

    // Consume ammo
    if (w.magSize > 0) {
      const ammo = this.local.ammo[wId];
      if (!ammo || ammo.mag <= 0) {
        this.startReload();
        return;
      }
      ammo.mag -= 1;
      if (ammo.mag === 0 && ammo.reserve > 0) {
        setTimeout(() => {
          if (this.local.alive && this.getActiveWeaponId() === wId) this.startReload();
        }, 120);
      }
    }

    this.local.fireCooldown = w.fireRate;
    soundEngine.playShot(wId, 0);
    this.viewModel.triggerFire(wId === 'awp' ? 2.1 : wId === 'shotgun' ? 1.9 : wId === 'deagle' ? 1.5 : 1.0);
    // Eject spinning brass/red shell casing from weapon breech
    if (wId !== 'knife' && wId !== 'hegrenade') {
      this._ejectShellCasing(wId === 'shotgun');
    }

    // Direction with spread (multi-pellet loop supports shotgun!)
    const speed = Math.hypot(this.local.vx, this.local.vz);
    const movingSpread = speed > 1.2 ? (w.spreadMove || 0.03) * Math.min(1, speed / 6.0) : 0;
    const baseSpread = this.local.adsLevel > 0 ? (w.spreadAds || 0.002) : (w.spreadBase || 0.01);
    const totalSpread = Math.min(w.spreadMax || 0.14, baseSpread + movingSpread + this.local.spread);
    const pellets = w.pellets || 1;

    const ox = this.camera.position.x;
    const oy = this.camera.position.y;
    const oz = this.camera.position.z;
    const baseDir = new THREE.Vector3();
    this.camera.getWorldDirection(baseDir);
    let mPos = null;
    if (wId !== 'knife') {
      mPos = this.viewModel.getMuzzleWorldPos();
      mPos.applyQuaternion(this.camera.quaternion).add(this.camera.position);
    }

    const checkList = [];
    for (const entry of this.remoteEntities.values()) checkList.push(entry);
    for (const entry of this.localBots.values()) checkList.push(entry);

    let hitAny = false;
    let hitHead = false;
    for (let pi = 0; pi < pellets; pi++) {
      const dir = baseDir.clone();
      dir.x += (Math.random() - 0.5) * totalSpread * 2;
      dir.y += (Math.random() - 0.5) * totalSpread * 2;
      dir.z += (Math.random() - 0.5) * totalSpread * 2;
      dir.normalize();

      const worldHit = raycastWorld(ox, oy, oz, dir.x, dir.y, dir.z, w.range || 140);
      let maxDist = worldHit ? worldHit.distance : (w.range || 140);

      let bestHit = null;
      let bestEnt = null;
      for (const entry of checkList) {
        if (!entry.data.alive || entry.data.team === this.local.team) continue;
        const hit = rayVsEntity(ox, oy, oz, dir.x, dir.y, dir.z, entry.data, maxDist);
        if (hit && hit.distance < maxDist) {
          maxDist = hit.distance;
          bestHit = hit;
          bestEnt = entry;
        }
      }

      if (mPos) {
        const endX = bestHit ? bestHit.x : worldHit ? worldHit.x : ox + dir.x * (w.range || 90);
        const endY = bestHit ? bestHit.y : worldHit ? worldHit.y : oy + dir.y * (w.range || 90);
        const endZ = bestHit ? bestHit.z : worldHit ? worldHit.z : oz + dir.z * (w.range || 90);
        this.spawnTracer(mPos.x, mPos.y, mPos.z, endX, endY, endZ, w.tracerColor || 0xffd27d);
        if (this.isMultiplayer && pi === 0) {
          this.network?.send({
            type: MSG_TYPES.PLAYER_FIRE,
            weapon: wId,
            ox: mPos.x, oy: mPos.y, oz: mPos.z,
            hx: endX, hy: endY, hz: endZ,
            hitType: bestHit ? 'player' : worldHit ? 'world' : 'none',
          });
        }
      }

      if (bestHit && bestEnt) {
        hitAny = true;
        if (bestHit.zone === 'head') hitHead = true;
        this.spawnImpact(bestHit.x, bestHit.y, bestHit.z, true);
        bestEnt.model.triggerHurt();
        if (this.isMultiplayer) {
          this.network?.send({
            type: MSG_TYPES.PLAYER_HIT,
            targetId: bestEnt.data.id,
            weapon: wId,
            distance: bestHit.distance,
            hitZone: bestHit.zone,
          });
        } else {
          this._applyLocalDamage(this.local, bestEnt.data, wId, bestHit.distance, bestHit.zone);
        }
      } else if (worldHit) {
        this.spawnImpact(worldHit.x, worldHit.y, worldHit.z, false, worldHit.nx, worldHit.ny, worldHit.nz);
      }
    }

    if (hitAny) {
      this.local.hitmarker = 0.22;
      this.local.hitmarkerHead = hitHead;
      soundEngine.playHit(hitHead);
    }

    // Deterministic CS-style spray pattern + smooth auto-recovering recoil kick
    if (this.elapsed - this.local.lastShotTime > 0.35) {
      this.local.shotIndex = 0;
    }
    this.local.lastShotTime = this.elapsed;

    const adsRecoilMult = this.local.adsLevel > 0 ? 0.65 : 1.0;
    const akPattern = [
      { x: 0.0, y: 0.014 }, { x: 0.002, y: 0.019 }, { x: -0.003, y: 0.021 },
      { x: 0.005, y: 0.018 }, { x: 0.009, y: 0.013 }, { x: -0.011, y: 0.009 },
      { x: -0.013, y: 0.007 }, { x: 0.011, y: 0.006 }, { x: 0.012, y: 0.005 },
      { x: -0.010, y: 0.005 },
    ];
    let kickP;
    let kickY;
    if (wId === 'ak47' || wId === 'm4a1' || wId === 'mp5') {
      const pat = akPattern[Math.min(this.local.shotIndex, akPattern.length - 1)];
      const scale = wId === 'ak47' ? 1.0 : wId === 'm4a1' ? 0.78 : 0.6;
      kickP = pat.y * scale * adsRecoilMult;
      kickY = pat.x * scale * adsRecoilMult;
    } else {
      kickP = (w.recoilPitch || 0.012) * adsRecoilMult;
      kickY = (Math.random() - 0.5) * (w.recoilYaw || 0.005) * 2 * adsRecoilMult;
    }
    this.local.shotIndex++;
    this.local.recoilPitchOffset = clamp(this.local.recoilPitchOffset + kickP, -0.05, 0.16);
    this.local.recoilYawOffset = clamp(this.local.recoilYawOffset + kickY, -0.06, 0.06);
    this.local.spread = Math.min(w.spreadMax || 0.06, this.local.spread + (w.spreadShot || 0.006));
    this.local.screenShake = Math.min(0.06, this.local.screenShake + (wId === 'awp' ? 0.032 : wId === 'shotgun' ? 0.025 : 0.007));
  }

  _applyLocalDamage(attacker, target, weaponId, distance, hitZone) {
    if (!target.alive || attacker.team === target.team) return;
    let dmg = computeWeaponDamage(weaponId, distance, hitZone, (target.armor || 0) > 0);
    if (attacker.isBot) {
      const diff = getBotDifficultyConfig(this.difficulty);
      dmg = Math.max(2, Math.round(dmg * diff.damageMult));
    }
    target.hp = Math.max(0, target.hp - dmg);
    target.armor = Math.max(0, (target.armor || 0) - Math.round(dmg * 0.32));

    if (target.id === this.local.id) {
      this.local.damageFlash = 0.72;
      this.local.screenShake = Math.min(0.2, this.local.screenShake + 0.08);
      this.local.damageAngle = Math.atan2(attacker.x - this.local.x, attacker.z - this.local.z);
      soundEngine.playHurt();
    } else {
      const botEntry = this.localBots.get(target.id);
      botEntry?.model.triggerHurt();
    }

    if (target.hp <= 0) {
      target.alive = false;
      target.deaths = (target.deaths || 0) + 1;
      attacker.kills = (attacker.kills || 0) + 1;
      attacker.score = (attacker.score || 0) + (hitZone === 'head' ? 150 : 100);
      if (attacker.id === this.local.id) {
        this.local.killFlash = 0.45;
        this.local.money = Math.min(16000, this.local.money + (WEAPONS[weaponId]?.killReward || 300));
        soundEngine.playKill();
      }
      // Drop bomb if carrier died
      if (target.hasBomb && this.bomb.carrierId === target.id) {
        target.hasBomb = false;
        this.bomb.state = 'dropped';
        this.bomb.carrierId = null;
        this.bomb.x = target.x;
        this.bomb.y = target.y;
        this.bomb.z = target.z;
        this._showBombAt(target.x, target.y, target.z, target.yaw);
      }

      this.killFeed.unshift({
        id: `k_${Date.now()}_${Math.random()}`,
        killerId: attacker.id,
        killerName: attacker.name,
        killerTeam: attacker.team,
        victimId: target.id,
        victimName: target.name,
        victimTeam: target.team,
        weapon: weaponId,
        headshot: hitZone === 'head',
        time: Date.now(),
      });
      if (this.killFeed.length > 6) this.killFeed.pop();

      if (this.mode === 'tdm') {
        this.score[attacker.team] += 1;
        target.respawnAt = this.elapsed + GAME_MODES.tdm.respawnTime;
        if (this.score[attacker.team] >= this.winKills) {
          this._finishLocalRound(attacker.team, 'Score limit reached');
        }
      } else {
        this._checkSoloElimination();
      }
    }
  }

  _checkSoloElimination() {
    if (this.mode !== 'defusal' || this.phase !== 'live') return;
    let ctAlive = this.local.team === 'ct' && this.local.alive ? 1 : 0;
    let tAlive = this.local.team === 't' && this.local.alive ? 1 : 0;
    for (const { data: b } of this.localBots.values()) {
      if (!b.alive) continue;
      if (b.team === 'ct') ctAlive++;
      else tAlive++;
    }
    if (tAlive === 0 && this.bomb.state !== 'planted') {
      this._finishLocalRound('ct', 'All Terrorists eliminated');
    } else if (ctAlive === 0) {
      this._finishLocalRound('t', 'All Counter-Terrorists eliminated');
    }
  }

  // ---- VISUAL EFFECTS ----
  spawnTracer(ox, oy, oz, hx, hy, hz, color = 0xffd27d) {
    const geo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(ox, oy, oz),
      new THREE.Vector3(hx, hy, hz),
    ]);
    const mat = new THREE.LineBasicMaterial({
      color,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
    });
    const line = new THREE.Line(geo, mat);
    this.effectsGroup.add(line);
    this.tracers.push({ line, life: 0.085, maxLife: 0.085 });
  }

  spawnImpact(x, y, z, isBlood = false, nx = 0, ny = 1, nz = 0) {
    const count = isBlood ? 7 : 6;
    const color = isBlood ? 0xb91c1c : 0xe6c896;
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(
        this.sparkGeo,
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9 })
      );
      m.position.set(x, y, z);
      const vx = (Math.random() - 0.5) * 5 + nx * 2;
      const vy = Math.random() * 4 + ny * 1.5;
      const vz = (Math.random() - 0.5) * 5 + nz * 2;
      this.effectsGroup.add(m);
      this.particles.push({ mesh: m, vx, vy, vz, life: 0.28 + Math.random() * 0.2, maxLife: 0.45 });
    }
    if (!isBlood && (nx !== 0 || ny !== 0 || nz !== 0)) {
      const decal = new THREE.Mesh(this.decalGeo, this.decalMat);
      decal.position.set(x + nx * 0.02, y + ny * 0.02, z + nz * 0.02);
      decal.lookAt(x + nx * 2, y + ny * 2, z + nz * 2);
      this.effectsGroup.add(decal);
      this.decals.push(decal);
      if (this.decals.length > 48) {
        const old = this.decals.shift();
        this.effectsGroup.remove(old);
      }
    }
  }

  _ejectShellCasing(isShotgun = false) {
    const shell = new THREE.Mesh(this.shellGeo, isShotgun ? this.shotgunShellMat : this.brassMat);
    if (isShotgun) shell.scale.set(1.4, 1.35, 1.4);
    const right = new THREE.Vector3(Math.cos(this.local.yaw), 0, -Math.sin(this.local.yaw));
    const fwd = new THREE.Vector3(-Math.sin(this.local.yaw), 0, -Math.cos(this.local.yaw));
    shell.position.set(
      this.camera.position.x + right.x * 0.24 + fwd.x * 0.36,
      this.camera.position.y - 0.14,
      this.camera.position.z + right.z * 0.24 + fwd.z * 0.36
    );
    shell.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
    this.effectsGroup.add(shell);
    const sideSpd = 2.1 + Math.random() * 1.1;
    this.particles.push({
      mesh: shell,
      vx: right.x * sideSpd + this.local.vx * 0.25,
      vy: 2.0 + Math.random() * 0.9,
      vz: right.z * sideSpd + this.local.vz * 0.25,
      spin: 12,
      life: 0.95,
      maxLife: 0.95,
    });
  }

  _spawnGrenade(ownerId, ox, oy, oz, vx, vy, vz, authoritative = true) {
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.11, 10, 8),
      new THREE.MeshStandardMaterial({ color: 0x4b5c3c, roughness: 0.55, metalness: 0.4 })
    );
    mesh.position.set(ox, oy, oz);
    this.effectsGroup.add(mesh);
    this.grenades.push({ ownerId, mesh, x: ox, y: oy, z: oz, vx, vy, vz, fuse: WEAPONS.hegrenade.fuseTime, authoritative });
  }

  _spawnExplosionVisual(x, y, z, scale = 1) {
    const dist = Math.hypot(x - this.local.x, z - this.local.z);
    soundEngine.playExplosion(dist);
    if (dist < 18) this.local.screenShake = Math.max(this.local.screenShake, 0.24 * (1 - dist / 22));

    const ball = new THREE.Mesh(
      new THREE.SphereGeometry(1.1 * scale, 14, 10),
      new THREE.MeshBasicMaterial({ color: 0xff9a2e, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending })
    );
    ball.position.set(x, y + 0.5, z);
    this.effectsGroup.add(ball);
    this.particles.push({ mesh: ball, vx: 0, vy: 2.2, vz: 0, life: 0.42, maxLife: 0.42, grow: 5.5 * scale });

    for (let i = 0; i < 20; i++) {
      const m = new THREE.Mesh(
        new THREE.BoxGeometry(0.18 * scale, 0.18 * scale, 0.18 * scale),
        new THREE.MeshBasicMaterial({ color: i % 2 ? 0xff7b29 : 0x3f3f46, transparent: true, opacity: 0.95 })
      );
      m.position.set(x, y + 0.3, z);
      this.effectsGroup.add(m);
      this.particles.push({
        mesh: m,
        vx: (Math.random() - 0.5) * 16 * scale,
        vy: 3 + Math.random() * 12 * scale,
        vz: (Math.random() - 0.5) * 16 * scale,
        life: 0.65 + Math.random() * 0.45,
        maxLife: 1.0,
      });
    }
  }

  // ---- MAIN LOOP ----
  _loop() {
    this.rafId = requestAnimationFrame(() => this._loop());
    const now = performance.now();
    const dt = Math.min(0.05, (now - this.lastFrame) / 1000);
    this.lastFrame = now;
    this.elapsed += dt;

    this.mapObj.update(dt, this.elapsed);

    if (!this.active) {
      // Cinematic sweeping camera orbit over Dustline II during menus!
      const angle = this.elapsed * 0.11;
      this.camera.position.set(Math.sin(angle) * 34, 15.5 + Math.sin(angle * 2) * 2.2, Math.cos(angle) * 34);
      this.camera.lookAt(0, 1.8, -4);
      this.renderer.clear();
      this.renderer.render(this.scene, this.camera);
      return;
    }

    this._updateMatchTimers(dt);
    this._updateLocalPlayer(dt);
    this._updateBots(dt);
    this._updateRemoteEntities(dt);
    this._updateGrenades(dt);
    this._updateEffects(dt);
    this._updateBombVisual(dt);

    // Send state over network (~20 Hz)
    if (this.isMultiplayer && this.network?.connected) {
      this.netSendAccum += dt;
      if (this.netSendAccum >= 0.05) {
        this.netSendAccum = 0;
        this.network.send({
          type: MSG_TYPES.PLAYER_STATE,
          x: this.local.x,
          y: this.local.y,
          z: this.local.z,
          yaw: this.local.yaw,
          pitch: this.local.pitch,
          crouch: this.local.crouch,
          moving: Math.hypot(this.local.vx, this.local.vz) > 0.4,
          weapon: this.getActiveWeaponId(),
          action: this.local.actionActive ? this.local.useAction?.type || null : null,
          reloading: !!this.local.reloading,
        });
        if (this.isRoomHost && this.localBots.size > 0) {
          const botsPayload = [];
          for (const { data: b } of this.localBots.values()) {
            botsPayload.push({
              id: b.id, name: b.name, team: b.team,
              x: b.x, y: b.y, z: b.z, yaw: b.yaw, pitch: b.pitch,
              crouch: b.crouch, moving: b.moving, weapon: b.weapon,
              action: b.action || null,
              hp: b.hp, armor: b.armor, alive: b.alive,
            });
          }
          this.network.send({ type: MSG_TYPES.BOT_STATES, bots: botsPayload });
        }
      }
    }

    this.renderer.clear();
    this.renderer.render(this.scene, this.camera);
    const activeW = WEAPONS[this.getActiveWeaponId()];
    if (this.local.alive && !(this.local.adsLevel > 0 && activeW?.isSniper)) {
      this.renderer.clearDepth();
      this.renderer.render(this.weaponScene, this.weaponCamera);
    }

    // Emit HUD state at ~10 Hz (smooth HUD, zero React lag!)
    this.hudEmitAccum += dt;
    if (this.hudEmitAccum >= 0.1) {
      this.hudEmitAccum = 0;
      this._emitHud();
    }
  }

  _updateMatchTimers(dt) {
    if (this.isMultiplayer) return; // server drives timers in MP

    if (this.phase === 'buy') {
      this.phaseTimer -= dt;
      if (this.phaseTimer <= 0) {
        this.phase = 'live';
        this.phaseTimer = this.roundTimer;
      }
    } else if (this.phase === 'live') {
      if (this.mode === 'defusal') {
        if (this.bomb.state === 'planted') {
          this.bomb.timer -= dt;
          if (this.bomb.timer <= 0) {
            this.bomb.state = 'exploded';
            this.bombGroup.visible = false;
            this._spawnExplosionVisual(this.bomb.x, this.bomb.y, this.bomb.z, 2.3);
            this._finishLocalRound('t', 'Target destroyed');
          }
        } else {
          this.roundTimer -= dt;
          if (this.roundTimer <= 0) {
            this._finishLocalRound('ct', 'Time expired');
          }
        }
      } else {
        // TDM respawns
        this.roundTimer -= dt;
        if (!this.local.alive && this.local.respawnAt > 0 && this.elapsed >= this.local.respawnAt) {
          const sp = SPAWNS[this.local.team][Math.floor(Math.random() * SPAWNS[this.local.team].length)];
          this._placeLocalAt(sp);
          this._resetLocalAmmo();
        }
        for (const { data: b } of this.localBots.values()) {
          if (!b.alive && b.respawnAt > 0 && this.elapsed >= b.respawnAt) {
            const sp = SPAWNS[b.team][Math.floor(Math.random() * SPAWNS[b.team].length)];
            b.x = sp.x; b.y = sp.y; b.z = sp.z; b.hp = 100; b.armor = 100; b.alive = true; b.respawnAt = 0;
          }
        }
        if (this.roundTimer <= 0) {
          const w = this.score.ct === this.score.t ? 'draw' : this.score.ct > this.score.t ? 'ct' : 't';
          this._finishLocalRound(w, 'Time expired');
        }
      }
    } else if (this.phase === 'roundEnd') {
      this.phaseTimer -= dt;
      if (this.phaseTimer <= 0) {
        this._startLocalRound(false);
      }
    }
  }

  _updateLocalPlayer(dt) {
    const p = this.local;
    p.fireCooldown = Math.max(0, p.fireCooldown - dt);
    p.hitmarker = Math.max(0, p.hitmarker - dt);
    p.damageFlash = Math.max(0, p.damageFlash - dt * 1.9);
    p.killFlash = Math.max(0, p.killFlash - dt * 1.8);
    p.screenShake = Math.max(0, p.screenShake - dt * 0.55);
    p.spread = Math.max(0, p.spread - dt * 0.16);
    // Smoothly spring recoil back onto the player's actual crosshair aim
    const recoilDecay = Math.exp(-dt * (this.mouseDown || this.touchInput.firing ? 6.5 : 13.5));
    p.recoilPitchOffset *= recoilDecay;
    p.recoilYawOffset *= recoilDecay;

    if (!p.alive) {
      // Smooth spectate camera above death spot
      this.viewModel.setVisible(false);
      this.camera.position.set(p.x + Math.sin(this.elapsed * 0.5) * 3.5, p.y + 4.8, p.z + Math.cos(this.elapsed * 0.5) * 3.5);
      this.camera.lookAt(p.x, p.y + 0.8, p.z);
      return;
    }

    const activeWeaponId = this.getActiveWeaponId();
    const w = WEAPONS[activeWeaponId] || WEAPONS.m4a1;

    // CS-style reload timer with exact mag click-in commit point
    if (p.reloading) {
      p.reloadTimer -= dt;
      const elapsedReload = this.viewModel.getReloadElapsed() ?? (w.reloadTime - p.reloadTimer);
      const commitTime = activeWeaponId === 'ak47' ? 1.45 : w.reloadTime * 0.65;
      if (!p.ammoCommitted && elapsedReload >= commitTime) {
        const ammo = p.ammo[activeWeaponId];
        if (ammo) {
          const need = w.magSize - ammo.mag;
          const take = Math.min(need, ammo.reserve);
          ammo.mag += take;
          ammo.reserve -= take;
        }
        p.ammoCommitted = true;
      }
      if (p.reloadTimer <= 0) {
        p.reloading = false;
      }
    }

    // Auto fire hold
    if ((this.mouseDown || this.touchInput.firing) && w.auto && !this.paused) {
      this.tryFire();
    }

    // Movement input (keyboard + mobile joystick)
    let fwd = 0;
    let strafe = 0;
    if (!this.paused) {
      if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) fwd += 1;
      if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) fwd -= 1;
      if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) strafe += 1;
      if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) strafe -= 1;
      if (Math.abs(this.touchInput.moveY) > 0.08) fwd -= this.touchInput.moveY;
      if (Math.abs(this.touchInput.moveX) > 0.08) strafe += this.touchInput.moveX;
    }

    const crouch = !this.paused && (this.keys.has('ControlLeft') || this.keys.has('KeyC') || this.touchInput.crouching);
    const sneak = !this.paused && (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight'));
    p.crouch = crouch;

    // Allow immediate WASD movement (never freeze player on spawn)
    const canMove = this.phase !== 'matchEnd';
    let maxSpeed = crouch ? PLAYER_CONSTANTS.crouchSpeed : sneak ? PLAYER_CONSTANTS.sneakSpeed : PLAYER_CONSTANTS.walkSpeed;
    maxSpeed *= w.moveSpeedMult || 1;
    if (p.adsLevel > 0) maxSpeed *= 0.66;

    const sinY = Math.sin(p.yaw);
    const cosY = Math.cos(p.yaw);
    let wishX = (-sinY * fwd + cosY * strafe) * maxSpeed;
    let wishZ = (-cosY * fwd - sinY * strafe) * maxSpeed;
    const wishLen = Math.hypot(wishX, wishZ);
    if (wishLen > maxSpeed) {
      wishX = (wishX / wishLen) * maxSpeed;
      wishZ = (wishZ / wishLen) * maxSpeed;
    }

    if (!canMove || p.actionActive) {
      wishX = 0;
      wishZ = 0;
    }

    const isStopping = Math.abs(wishX) < 0.05 && Math.abs(wishZ) < 0.05;
    const accel = p.grounded ? (isStopping ? 22 : 18) : 5.5;
    p.vx += (wishX - p.vx) * Math.min(1, accel * dt);
    p.vz += (wishZ - p.vz) * Math.min(1, accel * dt);
    if (isStopping && p.grounded && Math.hypot(p.vx, p.vz) < 0.12) {
      p.vx = 0;
      p.vz = 0;
    }
    p.vy -= PLAYER_CONSTANTS.gravity * dt;

    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.z += p.vz * dt;

    const pos = { x: p.x, y: p.y, z: p.z };
    const vel = { x: p.vx, y: p.vy, z: p.vz };
    const h = crouch ? PLAYER_CONSTANTS.crouchHeight : PLAYER_CONSTANTS.standHeight;
    p.prevVy = p.vy;
    p.wasGrounded = p.grounded;
    p.grounded = resolvePlayerPhysics(pos, vel, PLAYER_CONSTANTS.radius, h, PLAYER_CONSTANTS.stepHeight);
    p.x = pos.x; p.y = pos.y; p.z = pos.z; p.vy = vel.y;

    // Landing thud & subtle knee compression dip
    if (!p.wasGrounded && p.grounded && p.prevVy < -2.6) {
      const impact = clamp((-p.prevVy - 2.2) / 9.5, 0.25, 1.0);
      p.landDip = Math.max(p.landDip, impact * 0.14);
      soundEngine.playLand(impact);
    }
    p.landDip *= Math.exp(-dt * 11);

    // Charge grenade while holding Left Click / Touch Fire
    if (p.grenadeCharging) {
      if (this.getActiveWeaponId() === 'hegrenade') {
        p.grenadeCharge = Math.min(1, p.grenadeCharge + dt * 1.05);
      } else {
        this.cancelGrenadeHold();
      }
    }

    // Footsteps & rhythmic walk head-bob
    const horizSpeed = Math.hypot(p.vx, p.vz);
    if (p.grounded && horizSpeed > 0.7) {
      p.walkBobPhase += dt * (5.8 + (horizSpeed / PLAYER_CONSTANTS.walkSpeed) * 5.2);
      if (horizSpeed > 2.2 && !sneak && !crouch) {
        p.stepTimer -= dt;
        if (p.stepTimer <= 0) {
          p.stepTimer = clamp(0.46 - horizSpeed * 0.016, 0.3, 0.44);
          soundEngine.playFootstep(0);
        }
      }
    } else {
      p.walkBobPhase *= 0.9;
    }

    // Bomb pickup & contextual Plant / Defuse
    p.useAction = null;
    if (this.mode === 'defusal' && this.phase === 'live') {
      // Auto pickup dropped bomb for T
      if (p.team === 't' && this.bomb.state === 'dropped' && Math.hypot(p.x - this.bomb.x, p.z - this.bomb.z) < 2.2) {
        this.bomb.state = 'carried';
        this.bomb.carrierId = p.id;
        p.hasBomb = true;
        this.bombGroup.visible = false;
        if (this.isMultiplayer) this.network?.send({ type: MSG_TYPES.BOMB_ACTION, action: 'pickup' });
      }

      // F plants (hold ~4.5s, standing still on the ground); E or F defuses
      const holdingPlant = !this.paused && (this.keys.has('KeyF') || this.touchInput.using);
      const holdingUse = !this.paused && (this.keys.has('KeyE') || this.keys.has('KeyF') || this.touchInput.using);
      if (p.team === 't' && p.hasBomb && this.bomb.state !== 'planted') {
        for (const site of Object.values(BOMB_SITES)) {
          if (Math.hypot(p.x - site.x, p.z - site.z) < site.radius) {
            p.useAction = { type: 'plant', site: site.id };
            if (holdingPlant && p.grounded && (p.useProgress > 0 || Math.hypot(p.vx, p.vz) < 1.5)) {
              if (p.useProgress === 0 && p.reloading) {
                p.reloading = false;
                p.reloadTimer = 0;
                this.viewModel.cancelReload();
              }
              p.useProgress = Math.min(1, p.useProgress + dt / GAME_MODES.defusal.plantTime);
              if (p.useProgress >= 1) {
                p.useProgress = 0;
                p.hasBomb = false;
                const spot = this._computePlantSpot(p);
                if (this.isMultiplayer) {
                  this.network?.send({ type: MSG_TYPES.BOMB_ACTION, action: 'plant', site: site.id, x: spot.x, y: spot.y, z: spot.z, yaw: p.yaw });
                } else {
                  this.bomb = { state: 'planted', carrierId: null, site: site.id, x: spot.x, y: spot.y, z: spot.z, yaw: p.yaw, timer: GAME_MODES.defusal.bombTimer };
                  this._showBombAt(spot.x, spot.y, spot.z, p.yaw);
                  this.roundBanner = { notice: 'The bomb has been planted.' };
                  soundEngine.playPlant();
                  setTimeout(() => { if (this.roundBanner?.notice) this.roundBanner = null; }, 2500);
                }
              }
            } else {
              p.useProgress = 0;
            }
            break;
          }
        }
      } else if (p.team === 'ct' && this.bomb.state === 'planted') {
        if (Math.hypot(p.x - this.bomb.x, p.z - this.bomb.z) < 2.8) {
          p.useAction = { type: 'defuse', site: this.bomb.site };
          if (holdingUse && p.grounded) {
            p.useProgress = Math.min(1, p.useProgress + dt / GAME_MODES.defusal.defuseTime);
            if (p.useProgress >= 1) {
              p.useProgress = 0;
              if (this.isMultiplayer) {
                this.network?.send({ type: MSG_TYPES.BOMB_ACTION, action: 'defuse' });
              } else {
                this.bomb.state = 'defused';
                this.bombGroup.visible = false;
                soundEngine.playDefuse();
                this._finishLocalRound('ct', 'Bomb defused');
              }
            }
          } else {
            p.useProgress = 0;
          }
        }
      }
      if (!p.useAction) p.useProgress = 0;
    } else {
      p.useProgress = 0;
    }
    // While planting/defusing the operator kneels: no moving, no shooting
    p.actionActive = !!p.useAction && p.useProgress > 0;

    // Smooth camera height, realistic walk head-bob, landing dip, FOV & recoil shake
    const targetEye = crouch || p.actionActive ? PLAYER_CONSTANTS.eyeCrouch : PLAYER_CONSTANTS.eyeStand;
    p.eyeHeight += (targetEye - p.eyeHeight) * Math.min(1, dt * 14);
    const bobScale = p.grounded && horizSpeed > 0.7 ? (p.adsLevel > 0 ? 0.012 : crouch ? 0.022 : sneak ? 0.02 : 0.044) : 0;
    const bobY = Math.sin(p.walkBobPhase * 2) * bobScale;
    const sx = (Math.random() - 0.5) * p.screenShake;
    const sy = (Math.random() - 0.5) * p.screenShake;
    this.camera.position.set(p.x + sx, p.y + p.eyeHeight + bobY - p.landDip + sy, p.z);
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.x = clamp(p.pitch + p.recoilPitchOffset, -1.48, 1.48);
    this.camera.rotation.y = p.yaw + p.recoilYawOffset;
    this.camera.rotation.z = 0; // Keep horizon & gun 100% level (clear any orbit lookAt roll!)

    this._updateGrenadeTrajectoryPreview();

    const targetFov =
      p.adsLevel === 2 && w.scopeFov2 ? w.scopeFov2 :
      p.adsLevel >= 1 ? (w.adsFov || 54) : 76;
    if (Math.abs(this.camera.fov - targetFov) > 0.1) {
      this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 18);
      this.camera.updateProjectionMatrix();
    }

    const targetWeaponFov = p.adsLevel > 0 && !w.isSniper ? 48 : 60;
    if (Math.abs(this.weaponCamera.fov - targetWeaponFov) > 0.1) {
      this.weaponCamera.fov += (targetWeaponFov - this.weaponCamera.fov) * Math.min(1, dt * 18);
      this.weaponCamera.updateProjectionMatrix();
    }

    const reloadPct = p.reloading ? 1 - p.reloadTimer / Math.max(0.1, w.reloadTime) : 0;
    this.viewModel.update(dt, {
      moving: horizSpeed > 0.6 && p.grounded,
      speedRatio: horizSpeed / PLAYER_CONSTANTS.walkSpeed,
      ads: p.adsLevel > 0,
      isSniper: !!w.isSniper,
      reloading: p.reloading,
      reloadPct,
      grenadeCharge: p.grenadeCharging ? p.grenadeCharge : 0,
      strafeInput: strafe,
      landOffset: p.landDip,
      action: p.actionActive ? p.useAction.type : null,
      actionProgress: p.useProgress,
    });
  }

  // The charge goes on the floor just in front of the planter (falls back to their feet near walls)
  _computePlantSpot(ent) {
    const fx = -Math.sin(ent.yaw);
    const fz = -Math.cos(ent.yaw);
    const dist = 0.42;
    const tx = ent.x + fx * dist;
    const tz = ent.z + fz * dist;
    const wall = raycastWorld(ent.x, ent.y + 0.2, ent.z, fx, 0, fz, dist + 0.2);
    const gy = getGroundHeightAt(tx, tz, ent.y + 0.5);
    if (!wall && Math.abs(gy - ent.y) < 0.25) return { x: tx, y: gy, z: tz };
    return { x: ent.x, y: ent.y, z: ent.z };
  }

  _showBombAt(x, y, z, yaw = 0) {
    this.bombGroup.visible = true;
    this.bombGroup.position.set(x, y + 0.012, z);
    this.bombGroup.rotation.set(0, yaw || 0, 0);
  }

  _updateBots(dt) {
    if (this.localBots.size === 0) return;

    const allEntities = [this.local];
    for (const e of this.remoteEntities.values()) allEntities.push(e.data);
    for (const e of this.localBots.values()) allEntities.push(e.data);

    for (const entry of this.localBots.values()) {
      const bot = entry.data;
      if (this.isRoomHost) {
        stepBotAI(bot, dt, {
          entities: allEntities,
          mode: this.mode,
          phase: this.phase,
          bomb: this.bomb,
          difficulty: this.difficulty,
          onFire: (b, orig, dir) => {
            entry.model.triggerFlash();
            const dLocal = Math.hypot(b.x - this.local.x, b.z - this.local.z);
            soundEngine.playShot(b.weapon, dLocal);

            const wHit = raycastWorld(orig.x, orig.y, orig.z, dir.x, dir.y, dir.z, 110);
            let maxD = wHit ? wHit.distance : 110;
            let bestEnt = null;
            let bestHit = null;
            for (const target of allEntities) {
              if (!target.alive || target.team === b.team) continue;
              const hit = rayVsEntity(orig.x, orig.y, orig.z, dir.x, dir.y, dir.z, target, maxD);
              if (hit && hit.distance < maxD) {
                maxD = hit.distance;
                bestEnt = target;
                bestHit = hit;
              }
            }
            const hx = bestHit ? bestHit.x : wHit ? wHit.x : orig.x + dir.x * 75;
            const hy = bestHit ? bestHit.y : wHit ? wHit.y : orig.y + dir.y * 75;
            const hz = bestHit ? bestHit.z : wHit ? wHit.z : orig.z + dir.z * 75;
            this.spawnTracer(orig.x, orig.y - 0.14, orig.z, hx, hy, hz, 0xffd27d);
            if (bestHit && bestEnt) {
              this.spawnImpact(hx, hy, hz, true);
              const diff = getBotDifficultyConfig(this.difficulty);
              const hitZone = bestHit.zone === 'head' && Math.random() < diff.headshotChance ? 'head' : 'chest';
              if (this.isMultiplayer) {
                this.network?.send({
                  type: MSG_TYPES.PLAYER_HIT,
                  attackerId: b.id,
                  attackerTeam: b.team,
                  attackerName: b.name,
                  targetId: bestEnt.id,
                  weapon: b.weapon,
                  distance: bestHit.distance,
                  hitZone,
                });
                this.network?.send({
                  type: MSG_TYPES.PLAYER_FIRE,
                  shooterId: b.id,
                  weapon: b.weapon,
                  ox: orig.x, oy: orig.y - 0.14, oz: orig.z,
                  hx, hy, hz,
                  hitType: 'player',
                });
              } else {
                this._applyLocalDamage(b, bestEnt, b.weapon, bestHit.distance, hitZone);
              }
            } else if (wHit) {
              this.spawnImpact(hx, hy, hz, false, wHit.nx, wHit.ny, wHit.nz);
            }
          },
          onBombPlant: (b, site) => {
            if (this.isMultiplayer) return;
            b.hasBomb = false;
            const spot = this._computePlantSpot(b);
            this.bomb = { state: 'planted', carrierId: null, site: site.id, x: spot.x, y: spot.y, z: spot.z, yaw: b.yaw, timer: GAME_MODES.defusal.bombTimer };
            this._showBombAt(spot.x, spot.y, spot.z, b.yaw);
            this.roundBanner = { notice: 'The bomb has been planted.' };
            soundEngine.playPlant();
            setTimeout(() => { if (this.roundBanner?.notice) this.roundBanner = null; }, 2500);
          },
          onBombDefuse: () => {
            if (this.isMultiplayer) return;
            this.bomb.state = 'defused';
            this.bombGroup.visible = false;
            soundEngine.playDefuse();
            this._finishLocalRound('ct', 'Bomb defused');
          },
        });
      }

      entry.model.root.position.set(bot.x, bot.y, bot.z);
      entry.model.root.rotation.y = bot.yaw;
      entry.model.setWeapon(bot.weapon);
      const isFriendly = bot.team === this.local.team;
      entry.model.setTeamLabel(bot.name.replace(' [BOT]', ''), bot.hp, isFriendly && bot.alive, true);
      entry.model.update(dt, {
        moving: bot.moving,
        crouch: bot.crouch,
        alive: bot.alive,
        pitch: bot.pitch,
        x: bot.x,
        y: bot.y,
        z: bot.z,
        yaw: bot.yaw,
        action: bot.action || null,
        hasBomb: !!bot.hasBomb,
        viewerDist: Math.hypot(bot.x - this.local.x, bot.z - this.local.z),
        onStep: (sx, sz) => {
          const d = Math.hypot(sx - this.local.x, sz - this.local.z);
          if (d < 22) soundEngine.playFootstep(d);
        },
        onKeyBeep: (sx, sz) => {
          const d = Math.hypot(sx - this.local.x, sz - this.local.z);
          if (d < 18) soundEngine.playKeypadBeep(d);
        },
      });
    }
  }

  _updateRemoteEntities(dt) {
    const smooth = Math.min(1, dt * 14);
    for (const entry of this.remoteEntities.values()) {
      const p = entry.data;
      p.x += (entry.tx - p.x) * smooth;
      p.y += (entry.ty - p.y) * smooth;
      p.z += (entry.tz - p.z) * smooth;
      entry.model.root.position.set(p.x, p.y, p.z);
      entry.model.root.rotation.y = entry.tyaw;
      entry.model.setWeapon(p.weapon);
      const friendly = p.team === this.local.team;
      entry.model.setTeamLabel(p.name, p.hp, friendly && p.alive, true);
      entry.model.update(dt, {
        moving: p.moving,
        crouch: p.crouch,
        alive: p.alive,
        pitch: entry.tpitch,
        x: p.x,
        y: p.y,
        z: p.z,
        yaw: entry.tyaw,
        action: p.action || null,
        hasBomb: !!p.hasBomb,
        reloading: !!p.reloading,
        viewerDist: Math.hypot(p.x - this.local.x, p.z - this.local.z),
        onStep: (sx, sz) => {
          const d = Math.hypot(sx - this.local.x, sz - this.local.z);
          if (d < 22) soundEngine.playFootstep(d);
        },
        onKeyBeep: (sx, sz) => {
          const d = Math.hypot(sx - this.local.x, sz - this.local.z);
          if (d < 18) soundEngine.playKeypadBeep(d);
        },
      });
    }
  }

  _updateGrenades(dt) {
    for (let i = this.grenades.length - 1; i >= 0; i--) {
      const g = this.grenades[i];
      g.vy -= 18 * dt;
      const nx = g.x + g.vx * dt;
      const ny = g.y + g.vy * dt;
      const nz = g.z + g.vz * dt;
      const dx = nx - g.x;
      const dy = ny - g.y;
      const dz = nz - g.z;
      const dist = Math.hypot(dx, dy, dz);
      if (dist > 0.001) {
        const hit = raycastWorld(g.x, g.y, g.z, dx / dist, dy / dist, dz / dist, dist + 0.12);
        if (hit) {
          const dot = g.vx * hit.nx + g.vy * hit.ny + g.vz * hit.nz;
          g.vx = (g.vx - 2 * dot * hit.nx) * 0.48;
          g.vy = (g.vy - 2 * dot * hit.ny) * 0.48;
          g.vz = (g.vz - 2 * dot * hit.nz) * 0.48;
          g.x = hit.x + hit.nx * 0.14;
          g.y = hit.y + hit.ny * 0.14;
          g.z = hit.z + hit.nz * 0.14;
        } else {
          g.x = nx; g.y = ny; g.z = nz;
        }
      }
      g.mesh.position.set(g.x, g.y, g.z);
      g.mesh.rotation.x += dt * 7;
      g.mesh.rotation.z += dt * 5;
      g.fuse -= dt;
      if (g.fuse <= 0) {
        this.effectsGroup.remove(g.mesh);
        this.grenades.splice(i, 1);
        if (this.isMultiplayer && g.authoritative) {
          this.network?.send({ type: MSG_TYPES.GRENADE_EXPLODE, x: g.x, y: g.y, z: g.z });
        } else if (!this.isMultiplayer) {
          this._spawnExplosionVisual(g.x, g.y, g.z);
          const radius = WEAPONS.hegrenade.radius;
          const blast = (ent) => {
            if (!ent.alive) return;
            const d = Math.hypot(ent.x - g.x, ent.y + 0.9 - g.y, ent.z - g.z);
            if (d < radius && (ent.team !== this.local.team || ent.id === this.local.id)) {
              const fakeDmg = Math.round(WEAPONS.hegrenade.damage * (1 - d / radius));
              if (fakeDmg > 2) {
                ent.hp = Math.max(0, ent.hp - fakeDmg);
                if (ent.id === this.local.id) {
                  this.local.damageFlash = 0.7;
                  soundEngine.playHurt();
                }
                if (ent.hp <= 0) {
                  ent.alive = false;
                  ent.deaths = (ent.deaths || 0) + 1;
                  if (ent.id !== this.local.id) {
                    this.local.kills += 1;
                    this.local.score += 100;
                    this.local.killFlash = 0.4;
                    soundEngine.playKill();
                    this.killFeed.unshift({
                      id: `k_${Date.now()}_${Math.random()}`,
                      killerName: this.local.name,
                      killerTeam: this.local.team,
                      victimName: ent.name,
                      victimTeam: ent.team,
                      weapon: 'hegrenade',
                      headshot: false,
                    });
                    if (this.mode === 'tdm') {
                      this.score[this.local.team] += 1;
                      ent.respawnAt = this.elapsed + GAME_MODES.tdm.respawnTime;
                    } else {
                      this._checkSoloElimination();
                    }
                  }
                }
              }
            }
          };
          blast(this.local);
          for (const { data: b } of this.localBots.values()) blast(b);
        }
      }
    }
  }

  _updateEffects(dt) {
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const t = this.tracers[i];
      t.life -= dt;
      if (t.life <= 0) {
        this.effectsGroup.remove(t.line);
        t.line.geometry.dispose();
        t.line.material.dispose();
        this.tracers.splice(i, 1);
      } else {
        t.line.material.opacity = (t.life / t.maxLife) * 0.75;
      }
    }
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life -= dt;
      if (pt.life <= 0) {
        this.effectsGroup.remove(pt.mesh);
        this.particles.splice(i, 1);
      } else {
        pt.vy -= 12 * dt;
        pt.mesh.position.x += pt.vx * dt;
        pt.mesh.position.y += pt.vy * dt;
        pt.mesh.position.z += pt.vz * dt;
        if (pt.spin) {
          pt.mesh.rotation.x += pt.spin * dt;
          pt.mesh.rotation.z += pt.spin * 0.7 * dt;
        }
        if (pt.grow) pt.mesh.scale.addScalar(pt.grow * dt);
        if (pt.mesh.material && pt.mesh.material.transparent) {
          pt.mesh.material.opacity = Math.max(0, pt.life / pt.maxLife);
        }
      }
    }
  }

  _updateBombVisual(dt) {
    if (this.bomb.state !== 'planted') {
      this.c4Light.intensity = 0;
      return;
    }
    const interval = this.bomb.timer < 5 ? 0.16 : this.bomb.timer < 12 ? 0.35 : 0.78;
    this.bombBeepAccum += dt;
    if (this.bombBeepAccum >= interval) {
      this.bombBeepAccum = 0;
      this.c4Light.intensity = 5.5;
      this.c4LedMat.color.setHex(0xff3333);
      soundEngine.playBombBeep(this.bomb.timer < 10);
    } else if (this.bombBeepAccum > 0.08) {
      this.c4Light.intensity = 0;
      this.c4LedMat.color.setHex(0x450a0a);
    }
  }

  _emitHud() {
    const activeWeaponId = this.getActiveWeaponId();
    const w = WEAPONS[activeWeaponId] || WEAPONS.m4a1;
    const ammo = this.local.ammo[activeWeaponId] || { mag: 0, reserve: 0 };

    const allPlayers = [
      {
        id: this.local.id,
        name: this.local.name,
        team: this.local.team,
        x: this.local.x,
        z: this.local.z,
        yaw: this.local.yaw,
        alive: this.local.alive,
        hp: this.local.hp,
        kills: this.local.kills,
        deaths: this.local.deaths,
        score: this.local.score,
        ping: this.network?.ping || 0,
        isLocal: true,
        isBot: false,
        hasBomb: this.local.hasBomb,
      },
    ];
    for (const { data: b } of this.localBots.values()) {
      allPlayers.push({
        id: b.id, name: b.name, team: b.team, x: b.x, z: b.z, yaw: b.yaw,
        alive: b.alive, hp: b.hp, kills: b.kills || 0, deaths: b.deaths || 0, score: b.score || 0,
        ping: 0, isBot: true, hasBomb: b.hasBomb,
      });
    }
    for (const { data: p } of this.remoteEntities.values()) {
      allPlayers.push({
        id: p.id, name: p.name, team: p.team, x: p.x, z: p.z, yaw: p.yaw,
        alive: p.alive, hp: p.hp, kills: p.kills || 0, deaths: p.deaths || 0, score: p.score || 0,
        ping: p.ping || 0, isBot: !!p.isBot, hasBomb: !!p.hasBomb,
      });
    }

    const ctAlive = allPlayers.filter((x) => x.team === 'ct' && x.alive).length;
    const tAlive = allPlayers.filter((x) => x.team === 't' && x.alive).length;

    this.onHudUpdate({
      mode: this.mode,
      phase: this.phase,
      phaseTimer: Math.max(0, this.phaseTimer),
      roundTimer: Math.max(0, this.roundTimer),
      round: this.round,
      score: { ...this.score },
      winRounds: this.winRounds,
      winKills: this.winKills,
      ctAlive,
      tAlive,
      hp: Math.round(this.local.hp),
      armor: Math.round(this.local.armor),
      money: Math.round(this.local.money),
      alive: this.local.alive,
      team: this.local.team,
      hasBomb: this.local.hasBomb,
      weaponId: activeWeaponId,
      weaponName: w.shortName,
      isSniper: !!w.isSniper,
      activeSlot: this.local.activeSlot,
      loadout: { ...this.local.loadout },
      mag: ammo.mag,
      reserve: ammo.reserve,
      heCount: this.local.ammo.hegrenade?.mag || 0,
      reloading: this.local.reloading,
      reloadPct: this.local.reloading ? clamp(1 - this.local.reloadTimer / Math.max(0.1, w.reloadTime), 0, 1) : 0,
      grenadeCharging: this.local.grenadeCharging,
      grenadeCharge: this.local.grenadeCharge,
      adsLevel: this.local.adsLevel,
      spread: this.local.spread + (Math.hypot(this.local.vx, this.local.vz) > 1.2 ? 0.025 : 0),
      hitmarker: this.local.hitmarker,
      hitmarkerHead: this.local.hitmarkerHead,
      damageFlash: this.local.damageFlash,
      killFlash: this.local.killFlash,
      useAction: this.local.useAction,
      useProgress: this.local.useProgress,
      bomb: { ...this.bomb },
      killFeed: this.killFeed.slice(0, 5),
      roundBanner: this.roundBanner,
      matchResult: this.matchResult,
      players: allPlayers,
      ping: this.network?.ping || 0,
      respawnIn: !this.local.alive && this.mode === 'tdm' ? Math.max(0, this.local.respawnAt - this.elapsed) : 0,
      pointerLocked: this.pointerLocked,
      localPos: { x: this.local.x, z: this.local.z, yaw: this.local.yaw },
    });
  }

  dispose() {
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this._onResize);
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    window.removeEventListener('blur', this._onBlur);
    window.removeEventListener('mousemove', this._onMouseMove);
    window.removeEventListener('mousedown', this._onMouseDown);
    window.removeEventListener('mouseup', this._onMouseUp);
    window.removeEventListener('wheel', this._onWheel);
    document.removeEventListener('pointerlockchange', this._onPointerLockChange);
    this.renderer.domElement.removeEventListener('contextmenu', this._onContextMenu);
    this.clearEntities();
    this.renderer.dispose();
    this.renderer.forceContextLoss?.();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
