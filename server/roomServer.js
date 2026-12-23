import os from 'os';
import { WebSocketServer } from 'ws';
import QRCode from 'qrcode';
import { GAME_MODES, MSG_TYPES, PLAYER_CONSTANTS } from '../shared/protocol.js';
import { SPAWNS, BOMB_SITES } from '../shared/mapData.js';
import { WEAPONS, computeWeaponDamage } from '../shared/weapons.js';

function randomId(prefix = 'p') {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}`;
}

function generatePasscode(existing) {
  for (let i = 0; i < 500; i++) {
    const code = String(Math.floor(1000 + Math.random() * 9000));
    if (!existing.has(code)) return code;
  }
  return String(Math.floor(1000 + Math.random() * 9000));
}

export function getLanAddresses() {
  const nets = os.networkInterfaces();
  const list = [];
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) {
        let priority = 3;
        if (net.address.startsWith('192.168.137.')) priority = 0; // Windows Mobile Hotspot
        else if (net.address.startsWith('192.168.43.') || net.address.startsWith('172.20.10.')) priority = 0; // Mobile Hotspot
        else if (/hotspot|wi-?fi|wlan|local area connection\*/i.test(name)) priority = 1;
        else if (net.address.startsWith('192.168.')) priority = 2;
        list.push({ name, address: net.address, priority });
      }
    }
  }
  list.sort((a, b) => a.priority - b.priority);
  return list;
}

export async function buildLanInfo(port) {
  const addresses = getLanAddresses();
  const urls = addresses.map((a) => ({
    label: a.priority === 0 ? `Hotspot (${a.name})` : a.name,
    address: a.address,
    url: `http://${a.address}:${port}`,
  }));
  const primaryUrl = urls[0]?.url || `http://localhost:${port}`;
  let qrDataUrl = null;
  try {
    qrDataUrl = await QRCode.toDataURL(primaryUrl, {
      margin: 1,
      width: 220,
      color: { dark: '#0f172a', light: '#ffffff' },
    });
  } catch {
    qrDataUrl = null;
  }
  return { port, primaryUrl, urls, qrDataUrl };
}

function safeSend(ws, payload) {
  if (ws && ws.readyState === 1) {
    try {
      ws.send(JSON.stringify(payload));
    } catch {
      // Ignore send failures on closing sockets
    }
  }
}

export function attachRoomServer(httpServer, { wsPath = '/ws' } = {}) {
  const wss = new WebSocketServer({ noServer: true });
  const rooms = new Map(); // code -> Room
  const clients = new Map(); // clientId -> { id, ws, roomCode, name }

  const onUpgrade = (req, socket, head) => {
    const pathname = (req.url || '/').split('?')[0];
    if (pathname !== wsPath) return; // Leave Vite HMR and other WS upgrades untouched
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  };
  httpServer.on('upgrade', onUpgrade);

  function broadcastToRoom(room, payload, excludeId = null) {
    const raw = JSON.stringify(payload);
    for (const p of room.players.values()) {
      if (p.id === excludeId) continue;
      const client = clients.get(p.id);
      if (client && client.ws.readyState === 1) {
        try {
          client.ws.send(raw);
        } catch {
          // ignore
        }
      }
    }
  }

  function serializeRoom(room) {
    return {
      code: room.code,
      name: room.name,
      hostId: room.hostId,
      mode: room.mode,
      maxPlayers: room.maxPlayers,
      botFill: room.botFill,
      teamSize: room.teamSize,
      difficulty: room.difficulty,
      status: room.status,
      winRounds: room.winRounds,
      winKills: room.winKills,
      players: Array.from(room.players.values()).map((p) => ({
        id: p.id,
        name: p.name,
        team: p.team,
        ready: p.ready,
        isHost: p.id === room.hostId,
        kills: p.kills,
        deaths: p.deaths,
        score: p.score,
        ping: p.ping || 0,
      })),
    };
  }

  function serializePublicRooms() {
    return Array.from(rooms.values()).map((r) => ({
      code: r.code,
      name: r.name,
      mode: r.mode,
      status: r.status,
      playerCount: r.players.size,
      maxPlayers: r.maxPlayers,
      botFill: r.botFill,
    }));
  }

  function pickBalancedTeam(room) {
    let ct = 0;
    let t = 0;
    for (const p of room.players.values()) {
      if (p.team === 'ct') ct++;
      else t++;
    }
    return ct <= t ? 'ct' : 't';
  }

  function getSpawnPoint(team, index) {
    const list = SPAWNS[team] || SPAWNS.ct;
    return list[index % list.length];
  }

  function resetPlayerForRound(p, index, resetMoney = false, startMoney = 3200) {
    const sp = getSpawnPoint(p.team, index);
    p.x = sp.x;
    p.y = sp.y;
    p.z = sp.z;
    p.yaw = sp.yaw;
    p.pitch = 0;
    p.crouch = false;
    p.hp = PLAYER_CONSTANTS.maxHp;
    p.armor = PLAYER_CONSTANTS.maxArmor;
    p.alive = true;
    p.weapon = p.team === 'ct' ? 'm4a1' : 'ak47';
    p.respawnAt = 0;
    p.hasBomb = false;
    p.lastDamager = null;
    if (resetMoney) {
      p.money = startMoney;
    }
  }

  function startRound(room, resetAll = false) {
    const cfg = GAME_MODES[room.mode] || GAME_MODES.defusal;
    if (resetAll) {
      room.round = 1;
      room.score = { ct: 0, t: 0 };
      room.killFeed = [];
      for (const p of room.players.values()) {
        p.kills = 0;
        p.deaths = 0;
        p.score = 0;
        p.money = cfg.startMoney;
      }
      room.botEntities = new Map();
    } else {
      room.round += 1;
    }

    room.phase = room.mode === 'defusal' ? 'buy' : 'live';
    room.phaseTimer = room.mode === 'defusal' ? cfg.buyTime : cfg.roundTime;
    room.roundTimer = cfg.roundTime;
    room.bomb = {
      state: 'carried', // carried | planted | defused | exploded
      carrierId: null,
      site: null,
      x: 0,
      y: 0,
      z: 0,
      timer: cfg.bombTimer,
      planterId: null,
      defuserId: null,
    };

    let ctIdx = 0;
    let tIdx = 0;
    const tPlayers = [];
    for (const p of room.players.values()) {
      const idx = p.team === 'ct' ? ctIdx++ : tIdx++;
      resetPlayerForRound(p, idx, resetAll, cfg.startMoney);
      if (p.team === 't') tPlayers.push(p);
    }

    // Give bomb to a random T player
    if (room.mode === 'defusal' && tPlayers.length > 0) {
      const carrier = tPlayers[Math.floor(Math.random() * tPlayers.length)];
      carrier.hasBomb = true;
      room.bomb.carrierId = carrier.id;
    }

    // Reset bot entities
    for (const b of room.botEntities.values()) {
      const idx = b.team === 'ct' ? ctIdx++ : tIdx++;
      const sp = getSpawnPoint(b.team, idx);
      b.x = sp.x;
      b.y = sp.y;
      b.z = sp.z;
      b.yaw = sp.yaw;
      b.pitch = 0;
      b.hp = 100;
      b.armor = 100;
      b.alive = true;
      b.respawnAt = 0;
      b.hasBomb = false;
    }

    broadcastToRoom(room, {
      type: MSG_TYPES.EVENT_ROUND_START,
      round: room.round,
      phase: room.phase,
      phaseTimer: room.phaseTimer,
      roundTimer: room.roundTimer,
      score: room.score,
      bomb: room.bomb,
      players: Array.from(room.players.values()).map((p) => ({
        id: p.id,
        team: p.team,
        x: p.x,
        y: p.y,
        z: p.z,
        yaw: p.yaw,
        hp: p.hp,
        armor: p.armor,
        alive: p.alive,
        money: p.money,
        weapon: p.weapon,
        hasBomb: p.hasBomb,
      })),
    });
  }

  function finishRound(room, winner, reason) {
    if (room.phase === 'roundEnd' || room.phase === 'matchEnd') return;
    const cfg = GAME_MODES[room.mode] || GAME_MODES.defusal;
    if (winner === 'ct' || winner === 't') {
      room.score[winner] += 1;
    }

    // Award money in defusal
    if (room.mode === 'defusal') {
      for (const p of room.players.values()) {
        p.money = Math.min(16000, (p.money || 0) + (p.team === winner ? cfg.roundWinMoney : cfg.roundLossMoney));
      }
    }

    const matchOver =
      room.mode === 'defusal'
        ? room.score.ct >= room.winRounds || room.score.t >= room.winRounds
        : true;

    if (matchOver) {
      room.phase = 'matchEnd';
      room.status = 'ended';
      room.phaseTimer = 0;
      broadcastToRoom(room, {
        type: MSG_TYPES.EVENT_MATCH_END,
        winner: room.score.ct === room.score.t ? 'draw' : room.score.ct > room.score.t ? 'ct' : 't',
        reason,
        score: room.score,
        round: room.round,
      });
    } else {
      room.phase = 'roundEnd';
      room.phaseTimer = 4.2;
      broadcastToRoom(room, {
        type: MSG_TYPES.EVENT_ROUND_END,
        winner,
        reason,
        score: room.score,
        round: room.round,
        nextIn: room.phaseTimer,
      });
    }
  }

  function checkElimination(room) {
    if (room.mode !== 'defusal' || room.phase !== 'live') return;
    let ctAlive = 0;
    let tAlive = 0;
    for (const p of room.players.values()) {
      if (!p.alive) continue;
      if (p.team === 'ct') ctAlive++;
      else tAlive++;
    }
    for (const b of room.botEntities.values()) {
      if (!b.alive) continue;
      if (b.team === 'ct') ctAlive++;
      else tAlive++;
    }
    // Only trigger if both sides exist in room (humans + bots)
    const totalCt = countTeam(room, 'ct');
    const totalT = countTeam(room, 't');
    if (totalCt === 0 || totalT === 0) return;

    if (tAlive === 0 && room.bomb.state !== 'planted') {
      finishRound(room, 'ct', 'All Terrorists eliminated');
    } else if (ctAlive === 0) {
      finishRound(room, 't', 'All Counter-Terrorists eliminated');
    }
  }

  function countTeam(room, team) {
    let n = 0;
    for (const p of room.players.values()) if (p.team === team) n++;
    for (const b of room.botEntities.values()) if (b.team === team) n++;
    return n;
  }

  function applyDamage(room, attackerId, targetId, weaponId, distance, hitZone, fallbackAttackerTeam = null, fallbackAttackerName = null) {
    const target = room.players.get(targetId) || room.botEntities.get(targetId);
    if (!target || !target.alive) return;

    const attacker = room.players.get(attackerId) || room.botEntities.get(attackerId);
    const attTeam = attacker ? attacker.team : fallbackAttackerTeam;
    const attName = attacker ? attacker.name : fallbackAttackerName || 'Enemy';

    // Friendly fire disabled
    if (attTeam && attTeam === target.team) return;

    const dmg = computeWeaponDamage(weaponId, distance || 10, hitZone || 'chest', (target.armor || 0) > 0);
    target.hp = Math.max(0, (target.hp ?? 100) - dmg);
    target.armor = Math.max(0, (target.armor ?? 0) - Math.round(dmg * 0.32));
    target.lastDamager = attackerId;

    const killed = target.hp <= 0;
    if (killed) {
      target.alive = false;
      target.deaths = (target.deaths || 0) + 1;
      if (target.hasBomb && room.bomb.carrierId === target.id) {
        target.hasBomb = false;
        room.bomb.state = 'dropped';
        room.bomb.carrierId = null;
        room.bomb.x = target.x;
        room.bomb.y = target.y;
        room.bomb.z = target.z;
      }

      if (attacker) {
        attacker.kills = (attacker.kills || 0) + 1;
        attacker.score = (attacker.score || 0) + (hitZone === 'head' ? 150 : 100);
        const w = WEAPONS[weaponId];
        if (attacker.money !== undefined) {
          attacker.money = Math.min(16000, attacker.money + (w?.killReward || 300));
        }
      }

      const feedEntry = {
        id: randomId('k'),
        killerId: attackerId,
        killerName: attName,
        killerTeam: attTeam || 't',
        victimId: target.id,
        victimName: target.name,
        victimTeam: target.team,
        weapon: weaponId,
        headshot: hitZone === 'head',
        time: Date.now(),
      };
      room.killFeed.unshift(feedEntry);
      if (room.killFeed.length > 6) room.killFeed.pop();

      broadcastToRoom(room, {
        type: MSG_TYPES.EVENT_KILL,
        ...feedEntry,
        damage: dmg,
      });

      if (room.mode === 'tdm') {
        if (attTeam === 'ct' || attTeam === 't') {
          room.score[attTeam] += 1;
          if (room.score[attTeam] >= room.winKills) {
            finishRound(room, attTeam, 'Score limit reached');
            return;
          }
        }
        target.respawnAt = Date.now() + GAME_MODES.tdm.respawnTime * 1000;
      } else {
        checkElimination(room);
      }
    } else {
      broadcastToRoom(room, {
        type: MSG_TYPES.EVENT_DAMAGE,
        attackerId,
        targetId: target.id,
        damage: dmg,
        hp: target.hp,
        armor: target.armor,
        hitZone: hitZone || 'chest',
        weapon: weaponId,
      });
    }
  }

  function removePlayerFromRoom(client) {
    if (!client.roomCode) return;
    const room = rooms.get(client.roomCode);
    client.roomCode = null;
    if (!room) return;

    room.players.delete(client.id);
    if (room.players.size === 0) {
      rooms.delete(room.code);
      return;
    }
    if (room.hostId === client.id) {
      const nextHost = room.players.values().next().value;
      if (nextHost) room.hostId = nextHost.id;
    }
    broadcastToRoom(room, {
      type: MSG_TYPES.ROOM_UPDATED,
      room: serializeRoom(room),
    });
    if (room.status === 'playing') {
      checkElimination(room);
    }
  }

  // Authoritative 20 Hz simulation tick
  let lastTick = Date.now();
  const tickInterval = setInterval(() => {
    const now = Date.now();
    const dt = Math.min(0.1, (now - lastTick) / 1000);
    lastTick = now;

    for (const room of rooms.values()) {
      if (room.status !== 'playing') continue;

      if (room.phase === 'buy') {
        room.phaseTimer -= dt;
        if (room.phaseTimer <= 0) {
          room.phase = 'live';
          room.phaseTimer = room.roundTimer;
        }
      } else if (room.phase === 'live') {
        if (room.mode === 'defusal') {
          if (room.bomb.state === 'planted') {
            room.bomb.timer -= dt;
            if (room.bomb.timer <= 0) {
              room.bomb.state = 'exploded';
              broadcastToRoom(room, {
                type: MSG_TYPES.EVENT_BOMB,
                state: 'exploded',
                x: room.bomb.x,
                y: room.bomb.y,
                z: room.bomb.z,
              });
              finishRound(room, 't', 'Target destroyed');
            }
          } else {
            room.roundTimer -= dt;
            if (room.roundTimer <= 0) {
              finishRound(room, 'ct', 'Time expired');
            }
          }
        } else {
          // TDM
          room.roundTimer -= dt;
          // Respawn dead players
          for (const p of room.players.values()) {
            if (!p.alive && p.respawnAt > 0 && now >= p.respawnAt) {
              const sp = getSpawnPoint(p.team, Math.floor(Math.random() * 5));
              p.x = sp.x; p.y = sp.y; p.z = sp.z; p.yaw = sp.yaw;
              p.hp = 100; p.armor = 100; p.alive = true; p.respawnAt = 0;
            }
          }
          for (const b of room.botEntities.values()) {
            if (!b.alive && b.respawnAt > 0 && now >= b.respawnAt) {
              const sp = getSpawnPoint(b.team, Math.floor(Math.random() * 5));
              b.x = sp.x; b.y = sp.y; b.z = sp.z;
              b.hp = 100; b.armor = 100; b.alive = true; b.respawnAt = 0;
            }
          }
          if (room.roundTimer <= 0) {
            const w = room.score.ct === room.score.t ? 'draw' : room.score.ct > room.score.t ? 'ct' : 't';
            finishRound(room, w, 'Time expired');
          }
        }
      } else if (room.phase === 'roundEnd') {
        room.phaseTimer -= dt;
        if (room.phaseTimer <= 0) {
          startRound(room, false);
        }
      }

      // Broadcast world snapshot
      broadcastToRoom(room, {
        type: MSG_TYPES.SNAPSHOT,
        t: now,
        phase: room.phase,
        phaseTimer: Math.max(0, room.phaseTimer),
        roundTimer: Math.max(0, room.roundTimer),
        round: room.round,
        score: room.score,
        bomb: room.bomb,
        players: Array.from(room.players.values()).map((p) => ({
          id: p.id,
          name: p.name,
          team: p.team,
          x: Number(p.x.toFixed(3)),
          y: Number(p.y.toFixed(3)),
          z: Number(p.z.toFixed(3)),
          yaw: Number(p.yaw.toFixed(3)),
          pitch: Number(p.pitch.toFixed(3)),
          crouch: !!p.crouch,
          moving: !!p.moving,
          action: p.action || null,
          reloading: !!p.reloading,
          hp: p.hp,
          armor: p.armor,
          alive: p.alive,
          weapon: p.weapon,
          kills: p.kills,
          deaths: p.deaths,
          score: p.score,
          money: p.money,
          ping: p.ping || 0,
          hasBomb: !!p.hasBomb,
          isBot: false,
        })),
        bots: Array.from(room.botEntities.values()).map((b) => ({
          id: b.id,
          name: b.name,
          team: b.team,
          x: Number(b.x.toFixed(3)),
          y: Number(b.y.toFixed(3)),
          z: Number(b.z.toFixed(3)),
          yaw: Number(b.yaw.toFixed(3)),
          pitch: Number((b.pitch || 0).toFixed(3)),
          crouch: !!b.crouch,
          moving: !!b.moving,
          action: b.action || null,
          hp: b.hp,
          armor: b.armor,
          alive: b.alive,
          weapon: b.weapon || (b.team === 'ct' ? 'm4a1' : 'ak47'),
          kills: b.kills || 0,
          deaths: b.deaths || 0,
          score: b.score || 0,
          hasBomb: !!b.hasBomb,
          isBot: true,
        })),
      });
    }
  }, 50);

  wss.on('connection', (ws) => {
    const clientId = randomId('p');
    const client = { id: clientId, ws, roomCode: null, name: 'Operator' };
    clients.set(clientId, client);

    ws.on('message', (raw) => {
      let msg;
      try {
        msg = JSON.parse(String(raw));
      } catch {
        return;
      }
      if (!msg || typeof msg.type !== 'string') return;

      switch (msg.type) {
        case MSG_TYPES.PING: {
          safeSend(ws, { type: MSG_TYPES.PONG, ts: msg.ts, serverTime: Date.now() });
          if (client.roomCode && typeof msg.rtt === 'number') {
            const room = rooms.get(client.roomCode);
            const p = room?.players.get(clientId);
            if (p) p.ping = Math.max(1, Math.min(999, Math.round(msg.rtt)));
          }
          break;
        }

        case MSG_TYPES.LIST_ROOMS: {
          safeSend(ws, { type: MSG_TYPES.ROOMS_LIST, rooms: serializePublicRooms() });
          break;
        }

        case MSG_TYPES.CREATE_ROOM: {
          removePlayerFromRoom(client);
          const requestedCode = String(msg.code || '').replace(/\D/g, '').slice(0, 4);
          let code = requestedCode.length === 4 ? requestedCode : generatePasscode(rooms);
          if (rooms.has(code)) {
            if (requestedCode.length === 4) {
              safeSend(ws, { type: MSG_TYPES.ERROR, message: `Passcode ${code} is already in use.` });
              return;
            }
            code = generatePasscode(rooms);
          }

          const playerName = String(msg.playerName || 'Host').trim().slice(0, 16) || 'Host';
          client.name = playerName;
          const mode = msg.mode === 'tdm' ? 'tdm' : 'defusal';
          const cfg = GAME_MODES[mode];
          const room = {
            code,
            name: String(msg.roomName || `${playerName}'s Room`).trim().slice(0, 28),
            hostId: clientId,
            mode,
            maxPlayers: Math.max(2, Math.min(10, Number(msg.maxPlayers) || 10)),
            teamSize: Math.max(2, Math.min(5, Number(msg.teamSize) || 4)),
            botFill: msg.botFill !== false,
            difficulty: ['easy', 'medium', 'expert', 'normal', 'hard'].includes(msg.difficulty)
              ? (msg.difficulty === 'normal' ? 'medium' : msg.difficulty === 'hard' ? 'expert' : msg.difficulty)
              : 'medium',
            winRounds: Math.max(3, Math.min(13, Number(msg.winRounds) || cfg.winRounds || 7)),
            winKills: Math.max(10, Math.min(60, Number(msg.winKills) || cfg.winKills || 30)),
            status: 'lobby',
            phase: 'lobby',
            phaseTimer: 0,
            roundTimer: cfg.roundTime,
            round: 0,
            score: { ct: 0, t: 0 },
            bomb: { state: 'carried', carrierId: null, site: null, x: 0, y: 0, z: 0, timer: cfg.bombTimer },
            killFeed: [],
            players: new Map(),
            botEntities: new Map(),
          };

          const hostPlayer = {
            id: clientId,
            name: playerName,
            team: msg.team === 't' ? 't' : 'ct',
            ready: true,
            x: 0, y: 0, z: 0, yaw: 0, pitch: 0,
            crouch: false, moving: false,
            hp: 100, armor: 100, alive: true,
            weapon: msg.team === 't' ? 'ak47' : 'm4a1',
            kills: 0, deaths: 0, score: 0, money: cfg.startMoney, ping: 1,
            hasBomb: false, respawnAt: 0,
          };
          room.players.set(clientId, hostPlayer);
          rooms.set(code, room);
          client.roomCode = code;

          safeSend(ws, { type: MSG_TYPES.ROOM_JOINED, playerId: clientId, room: serializeRoom(room) });
          break;
        }

        case MSG_TYPES.JOIN_ROOM: {
          const code = String(msg.code || '').replace(/\D/g, '').slice(0, 4);
          const room = rooms.get(code);
          if (!room) {
            safeSend(ws, { type: MSG_TYPES.ERROR, message: `No room found with passcode "${code || '----'}".` });
            return;
          }
          if (room.players.size >= room.maxPlayers) {
            safeSend(ws, { type: MSG_TYPES.ERROR, message: 'This room is full.' });
            return;
          }

          removePlayerFromRoom(client);
          const playerName = String(msg.playerName || 'Player').trim().slice(0, 16) || 'Player';
          client.name = playerName;
          const team = msg.team === 'ct' || msg.team === 't' ? msg.team : pickBalancedTeam(room);
          const cfg = GAME_MODES[room.mode] || GAME_MODES.defusal;

          const player = {
            id: clientId,
            name: playerName,
            team,
            ready: true,
            x: 0, y: 0, z: 0, yaw: 0, pitch: 0,
            crouch: false, moving: false,
            hp: 100, armor: 100, alive: room.status !== 'playing' || room.mode === 'tdm',
            weapon: team === 'ct' ? 'm4a1' : 'ak47',
            kills: 0, deaths: 0, score: 0, money: cfg.startMoney, ping: 12,
            hasBomb: false, respawnAt: 0,
          };
          if (room.status === 'playing') {
            resetPlayerForRound(player, room.players.size, true, cfg.startMoney);
          }
          room.players.set(clientId, player);
          client.roomCode = code;

          safeSend(ws, { type: MSG_TYPES.ROOM_JOINED, playerId: clientId, room: serializeRoom(room) });
          broadcastToRoom(room, { type: MSG_TYPES.ROOM_UPDATED, room: serializeRoom(room) }, clientId);

          if (room.status === 'playing') {
            safeSend(ws, {
              type: MSG_TYPES.GAME_START,
              room: serializeRoom(room),
              round: room.round,
              phase: room.phase,
              phaseTimer: room.phaseTimer,
              roundTimer: room.roundTimer,
              score: room.score,
              bomb: room.bomb,
            });
          }
          break;
        }

        case MSG_TYPES.LEAVE_ROOM: {
          removePlayerFromRoom(client);
          safeSend(ws, { type: MSG_TYPES.ROOM_LEFT });
          break;
        }

        case MSG_TYPES.SET_READY: {
          const room = rooms.get(client.roomCode);
          const p = room?.players.get(clientId);
          if (!room || !p) return;
          p.ready = !!msg.ready;
          broadcastToRoom(room, { type: MSG_TYPES.ROOM_UPDATED, room: serializeRoom(room) });
          break;
        }

        case MSG_TYPES.SWITCH_TEAM: {
          const room = rooms.get(client.roomCode);
          const p = room?.players.get(clientId);
          if (!room || !p) return;
          const next = msg.team === 'ct' || msg.team === 't' ? msg.team : p.team === 'ct' ? 't' : 'ct';
          p.team = next;
          p.weapon = next === 'ct' ? 'm4a1' : 'ak47';
          broadcastToRoom(room, { type: MSG_TYPES.ROOM_UPDATED, room: serializeRoom(room) });
          break;
        }

        case MSG_TYPES.UPDATE_ROOM_SETTINGS: {
          const room = rooms.get(client.roomCode);
          if (!room || room.hostId !== clientId) return;
          if (msg.mode === 'defusal' || msg.mode === 'tdm') room.mode = msg.mode;
          if (typeof msg.botFill === 'boolean') room.botFill = msg.botFill;
          if (['easy', 'medium', 'expert', 'normal', 'hard'].includes(msg.difficulty)) {
            room.difficulty = msg.difficulty === 'normal' ? 'medium' : msg.difficulty === 'hard' ? 'expert' : msg.difficulty;
          }
          if (typeof msg.teamSize === 'number') room.teamSize = Math.max(2, Math.min(5, msg.teamSize));
          if (typeof msg.winRounds === 'number') room.winRounds = Math.max(3, Math.min(13, msg.winRounds));
          if (typeof msg.winKills === 'number') room.winKills = Math.max(10, Math.min(60, msg.winKills));
          broadcastToRoom(room, { type: MSG_TYPES.ROOM_UPDATED, room: serializeRoom(room) });
          break;
        }

        case MSG_TYPES.START_GAME:
        case MSG_TYPES.RESTART_MATCH: {
          const room = rooms.get(client.roomCode);
          if (!room || room.hostId !== clientId) return;
          room.status = 'playing';
          broadcastToRoom(room, { type: MSG_TYPES.GAME_START, room: serializeRoom(room) });
          startRound(room, true);
          break;
        }

        case MSG_TYPES.PLAYER_STATE: {
          const room = rooms.get(client.roomCode);
          const p = room?.players.get(clientId);
          if (!room || !p) return;
          if (Number.isFinite(msg.x)) p.x = msg.x;
          if (Number.isFinite(msg.y)) p.y = msg.y;
          if (Number.isFinite(msg.z)) p.z = msg.z;
          if (Number.isFinite(msg.yaw)) p.yaw = msg.yaw;
          if (Number.isFinite(msg.pitch)) p.pitch = msg.pitch;
          p.crouch = !!msg.crouch;
          p.moving = !!msg.moving;
          p.action = msg.action === 'plant' || msg.action === 'defuse' ? msg.action : null;
          p.reloading = !!msg.reloading;
          if (typeof msg.weapon === 'string' && WEAPONS[msg.weapon]) p.weapon = msg.weapon;
          break;
        }

        case MSG_TYPES.BOT_STATES: {
          // Only host drives bot positions/sync in MP rooms
          const room = rooms.get(client.roomCode);
          if (!room || room.hostId !== clientId || !Array.isArray(msg.bots)) return;
          const seen = new Set();
          for (const b of msg.bots) {
            if (!b || !b.id) continue;
            seen.add(b.id);
            const existing = room.botEntities.get(b.id);
            if (!existing) {
              room.botEntities.set(b.id, {
                id: b.id,
                name: b.name || 'Bot',
                team: b.team === 't' ? 't' : 'ct',
                x: b.x || 0, y: b.y || 0, z: b.z || 0,
                yaw: b.yaw || 0, pitch: b.pitch || 0,
                crouch: !!b.crouch, moving: !!b.moving,
                hp: b.hp ?? 100, armor: b.armor ?? 100,
                alive: b.alive !== false,
                weapon: b.weapon || 'm4a1',
                kills: 0, deaths: 0, score: 0, respawnAt: 0,
              });
            } else {
              existing.x = b.x; existing.y = b.y; existing.z = b.z;
              existing.yaw = b.yaw; existing.pitch = b.pitch || 0;
              existing.crouch = !!b.crouch; existing.moving = !!b.moving;
              existing.action = b.action === 'plant' || b.action === 'defuse' ? b.action : null;
              existing.weapon = b.weapon || existing.weapon;
            }
          }
          for (const id of room.botEntities.keys()) {
            if (!seen.has(id)) room.botEntities.delete(id);
          }
          break;
        }

        case MSG_TYPES.PLAYER_FIRE: {
          const room = rooms.get(client.roomCode);
          if (!room) return;
          const shooterId = msg.shooterId && room.hostId === clientId ? msg.shooterId : clientId;
          broadcastToRoom(room, {
            type: MSG_TYPES.EVENT_FIRE,
            shooterId,
            weapon: msg.weapon,
            ox: msg.ox, oy: msg.oy, oz: msg.oz,
            hx: msg.hx, hy: msg.hy, hz: msg.hz,
            hitType: msg.hitType || 'world',
          }, clientId);
          break;
        }

        case MSG_TYPES.PLAYER_HIT: {
          const room = rooms.get(client.roomCode);
          if (!room || room.status !== 'playing') return;
          const attackerId = msg.attackerId && room.hostId === clientId ? msg.attackerId : clientId;
          applyDamage(
            room,
            attackerId,
            msg.targetId,
            msg.weapon,
            msg.distance,
            msg.hitZone,
            msg.attackerTeam,
            msg.attackerName
          );
          break;
        }

        case MSG_TYPES.PLAYER_GRENADE: {
          const room = rooms.get(client.roomCode);
          if (!room) return;
          broadcastToRoom(room, {
            type: MSG_TYPES.EVENT_GRENADE,
            throwerId: clientId,
            ox: msg.ox, oy: msg.oy, oz: msg.oz,
            vx: msg.vx, vy: msg.vy, vz: msg.vz,
          }, clientId);
          break;
        }

        case MSG_TYPES.GRENADE_EXPLODE: {
          const room = rooms.get(client.roomCode);
          if (!room || room.status !== 'playing') return;
          const { x, y, z } = msg;
          broadcastToRoom(room, { type: MSG_TYPES.EVENT_EXPLODE, x, y, z, ownerId: clientId });
          // Damage nearby players/bots
          const radius = WEAPONS.hegrenade.radius;
          const applyBlast = (ent) => {
            if (!ent.alive) return;
            const d = Math.hypot(ent.x - x, ent.y + 0.9 - y, ent.z - z);
            if (d <= radius) {
              const dmgScale = 1 - d / radius;
              const rawDmg = Math.round(WEAPONS.hegrenade.damage * dmgScale);
              if (rawDmg > 2) {
                const shooter = room.players.get(clientId);
                if (shooter && shooter.team === ent.team && shooter.id !== ent.id) return;
                ent.hp = Math.max(0, ent.hp - rawDmg);
                if (ent.hp <= 0) {
                  ent.alive = false;
                  ent.deaths = (ent.deaths || 0) + 1;
                  if (shooter && shooter.id !== ent.id) {
                    shooter.kills = (shooter.kills || 0) + 1;
                    shooter.score = (shooter.score || 0) + 100;
                  }
                  broadcastToRoom(room, {
                    type: MSG_TYPES.EVENT_KILL,
                    id: randomId('k'),
                    killerId: clientId,
                    killerName: shooter?.name || 'HE',
                    killerTeam: shooter?.team || 't',
                    victimId: ent.id,
                    victimName: ent.name,
                    victimTeam: ent.team,
                    weapon: 'hegrenade',
                    headshot: false,
                    damage: rawDmg,
                    time: Date.now(),
                  });
                  if (room.mode === 'tdm') {
                    if (shooter && shooter.id !== ent.id) room.score[shooter.team] += 1;
                    ent.respawnAt = Date.now() + GAME_MODES.tdm.respawnTime * 1000;
                  } else {
                    checkElimination(room);
                  }
                } else {
                  broadcastToRoom(room, {
                    type: MSG_TYPES.EVENT_DAMAGE,
                    attackerId: clientId,
                    targetId: ent.id,
                    damage: rawDmg,
                    hp: ent.hp,
                    armor: ent.armor,
                    hitZone: 'chest',
                    weapon: 'hegrenade',
                  });
                }
              }
            }
          };
          for (const p of room.players.values()) applyBlast(p);
          for (const b of room.botEntities.values()) applyBlast(b);
          break;
        }

        case MSG_TYPES.BOMB_ACTION: {
          const room = rooms.get(client.roomCode);
          if (!room || room.mode !== 'defusal' || room.phase !== 'live') return;
          const actor = room.players.get(clientId);
          if (!actor || !actor.alive) return;

          if (msg.action === 'plant' && actor.team === 't' && room.bomb.state !== 'planted') {
            const site = BOMB_SITES[msg.site];
            if (!site) return;
            room.bomb.state = 'planted';
            room.bomb.site = msg.site;
            room.bomb.x = msg.x ?? site.x;
            room.bomb.y = msg.y ?? site.y;
            room.bomb.z = msg.z ?? site.z;
            room.bomb.yaw = Number.isFinite(msg.yaw) ? msg.yaw : 0;
            room.bomb.timer = GAME_MODES.defusal.bombTimer;
            room.bomb.carrierId = null;
            actor.hasBomb = false;
            actor.score = (actor.score || 0) + 150;
            broadcastToRoom(room, {
              type: MSG_TYPES.EVENT_BOMB,
              state: 'planted',
              site: msg.site,
              x: room.bomb.x,
              y: room.bomb.y,
              z: room.bomb.z,
              yaw: room.bomb.yaw,
              timer: room.bomb.timer,
              actorName: actor.name,
            });
          } else if (msg.action === 'defuse' && actor.team === 'ct' && room.bomb.state === 'planted') {
            room.bomb.state = 'defused';
            actor.score = (actor.score || 0) + 250;
            broadcastToRoom(room, {
              type: MSG_TYPES.EVENT_BOMB,
              state: 'defused',
              site: room.bomb.site,
              actorName: actor.name,
            });
            finishRound(room, 'ct', 'Bomb defused');
          } else if (msg.action === 'pickup' && actor.team === 't' && room.bomb.state === 'dropped') {
            room.bomb.state = 'carried';
            room.bomb.carrierId = actor.id;
            actor.hasBomb = true;
            broadcastToRoom(room, {
              type: MSG_TYPES.EVENT_BOMB,
              state: 'carried',
              carrierId: actor.id,
            });
          }
          break;
        }

        case MSG_TYPES.BUY_WEAPON: {
          const room = rooms.get(client.roomCode);
          const p = room?.players.get(clientId);
          if (!room || !p) return;
          if (msg.item === 'kevlar') {
            if (room.mode === 'tdm' || p.money >= 1000) {
              if (room.mode !== 'tdm') p.money -= 1000;
              p.armor = 100;
            }
          } else if (WEAPONS[msg.item]) {
            const w = WEAPONS[msg.item];
            if (room.mode === 'tdm' || p.money >= w.price) {
              if (room.mode !== 'tdm') p.money -= w.price;
              p.weapon = w.id;
            }
          }
          break;
        }

        case MSG_TYPES.CHAT: {
          const room = rooms.get(client.roomCode);
          const p = room?.players.get(clientId);
          if (!room || !p) return;
          const text = String(msg.text || '').trim().slice(0, 140);
          if (!text) return;
          broadcastToRoom(room, {
            type: MSG_TYPES.EVENT_CHAT,
            id: randomId('c'),
            sender: p.name,
            team: p.team,
            text,
            time: Date.now(),
          });
          break;
        }

        default:
          break;
      }
    });

    ws.on('close', () => {
      removePlayerFromRoom(client);
      clients.delete(clientId);
    });
  });

  const cleanup = () => {
    clearInterval(tickInterval);
    httpServer.off('upgrade', onUpgrade);
    wss.close();
  };
  httpServer.once('close', cleanup);

  return {
    wss,
    close: cleanup,
  };
}
