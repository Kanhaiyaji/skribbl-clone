const path = require("path");
const fs = require("fs");
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3000;
const DEFAULT_ROUND_DURATION_SECONDS = 60;
const BETWEEN_ROUNDS_SECONDS = 6;
const DEFAULT_MAX_ROUNDS = 6;
const RECONNECT_GRACE_MS = 30000;
const MIN_ROUND_DURATION = 20;
const MAX_ROUND_DURATION = 180;
const MIN_MAX_ROUNDS = 3;
const MAX_MAX_ROUNDS = 15;
const STORAGE_PATH = path.join(__dirname, "data", "rooms.json");

const WORDS = [
  "apple",
  "castle",
  "rocket",
  "guitar",
  "pirate",
  "dragon",
  "flower",
  "pencil",
  "window",
  "banana",
  "island",
  "camera",
  "mountain",
  "rainbow",
  "bicycle",
  "planet",
  "treasure",
  "octopus",
  "lantern",
  "volcano"
];

// In-memory game state keyed by room code.
const rooms = new Map();
let persistTimeout = null;

function ensureStorageDirectory() {
  fs.mkdirSync(path.dirname(STORAGE_PATH), { recursive: true });
}

function serializeRoom(room) {
  return {
    code: room.code,
    hostToken: room.hostToken,
    currentWord: "",
    roundNumber: room.roundNumber,
    maxRounds: room.maxRounds,
    roundDurationSeconds: room.roundDurationSeconds,
    roundActive: false,
    gameOver: room.gameOver,
    timeLeft: room.roundDurationSeconds,
    drawerIndex: room.drawerIndex,
    strokes: room.strokes || [],
    players: room.players.map((player) => ({
      token: player.token,
      name: player.name,
      score: player.score,
      hasGuessed: false
    }))
  };
}

function scheduleStateSave() {
  if (persistTimeout) {
    clearTimeout(persistTimeout);
  }

  persistTimeout = setTimeout(() => {
    persistTimeout = null;
    ensureStorageDirectory();

    const payload = {
      rooms: [...rooms.values()].map(serializeRoom)
    };

    fs.writeFileSync(STORAGE_PATH, JSON.stringify(payload, null, 2), "utf-8");
  }, 120);
}

function hydrateRoom(savedRoom) {
  const room = {
    code: savedRoom.code,
    hostToken: savedRoom.hostToken,
    currentWord: "",
    roundNumber: Number(savedRoom.roundNumber) || 0,
    maxRounds: Number(savedRoom.maxRounds) || DEFAULT_MAX_ROUNDS,
    roundDurationSeconds: Number(savedRoom.roundDurationSeconds) || DEFAULT_ROUND_DURATION_SECONDS,
    roundActive: false,
    gameOver: Boolean(savedRoom.gameOver),
    timeLeft: Number(savedRoom.roundDurationSeconds) || DEFAULT_ROUND_DURATION_SECONDS,
    drawerIndex: Math.max(-1, Number(savedRoom.drawerIndex) || -1),
    timerInterval: null,
    pendingRoundStart: false,
    pendingRoundTimeout: null,
    strokes: Array.isArray(savedRoom.strokes) ? savedRoom.strokes : [],
    players: Array.isArray(savedRoom.players)
      ? savedRoom.players.map((player) => ({
          id: null,
          token: player.token,
          name: player.name,
          score: Number(player.score) || 0,
          hasGuessed: false,
          connected: false,
          disconnectTimer: null
        }))
      : []
  };

  if (room.players.length === 0) {
    return null;
  }

  if (!room.hostToken || !room.players.find((player) => player.token === room.hostToken)) {
    room.hostToken = room.players[0].token;
  }

  if (room.drawerIndex >= room.players.length) {
    room.drawerIndex = room.players.length - 1;
  }

  room.maxRounds = Math.max(MIN_MAX_ROUNDS, Math.min(MAX_MAX_ROUNDS, room.maxRounds));
  room.roundDurationSeconds = Math.max(
    MIN_ROUND_DURATION,
    Math.min(MAX_ROUND_DURATION, room.roundDurationSeconds)
  );
  room.timeLeft = room.roundDurationSeconds;

  return room;
}

function loadPersistedState() {
  try {
    if (!fs.existsSync(STORAGE_PATH)) {
      return;
    }

    const raw = fs.readFileSync(STORAGE_PATH, "utf-8");
    const parsed = JSON.parse(raw);

    if (!Array.isArray(parsed.rooms)) {
      return;
    }

    parsed.rooms.forEach((savedRoom) => {
      const room = hydrateRoom(savedRoom);
      if (room) {
        rooms.set(room.code, room);
      }
    });

    if (rooms.size > 0) {
      console.log(`Loaded ${rooms.size} room(s) from disk.`);
    }
  } catch (error) {
    console.error("Failed to load persisted rooms:", error.message);
  }
}

app.use(express.static(path.join(__dirname, "../client")));

app.get("/health", (req, res) => {
  res.json({ ok: true });
});

function generateRoomCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";

  for (let i = 0; i < 5; i += 1) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }

  return code;
}

function getUniqueRoomCode() {
  let code = generateRoomCode();

  while (rooms.has(code)) {
    code = generateRoomCode();
  }

  return code;
}

function getLeaderboard(players) {
  return [...players]
    .sort((a, b) => b.score - a.score)
    .map((p) => ({ id: p.id, name: p.name, score: p.score }));
}

function generatePlayerToken() {
  return Math.random().toString(36).slice(2, 12) + Date.now().toString(36);
}

function getHostPlayer(room) {
  return room.players.find((player) => player.token === room.hostToken) || null;
}

function isHostSocket(room, socketId) {
  const player = room.players.find((entry) => entry.id === socketId);
  return Boolean(player && player.token === room.hostToken);
}

function sanitizeRoom(room) {
  const hostPlayer = getHostPlayer(room);

  return {
    code: room.code,
    drawerId: room.players[room.drawerIndex]?.id || null,
    drawerName: room.players[room.drawerIndex]?.name || null,
    hostId: hostPlayer?.id || null,
    hostName: hostPlayer?.name || null,
    roundNumber: room.roundNumber,
    maxRounds: room.maxRounds,
    roundDurationSeconds: room.roundDurationSeconds,
    roundActive: room.roundActive,
    gameOver: room.gameOver,
    timeLeft: room.timeLeft,
    players: room.players.map((p) => ({
      id: p.id,
      name: p.name,
      score: p.score,
      hasGuessed: p.hasGuessed,
      connected: p.connected
    })),
    leaderboard: getLeaderboard(room.players)
  };
}

function emitRoomUpdate(room) {
  io.to(room.code).emit("roomUpdate", sanitizeRoom(room));
  scheduleStateSave();
}

function broadcastSystemMessage(room, message) {
  io.to(room.code).emit("systemMessage", {
    message,
    timestamp: Date.now()
  });
}

function clearRoomTimer(room) {
  if (room.timerInterval) {
    clearInterval(room.timerInterval);
    room.timerInterval = null;
  }
}

function clearPendingRound(room) {
  if (room.pendingRoundTimeout) {
    clearTimeout(room.pendingRoundTimeout);
    room.pendingRoundTimeout = null;
  }
}

function maybeStartGame(room) {
  if (room.roundActive || room.players.length < 2 || room.pendingRoundStart || room.gameOver) {
    return;
  }

  room.pendingRoundStart = true;
  broadcastSystemMessage(room, "Round starts in 3 seconds...");

  clearPendingRound(room);
  room.pendingRoundTimeout = setTimeout(() => {
    room.pendingRoundTimeout = null;
    room.pendingRoundStart = false;
    if (!rooms.has(room.code)) {
      return;
    }

    if (room.players.length >= 2 && !room.roundActive) {
      startRound(room);
    }
  }, 3000);
}

function startRound(room) {
  if (room.gameOver || room.players.length < 2) {
    return;
  }

  clearRoomTimer(room);

  room.roundActive = true;
  room.roundNumber += 1;
  room.timeLeft = room.roundDurationSeconds;
  room.strokes = [];
  room.currentWord = WORDS[Math.floor(Math.random() * WORDS.length)];

  room.drawerIndex = room.players.length === 0 ? -1 : (room.drawerIndex + 1) % room.players.length;

  room.players.forEach((p, index) => {
    p.hasGuessed = index === room.drawerIndex;
  });

  const drawer = room.players[room.drawerIndex];

  io.to(room.code).emit("clearCanvas");
  io.to(room.code).emit("roundStarted", {
    drawerId: drawer?.id || null,
    drawerName: drawer?.name || "",
    roundNumber: room.roundNumber,
    wordLength: room.currentWord.length,
    timeLeft: room.timeLeft
  });

  if (drawer) {
    io.to(drawer.id).emit("yourWord", { word: room.currentWord });
  }

  emitRoomUpdate(room);

  room.timerInterval = setInterval(() => {
    room.timeLeft -= 1;
    io.to(room.code).emit("timerUpdate", { timeLeft: room.timeLeft });

    if (room.timeLeft <= 0) {
      endRound(room, "Time is up!");
    }
  }, 1000);
}

function finishGame(room) {
  if (room.gameOver) {
    return;
  }

  room.gameOver = true;
  room.roundActive = false;
  room.pendingRoundStart = false;
  room.currentWord = "";
  clearRoomTimer(room);

  const leaderboard = getLeaderboard(room.players);
  const highestScore = leaderboard[0]?.score ?? 0;
  const winners = leaderboard.filter((entry) => entry.score === highestScore);

  io.to(room.code).emit("gameFinished", {
    winners,
    leaderboard,
    maxRounds: room.maxRounds
  });

  broadcastSystemMessage(room, "Game finished. Create a new room to play again.");
  emitRoomUpdate(room);
}

function resetRoomForReplay(room) {
  room.currentWord = "";
  room.roundNumber = 0;
  room.roundActive = false;
  room.gameOver = false;
  room.timeLeft = room.roundDurationSeconds;
  room.drawerIndex = -1;
  room.strokes = [];
  room.pendingRoundStart = false;
  clearRoomTimer(room);
  clearPendingRound(room);

  room.players.forEach((player) => {
    player.score = 0;
    player.hasGuessed = false;
  });

  io.to(room.code).emit("clearCanvas");
  io.to(room.code).emit("gameReset", {
    room: sanitizeRoom(room)
  });
}

function removePlayerFromRoom(room, playerId) {
  const previousDrawer = room.players[room.drawerIndex] || null;
  const leavingPlayer = room.players.find((p) => p.id === playerId);
  const leavingIndex = room.players.findIndex((p) => p.id === playerId);

  if (!leavingPlayer) {
    return;
  }

  if (leavingPlayer.disconnectTimer) {
    clearTimeout(leavingPlayer.disconnectTimer);
    leavingPlayer.disconnectTimer = null;
  }

  room.players = room.players.filter((p) => p.id !== playerId);

  if (room.players.length === 0) {
    clearRoomTimer(room);
    clearPendingRound(room);
    rooms.delete(room.code);
    scheduleStateSave();
    return;
  }

  if (leavingPlayer.token === room.hostToken) {
    room.hostToken = room.players[0].token;
  }

  if (leavingIndex !== -1 && leavingIndex < room.drawerIndex) {
    room.drawerIndex -= 1;
  }

  if (room.drawerIndex >= room.players.length) {
    room.drawerIndex = Math.max(0, room.players.length - 1);
  }

  broadcastSystemMessage(room, `${leavingPlayer.name} left the room.`);

  const wasDrawer = room.roundActive && previousDrawer && previousDrawer.id === playerId;

  emitRoomUpdate(room);

  if (wasDrawer) {
    endRound(room, "Drawer left the round.");
  } else if (!room.roundActive && room.players.length >= 2) {
    maybeStartGame(room);
  }
}

function endRound(room, reasonText) {
  if (!room.roundActive) {
    return;
  }

  room.roundActive = false;
  clearRoomTimer(room);

  io.to(room.code).emit("roundEnded", {
    word: room.currentWord,
    reason: reasonText,
    leaderboard: getLeaderboard(room.players)
  });

  broadcastSystemMessage(room, `Round ended. The word was: ${room.currentWord}`);
  emitRoomUpdate(room);

  setTimeout(() => {
    if (!rooms.has(room.code)) {
      return;
    }

    if (room.roundNumber >= room.maxRounds) {
      finishGame(room);
      return;
    }

    if (room.players.length >= 2) {
      startRound(room);
    } else {
      broadcastSystemMessage(room, "Waiting for more players to continue.");
    }
  }, BETWEEN_ROUNDS_SECONDS * 1000);
}

function createRoom(hostSocketId, hostName) {
  const hostToken = generatePlayerToken();
  const code = getUniqueRoomCode();
  const room = {
    code,
    hostToken,
    currentWord: "",
    roundNumber: 0,
    maxRounds: DEFAULT_MAX_ROUNDS,
    roundDurationSeconds: DEFAULT_ROUND_DURATION_SECONDS,
    roundActive: false,
    gameOver: false,
    timeLeft: DEFAULT_ROUND_DURATION_SECONDS,
    drawerIndex: -1,
    timerInterval: null,
    pendingRoundStart: false,
    pendingRoundTimeout: null,
    strokes: [],
    players: [
      {
        id: hostSocketId,
        token: hostToken,
        name: hostName,
        score: 0,
        hasGuessed: false,
        connected: true,
        disconnectTimer: null
      }
    ]
  };

  rooms.set(code, room);
  return room;
}

function normalizeRoomCode(code) {
  return (code || "").trim().toUpperCase();
}

function normalizeName(name) {
  return (name || "").trim().slice(0, 20);
}

io.on("connection", (socket) => {
  socket.on("createRoom", ({ name }) => {
    const playerName = normalizeName(name);

    if (!playerName) {
      socket.emit("errorMessage", "Please provide a valid name.");
      return;
    }

    const room = createRoom(socket.id, playerName);
    socket.join(room.code);
    socket.data.roomCode = room.code;
    socket.data.playerToken = room.players[0].token;

    socket.emit("roomJoined", {
      roomCode: room.code,
      playerId: socket.id,
      playerToken: room.players[0].token,
      room: sanitizeRoom(room)
    });

    broadcastSystemMessage(room, `${playerName} created room ${room.code}.`);
    emitRoomUpdate(room);
  });

  socket.on("joinRoom", ({ name, roomCode }) => {
    const playerName = normalizeName(name);
    const code = normalizeRoomCode(roomCode);

    if (!playerName || !code) {
      socket.emit("errorMessage", "Name and room code are required.");
      return;
    }

    const room = rooms.get(code);

    if (!room) {
      socket.emit("errorMessage", "Room not found. Check the room code.");
      return;
    }

    if (room.gameOver) {
      socket.emit("errorMessage", "This room has already finished its game. Create a new one.");
      return;
    }

    if (room.players.find((p) => p.id === socket.id)) {
      socket.emit("errorMessage", "You are already in this room.");
      return;
    }

    const playerToken = generatePlayerToken();

    room.players.push({
      id: socket.id,
      token: playerToken,
      name: playerName,
      score: 0,
      hasGuessed: false,
      connected: true,
      disconnectTimer: null
    });

    socket.join(code);
    socket.data.roomCode = code;
    socket.data.playerToken = playerToken;

    socket.emit("roomJoined", {
      roomCode: code,
      playerId: socket.id,
      playerToken,
      room: sanitizeRoom(room)
    });

    if (room.strokes.length > 0) {
      socket.emit("strokeHistory", room.strokes);
    }

    broadcastSystemMessage(room, `${playerName} joined the room.`);
    emitRoomUpdate(room);
    maybeStartGame(room);
  });

  socket.on("reconnectRoom", ({ name, roomCode, playerToken }) => {
    const playerName = normalizeName(name);
    const code = normalizeRoomCode(roomCode);
    const room = rooms.get(code);

    if (!playerName || !code || !playerToken || !room) {
      socket.emit("errorMessage", "Unable to restore your previous session.");
      return;
    }

    const player = room.players.find(
      (entry) => entry.token === playerToken && entry.name === playerName
    );

    if (!player) {
      socket.emit("errorMessage", "Your previous session is no longer available.");
      return;
    }

    if (player.disconnectTimer) {
      clearTimeout(player.disconnectTimer);
      player.disconnectTimer = null;
    }

    player.id = socket.id;
    player.connected = true;

    socket.join(code);
    socket.data.roomCode = code;
    socket.data.playerToken = playerToken;

    socket.emit("roomJoined", {
      roomCode: code,
      playerId: socket.id,
      playerToken,
      room: sanitizeRoom(room)
    });

    if (room.strokes.length > 0) {
      socket.emit("strokeHistory", room.strokes);
    }

    const drawer = room.players[room.drawerIndex];
    if (drawer && drawer.id === socket.id && room.roundActive) {
      socket.emit("yourWord", { word: room.currentWord });
    }

    broadcastSystemMessage(room, `${player.name} reconnected.`);
    emitRoomUpdate(room);
  });

  socket.on("draw", (stroke) => {
    const code = socket.data.roomCode;
    const room = rooms.get(code);

    if (!room || !room.roundActive) {
      return;
    }

    const drawer = room.players[room.drawerIndex];
    if (!drawer || drawer.id !== socket.id) {
      return;
    }

    // Keep only normalized fields to avoid sending excess data.
    const safeStroke = {
      type: "stroke",
      x0: stroke.x0,
      y0: stroke.y0,
      x1: stroke.x1,
      y1: stroke.y1,
      color: stroke.color,
      size: stroke.size
    };

    room.strokes.push(safeStroke);
    socket.to(code).emit("draw", safeStroke);
  });

  socket.on("clearCanvas", () => {
    const code = socket.data.roomCode;
    const room = rooms.get(code);

    if (!room || !room.roundActive) {
      return;
    }

    const drawer = room.players[room.drawerIndex];
    if (!drawer || drawer.id !== socket.id) {
      return;
    }

    room.strokes = [];
    io.to(code).emit("clearCanvas");
    scheduleStateSave();
  });

  socket.on("undoStroke", () => {
    const code = socket.data.roomCode;
    const room = rooms.get(code);

    if (!room || !room.roundActive) {
      return;
    }

    const drawer = room.players[room.drawerIndex];
    if (!drawer || drawer.id !== socket.id) {
      return;
    }

    if (room.strokes.length === 0) {
      return;
    }

    room.strokes.pop();
    io.to(code).emit("strokeHistory", room.strokes);
    scheduleStateSave();
  });

  socket.on("fillCanvas", ({ color }) => {
    const code = socket.data.roomCode;
    const room = rooms.get(code);

    if (!room || !room.roundActive) {
      return;
    }

    const drawer = room.players[room.drawerIndex];
    if (!drawer || drawer.id !== socket.id) {
      return;
    }

    const normalizedColor = typeof color === "string" ? color.slice(0, 16) : "#111111";
    const fillAction = {
      type: "fill",
      color: normalizedColor
    };

    room.strokes.push(fillAction);
    io.to(code).emit("fillCanvas", fillAction);
    scheduleStateSave();
  });

  socket.on("updateRoomSettings", ({ roundDurationSeconds, maxRounds }) => {
    const code = socket.data.roomCode;
    const room = rooms.get(code);

    if (!room) {
      return;
    }

    if (!isHostSocket(room, socket.id)) {
      socket.emit("errorMessage", "Only the host can change room settings.");
      return;
    }

    if (room.roundActive) {
      socket.emit("errorMessage", "Wait for the current round to finish before changing settings.");
      return;
    }

    const nextRoundDuration = Math.max(
      MIN_ROUND_DURATION,
      Math.min(MAX_ROUND_DURATION, Number(roundDurationSeconds) || room.roundDurationSeconds)
    );
    const nextMaxRounds = Math.max(
      MIN_MAX_ROUNDS,
      Math.min(MAX_MAX_ROUNDS, Number(maxRounds) || room.maxRounds)
    );

    room.roundDurationSeconds = nextRoundDuration;
    room.maxRounds = nextMaxRounds;
    room.timeLeft = room.roundDurationSeconds;

    broadcastSystemMessage(
      room,
      `Host updated settings: ${room.roundDurationSeconds}s rounds, ${room.maxRounds} total rounds.`
    );
    emitRoomUpdate(room);
  });

  socket.on("chatMessage", ({ text }) => {
    const code = socket.data.roomCode;
    const room = rooms.get(code);

    if (!room) {
      return;
    }

    const player = room.players.find((p) => p.id === socket.id);
    if (!player) {
      return;
    }

    const trimmed = (text || "").trim().slice(0, 120);
    if (!trimmed) {
      return;
    }

    const drawer = room.players[room.drawerIndex];
    const normalizedGuess = trimmed.toLowerCase();
    const normalizedWord = room.currentWord.toLowerCase();

    const isCorrectGuess =
      room.roundActive &&
      drawer &&
      socket.id !== drawer.id &&
      !player.hasGuessed &&
      normalizedGuess === normalizedWord;

    if (isCorrectGuess) {
      player.hasGuessed = true;
      // Reward faster guesses with more points.
      const earned = 100 + room.timeLeft;
      player.score += earned;

      io.to(code).emit("playerGuessedCorrectly", {
        playerId: player.id,
        playerName: player.name,
        earned
      });

      broadcastSystemMessage(room, `${player.name} guessed the word (+${earned}).`);
      emitRoomUpdate(room);

      const allGuessersDone = room.players
        .filter((p, index) => index !== room.drawerIndex && p.connected)
        .every((p) => p.hasGuessed);

      if (allGuessersDone) {
        endRound(room, "Everyone guessed the word!");
      }

      return;
    }

    io.to(code).emit("chatMessage", {
      playerId: player.id,
      playerName: player.name,
      text: trimmed,
      timestamp: Date.now()
    });
  });

  socket.on("restartGame", () => {
    const code = socket.data.roomCode;
    const room = rooms.get(code);

    if (!room) {
      return;
    }

    const player = room.players.find((entry) => entry.id === socket.id);
    if (!player || !isHostSocket(room, socket.id)) {
      socket.emit("errorMessage", "Only the host can restart the game.");
      return;
    }

    resetRoomForReplay(room);
    broadcastSystemMessage(room, `${player.name} started a new game.`);
    emitRoomUpdate(room);
    maybeStartGame(room);
  });

  socket.on("disconnect", () => {
    const code = socket.data.roomCode;
    const room = rooms.get(code);

    if (!room) {
      return;
    }

    const leavingPlayer = room.players.find((p) => p.id === socket.id);
    if (!leavingPlayer) {
      return;
    }

    leavingPlayer.connected = false;
    leavingPlayer.disconnectTimer = setTimeout(() => {
      const latestRoom = rooms.get(code);
      if (!latestRoom) {
        return;
      }

      removePlayerFromRoom(latestRoom, leavingPlayer.id);
    }, RECONNECT_GRACE_MS);

    broadcastSystemMessage(
      room,
      `${leavingPlayer.name} disconnected. Keeping their seat for 30 seconds.`
    );
    emitRoomUpdate(room);

    const drawer = room.players[room.drawerIndex];
    if (room.roundActive && drawer && drawer.id === socket.id) {
      endRound(room, "Drawer disconnected.");
    }
  });
});

loadPersistedState();

process.on("SIGINT", () => {
  if (persistTimeout) {
    clearTimeout(persistTimeout);
    persistTimeout = null;
  }

  try {
    ensureStorageDirectory();
    const payload = {
      rooms: [...rooms.values()].map(serializeRoom)
    };
    fs.writeFileSync(STORAGE_PATH, JSON.stringify(payload, null, 2), "utf-8");
  } catch (error) {
    console.error("Failed to persist rooms on shutdown:", error.message);
  }

  process.exit(0);
});

server.listen(PORT, () => {
  console.log(`Ordinary server running at http://localhost:${PORT}`);
});
