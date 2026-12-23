import { useEffect, useRef, useState } from 'react';
import { GameEngine } from './game/engine.js';
import { NetworkClient, fetchLanInfo } from './game/network.js';
import { soundEngine } from './game/audio.js';
import { MSG_TYPES } from '../shared/protocol.js';
import { MainMenu } from './components/MainMenu.jsx';
import { MultiplayerLobby } from './components/MultiplayerLobby.jsx';
import { HUD } from './components/HUD.jsx';
import { MobileControls } from './components/MobileControls.jsx';
import { BuyMenu } from './components/BuyMenu.jsx';
import { Scoreboard } from './components/Scoreboard.jsx';
import { PauseMenu } from './components/PauseMenu.jsx';

function detectTouchDevice() {
  if (typeof window === 'undefined') return false;
  return 'ontouchstart' in window || navigator.maxTouchPoints > 0;
}

export default function App() {
  const mountRef = useRef(null);
  const engineRef = useRef(null);
  const netRef = useRef(null);
  const soloConfigRef = useRef(null);

  const [screen, setScreen] = useState('menu'); // 'menu' | 'lobby' | 'playing'
  const [playerName, setPlayerName] = useState(() => {
    try {
      return localStorage.getItem('dustline_name') || `Operator${Math.floor(10 + Math.random() * 89)}`;
    } catch {
      return 'Operator';
    }
  });
  const [serverOnline, setServerOnline] = useState(false);
  const [lanInfo, setLanInfo] = useState(null);
  const [rooms, setRooms] = useState([]);
  const [room, setRoom] = useState(null);
  const [myId, setMyId] = useState(null);
  const [menuError, setMenuError] = useState('');

  const [hud, setHud] = useState(null);
  const [paused, setPaused] = useState(false);
  const [buyOpen, setBuyOpen] = useState(false);
  const [sbOpen, setSbOpen] = useState(false);
  const [touchMode, setTouchMode] = useState(() => detectTouchDevice());
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(0.72);
  const [difficulty, setDifficulty] = useState('medium');
  const [settings, setSettings] = useState({
    mouseSens: 1.0,
    touchSens: 1.25,
    quality: detectTouchDevice() ? 'low' : 'high',
    invertY: false,
  });

  // Save player name
  useEffect(() => {
    try {
      localStorage.setItem('dustline_name', playerName);
    } catch {
      // ignore
    }
  }, [playerName]);

  // Initialize Three.js Engine once
  useEffect(() => {
    if (!mountRef.current) return;
    let engine = null;
    try {
      engine = new GameEngine(mountRef.current, {
        onHudUpdate: (data) => setHud(data),
        onEvent: (type, payload) => {
          if (type === 'toggleBuy') {
            setBuyOpen((prev) => {
              const next = !prev;
              engine?.setPaused(next);
              return next;
            });
          } else if (type === 'pointerLock' && !payload) {
            // Don't force-pause while buy/sb open
          }
        },
      });
      engine.updateSettings(settings);
      engineRef.current = engine;
    } catch (err) {
      const msg = `3D Renderer Error: ${err?.message || 'WebGL failed to initialize'}`;
      queueMicrotask(() => setMenuError(msg));
    }

    return () => {
      engine?.dispose();
      engineRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Initialize Hotspot/LAN WebSocket Client + LAN IP info
  useEffect(() => {
    const net = new NetworkClient();
    netRef.current = net;

    fetchLanInfo().then((info) => {
      if (info) setLanInfo(info);
    });

    net.on('_status', ({ connected }) => {
      setServerOnline(connected);
      if (connected) {
        net.send({ type: MSG_TYPES.LIST_ROOMS });
      }
    });

    net.on(MSG_TYPES.ROOMS_LIST, (msg) => {
      setRooms(msg.rooms || []);
    });

    net.on(MSG_TYPES.ERROR, (msg) => {
      setMenuError(msg.message || 'Connection error.');
    });

    net.on(MSG_TYPES.ROOM_JOINED, (msg) => {
      setMenuError('');
      setMyId(msg.playerId);
      setRoom(msg.room);
      if (msg.room.status === 'playing') {
        setScreen('playing');
        engineRef.current?.startMultiplayerMatch(net, msg.room, msg.playerId);
      } else {
        setScreen('lobby');
      }
    });

    net.on(MSG_TYPES.ROOM_UPDATED, (msg) => {
      setRoom(msg.room);
    });

    net.on(MSG_TYPES.ROOM_LEFT, () => {
      setRoom(null);
      setScreen('menu');
      engineRef.current?.stopMatch();
    });

    net.on(MSG_TYPES.GAME_START, (msg) => {
      setRoom(msg.room);
      setScreen('playing');
      setPaused(false);
      setBuyOpen(false);
      setSbOpen(false);
      engineRef.current?.startMultiplayerMatch(net, msg.room, net.playerId);
    });

    net.on('*', (msg) => {
      engineRef.current?.handleNetworkMessage(msg);
    });

    net.connect();

    return () => {
      net.disconnect();
    };
  }, []);

  // Global keyboard shortcuts for Escape / Tab while playing
  useEffect(() => {
    const onKeyDown = (e) => {
      if (screen !== 'playing') return;
      if (e.code === 'Escape') {
        if (buyOpen) {
          setBuyOpen(false);
          engineRef.current?.setPaused(false);
        } else if (sbOpen) {
          setSbOpen(false);
        } else {
          setPaused((prev) => {
            const next = !prev;
            engineRef.current?.setPaused(next);
            return next;
          });
        }
      } else if (e.code === 'Tab') {
        e.preventDefault();
        setSbOpen(true);
      }
    };
    const onKeyUp = (e) => {
      if (e.code === 'Tab') setSbOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [screen, buyOpen, sbOpen]);

  const handleStartSolo = (cfg) => {
    soundEngine.unlock();
    soloConfigRef.current = cfg;
    setDifficulty(cfg.difficulty || 'medium');
    setRoom(null);
    setMenuError('');
    setPaused(false);
    setBuyOpen(false);
    setSbOpen(false);
    setScreen('playing');
    engineRef.current?.startSoloMatch(cfg);
    if (!touchMode) {
      setTimeout(() => engineRef.current?.requestPointerLock(), 80);
    }
  };

  const handleCreateRoom = async ({ code, mode, difficulty: diff = 'medium', botFill, team }) => {
    soundEngine.unlock();
    setMenuError('');
    setDifficulty(diff);
    const ok = await netRef.current?.connect();
    if (!ok) {
      setMenuError('Could not connect to Hotspot server. Run "npm run host" on the host PC.');
      return;
    }
    netRef.current?.send({
      type: MSG_TYPES.CREATE_ROOM,
      playerName: playerName.trim() || 'Player',
      code,
      mode,
      difficulty: diff,
      botFill,
      team,
      teamSize: 4,
    });
  };

  const handleJoinRoom = async ({ code, team }) => {
    soundEngine.unlock();
    setMenuError('');
    const ok = await netRef.current?.connect();
    if (!ok) {
      setMenuError('Could not connect to Hotspot server.');
      return;
    }
    netRef.current?.send({
      type: MSG_TYPES.JOIN_ROOM,
      playerName: playerName.trim() || 'Player',
      code,
      team,
    });
  };

  const handleLeaveMatch = () => {
    engineRef.current?.stopMatch();
    setPaused(false);
    setBuyOpen(false);
    setSbOpen(false);
    if (room) {
      netRef.current?.send({ type: MSG_TYPES.LEAVE_ROOM });
      setRoom(null);
    }
    setScreen('menu');
  };

  const handleRematch = () => {
    if (room) {
      if (room.hostId === myId) {
        netRef.current?.send({ type: MSG_TYPES.RESTART_MATCH });
      }
    } else if (soloConfigRef.current) {
      handleStartSolo(soloConfigRef.current);
    }
  };

  const handleUpdateSettings = (partial) => {
    setSettings((prev) => {
      const next = { ...prev, ...partial };
      engineRef.current?.updateSettings(next);
      return next;
    });
  };

  const handleToggleMute = () => {
    setMuted((prev) => {
      const next = !prev;
      soundEngine.setMuted(next);
      return next;
    });
  };

  const handleVolumeChange = (v) => {
    setVolume(v);
    soundEngine.setVolume(v);
    if (v > 0 && muted) {
      setMuted(false);
      soundEngine.setMuted(false);
    }
  };

  const handleOpenPause = () => {
    setPaused(true);
    setBuyOpen(false);
    engineRef.current?.setPaused(true);
  };

  const handleResume = () => {
    setPaused(false);
    setBuyOpen(false);
    engineRef.current?.setPaused(false);
    if (!touchMode) engineRef.current?.requestPointerLock();
  };

  const handleOpenBuy = () => {
    setBuyOpen(true);
    setPaused(false);
    engineRef.current?.setPaused(true);
  };

  const handleCloseBuy = () => {
    setBuyOpen(false);
    engineRef.current?.setPaused(false);
    if (!touchMode) engineRef.current?.requestPointerLock();
  };

  return (
    <div className="app-root">
      {/* Persistent 3D Three.js World */}
      <div ref={mountRef} className="game-canvas-mount" />

      {/* Main Menu */}
      {screen === 'menu' && (
        <MainMenu
          playerName={playerName}
          onChangeName={setPlayerName}
          serverOnline={serverOnline}
          lanInfo={lanInfo}
          rooms={rooms}
          error={menuError}
          onStartSolo={handleStartSolo}
          onCreateRoom={handleCreateRoom}
          onJoinRoom={handleJoinRoom}
          onRefreshRooms={() => netRef.current?.send({ type: MSG_TYPES.LIST_ROOMS })}
        />
      )}

      {/* Hotspot / Room Waiting Lobby */}
      {screen === 'lobby' && room && (
        <MultiplayerLobby
          room={room}
          myId={myId}
          lanInfo={lanInfo}
          onSwitchTeam={(t) => netRef.current?.send({ type: MSG_TYPES.SWITCH_TEAM, team: t })}
          onUpdateSettings={(s) => netRef.current?.send({ type: MSG_TYPES.UPDATE_ROOM_SETTINGS, ...s })}
          onStartGame={() => netRef.current?.send({ type: MSG_TYPES.START_GAME })}
          onLeaveRoom={() => netRef.current?.send({ type: MSG_TYPES.LEAVE_ROOM })}
        />
      )}

      {/* Active Gameplay HUD & Controls */}
      {screen === 'playing' && (
        <>
          <HUD
            hud={hud}
            touchMode={touchMode}
            muted={muted}
            onToggleMute={handleToggleMute}
            onOpenPause={handleOpenPause}
            onOpenBuy={handleOpenBuy}
            onOpenScoreboard={() => setSbOpen((v) => !v)}
            onToggleTouchMode={() => setTouchMode((v) => !v)}
            onSelectWeapon={(wId) => engineRef.current?.selectWeapon(wId)}
          />

          {touchMode && !paused && !buyOpen && !hud?.matchResult && (
            <MobileControls engineRef={engineRef} hud={hud} />
          )}

          {buyOpen && (
            <BuyMenu
              hud={hud}
              onBuy={(id) => engineRef.current?.buyItem(id)}
              onClose={handleCloseBuy}
            />
          )}

          {sbOpen && !hud?.matchResult && (
            <Scoreboard hud={hud} onClose={() => setSbOpen(false)} />
          )}

          {hud?.matchResult && (
            <Scoreboard
              hud={hud}
              isMatchEnd
              onRematch={handleRematch}
              onLeave={handleLeaveMatch}
            />
          )}

          {paused && (
            <PauseMenu
              settings={settings}
              difficulty={difficulty}
              onChangeDifficulty={(!room || room.hostId === myId) ? (level) => {
                setDifficulty(level);
                engineRef.current?.setDifficulty(level);
                if (room) netRef.current?.send({ type: MSG_TYPES.UPDATE_ROOM_SETTINGS, difficulty: level });
              } : null}
              touchMode={touchMode}
              muted={muted}
              volume={volume}
              onUpdateSettings={handleUpdateSettings}
              onToggleTouchMode={() => setTouchMode((v) => !v)}
              onToggleMute={handleToggleMute}
              onVolumeChange={handleVolumeChange}
              onResume={handleResume}
              onLeave={handleLeaveMatch}
            />
          )}
        </>
      )}
    </div>
  );
}
