export const GAME_MODES = {
  defusal: {
    id: 'defusal',
    label: 'Bomb Defusal',
    shortLabel: 'DEFUSAL',
    roundTime: 105, // seconds
    buyTime: 12,
    bombTimer: 40,
    plantTime: 4.5,
    defuseTime: 5.0,
    winRounds: 7, // first to 7 (quick intense matches)
    maxRounds: 13,
    respawnTime: 0,
    startMoney: 3200,
    roundWinMoney: 3250,
    roundLossMoney: 1900,
  },
  tdm: {
    id: 'tdm',
    label: 'Team Deathmatch',
    shortLabel: 'TDM',
    roundTime: 300, // 5 min match
    buyTime: 0,
    bombTimer: 0,
    winKills: 30,
    respawnTime: 3.0,
    startMoney: 16000,
  },
};

export const TEAMS = {
  ct: {
    id: 'ct',
    name: 'Counter-Terrorists',
    shortName: 'CT',
    color: '#38bdf8',
    darkColor: '#0c4a6e',
  },
  t: {
    id: 't',
    name: 'Terrorists',
    shortName: 'T',
    color: '#f59e0b',
    darkColor: '#78350f',
  },
};

export const PLAYER_CONSTANTS = {
  radius: 0.44,
  standHeight: 1.78,
  crouchHeight: 1.18,
  eyeStand: 1.62,
  eyeCrouch: 1.02,
  walkSpeed: 6.2,
  sneakSpeed: 3.4,
  crouchSpeed: 2.9,
  jumpSpeed: 7.4,
  gravity: 21.5,
  stepHeight: 0.55,
  maxHp: 100,
  maxArmor: 100,
};

export const MSG_TYPES = {
  // Client -> Server
  PING: 'ping',
  LIST_ROOMS: 'list_rooms',
  CREATE_ROOM: 'create_room',
  JOIN_ROOM: 'join_room',
  LEAVE_ROOM: 'leave_room',
  SET_READY: 'set_ready',
  SWITCH_TEAM: 'switch_team',
  UPDATE_ROOM_SETTINGS: 'update_room_settings',
  START_GAME: 'start_game',
  RESTART_MATCH: 'restart_match',
  PLAYER_STATE: 'player_state',
  PLAYER_FIRE: 'player_fire',
  PLAYER_HIT: 'player_hit',
  PLAYER_RELOAD: 'player_reload',
  PLAYER_GRENADE: 'player_grenade',
  GRENADE_EXPLODE: 'grenade_explode',
  BOMB_ACTION: 'bomb_action',
  BUY_WEAPON: 'buy_weapon',
  CHAT: 'chat',
  BOT_STATES: 'bot_states', // Host-authoritative bots in MP rooms

  // Server -> Client
  PONG: 'pong',
  ERROR: 'error',
  ROOMS_LIST: 'rooms_list',
  ROOM_JOINED: 'room_joined',
  ROOM_UPDATED: 'room_updated',
  ROOM_LEFT: 'room_left',
  GAME_START: 'game_start',
  SNAPSHOT: 'snapshot',
  EVENT_FIRE: 'event_fire',
  EVENT_DAMAGE: 'event_damage',
  EVENT_KILL: 'event_kill',
  EVENT_GRENADE: 'event_grenade',
  EVENT_EXPLODE: 'event_explode',
  EVENT_BOMB: 'event_bomb',
  EVENT_ROUND_END: 'event_round_end',
  EVENT_ROUND_START: 'event_round_start',
  EVENT_MATCH_END: 'event_match_end',
  EVENT_CHAT: 'event_chat',
};
