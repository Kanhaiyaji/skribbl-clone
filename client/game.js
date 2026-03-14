const socket = io();

const board = document.getElementById("board");
const ctx = board.getContext("2d");
const colorPicker = document.getElementById("colorPicker");
const brushSize = document.getElementById("brushSize");
const clearCanvasBtn = document.getElementById("clearCanvasBtn");
const penToolBtn = document.getElementById("penToolBtn");
const eraserToolBtn = document.getElementById("eraserToolBtn");
const fillToolBtn = document.getElementById("fillToolBtn");
const undoBtn = document.getElementById("undoBtn");

const roomDisplay = document.getElementById("roomDisplay");
const roundDisplay = document.getElementById("roundDisplay");
const timerDisplay = document.getElementById("timerDisplay");
const turnDisplay = document.getElementById("turnDisplay");
const wordDisplay = document.getElementById("wordDisplay");
const copyRoomBtn = document.getElementById("copyRoomBtn");

const playersList = document.getElementById("playersList");
const leaderboardList = document.getElementById("leaderboardList");
const chatMessages = document.getElementById("chatMessages");
const chatForm = document.getElementById("chatForm");
const chatInput = document.getElementById("chatInput");
const roundDurationInput = document.getElementById("roundDurationInput");
const maxRoundsInput = document.getElementById("maxRoundsInput");
const saveSettingsBtn = document.getElementById("saveSettingsBtn");
const settingsHint = document.getElementById("settingsHint");
const endGameModal = document.getElementById("endGameModal");
const winnerTitle = document.getElementById("winnerTitle");
const winnerSubtitle = document.getElementById("winnerSubtitle");
const finalLeaderboardList = document.getElementById("finalLeaderboardList");
const restartGameBtn = document.getElementById("restartGameBtn");
const backToLobbyBtn = document.getElementById("backToLobbyBtn");

const params = new URLSearchParams(window.location.search);
const playerName = (params.get("name") || "").trim();
const createRoom = params.get("create") === "1";
const requestedRoom = (params.get("room") || "").trim().toUpperCase();
const SESSION_STORAGE_KEY = "ordinary-session";

let myId = null;
let currentRoom = null;
let drawerId = null;
let canDraw = false;
let drawing = false;
let myWord = "";
let currentTool = "pen";

if (!playerName) {
  window.location.href = "index.html";
}

function getStoredSession() {
  try {
    const raw = localStorage.getItem(SESSION_STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (error) {
    return null;
  }
}

function saveSession(roomCode, playerToken) {
  localStorage.setItem(
    SESSION_STORAGE_KEY,
    JSON.stringify({
      roomCode,
      playerName,
      playerToken
    })
  );
}

function clearSession() {
  localStorage.removeItem(SESSION_STORAGE_KEY);
}

function getInitials(name) {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || "")
    .join("");
}

function createIdentityBlock(name) {
  const wrap = document.createElement("div");
  wrap.className = "identity";

  const avatar = document.createElement("span");
  avatar.className = "avatar";
  avatar.textContent = getInitials(name) || "?";

  const label = document.createElement("span");
  label.className = "identity-label";
  label.textContent = name;

  wrap.append(avatar, label);
  return wrap;
}

function addMessage(text, type = "normal") {
  const item = document.createElement("div");
  item.className = `message ${type === "system" ? "system" : ""}`;
  item.textContent = text;
  chatMessages.appendChild(item);
  chatMessages.scrollTop = chatMessages.scrollHeight;
}

function renderSimpleLeaderboard(target, leaderboard) {
  target.innerHTML = "";

  leaderboard.forEach((entry) => {
    const li = document.createElement("li");
    li.textContent = `${entry.name}: ${entry.score}`;
    target.appendChild(li);
  });
}

function redrawStroke(stroke) {
  if (stroke.type === "fill") {
    ctx.fillStyle = stroke.color || "#ffffff";
    ctx.fillRect(0, 0, board.width, board.height);
    return;
  }

  const width = board.width;
  const height = board.height;

  ctx.beginPath();
  ctx.moveTo(stroke.x0 * width, stroke.y0 * height);
  ctx.lineTo(stroke.x1 * width, stroke.y1 * height);
  ctx.strokeStyle = stroke.color;
  ctx.lineWidth = stroke.size;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.stroke();
}

function clearBoard() {
  ctx.clearRect(0, 0, board.width, board.height);
}

function applyFill(color) {
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, board.width, board.height);
}

function setTool(tool) {
  currentTool = tool;
  penToolBtn.classList.toggle("primary", tool === "pen");
  eraserToolBtn.classList.toggle("primary", tool === "eraser");
  fillToolBtn.classList.toggle("primary", tool === "fill");
}

setTool("pen");

function renderPlayers(room) {
  playersList.innerHTML = "";

  room.players.forEach((p) => {
    const li = document.createElement("li");
    li.className = "player-item";

    const info = createIdentityBlock(p.name);
    const badges = document.createElement("div");
    badges.className = "badges";

    if (p.id === room.hostId) {
      const hostBadge = document.createElement("span");
      hostBadge.className = "badge";
      hostBadge.textContent = "Host";
      badges.appendChild(hostBadge);
    }

    if (p.id === room.drawerId) {
      const drawerBadge = document.createElement("span");
      drawerBadge.className = "badge accent";
      drawerBadge.textContent = "Drawer";
      badges.appendChild(drawerBadge);
    }

    if (p.hasGuessed && p.id !== room.drawerId) {
      const guessedBadge = document.createElement("span");
      guessedBadge.className = "badge success";
      guessedBadge.textContent = "Guessed";
      badges.appendChild(guessedBadge);
    }

    if (!p.connected) {
      const offlineBadge = document.createElement("span");
      offlineBadge.className = "badge muted";
      offlineBadge.textContent = "Offline";
      badges.appendChild(offlineBadge);
    }

    li.append(info, badges);
    playersList.appendChild(li);
  });
}

function renderLeaderboard(roomOrLeaderboard) {
  const leaderboard = Array.isArray(roomOrLeaderboard)
    ? roomOrLeaderboard
    : roomOrLeaderboard.leaderboard;

  leaderboardList.innerHTML = "";

  leaderboard.forEach((entry, index) => {
    const li = document.createElement("li");
    li.className = "leaderboard-item";

    const left = createIdentityBlock(entry.name);
    const right = document.createElement("span");
    right.className = "score-pill";
    right.textContent = `#${index + 1} • ${entry.score}`;

    li.append(left, right);
    leaderboardList.appendChild(li);
  });
}

function updateTurnUi() {
  const isHost = currentRoom?.hostId === myId;

  if (currentRoom?.gameOver) {
    canDraw = false;
    clearCanvasBtn.disabled = true;
    colorPicker.disabled = true;
    brushSize.disabled = true;
    penToolBtn.disabled = true;
    eraserToolBtn.disabled = true;
    fillToolBtn.disabled = true;
    undoBtn.disabled = true;
    saveSettingsBtn.disabled = true;
    roundDurationInput.disabled = true;
    maxRoundsInput.disabled = true;
    settingsHint.classList.remove("warn");
    settingsHint.textContent = "Game over. Host can start a new match with Play Again.";
    chatInput.disabled = true;
    chatInput.placeholder = "Game over";
    restartGameBtn.classList.toggle("hidden", currentRoom.hostId !== myId);
    return;
  }

  canDraw = myId && drawerId && myId === drawerId;
  clearCanvasBtn.disabled = !canDraw;
  colorPicker.disabled = !canDraw;
  brushSize.disabled = !canDraw;
  penToolBtn.disabled = !canDraw;
  eraserToolBtn.disabled = !canDraw;
  fillToolBtn.disabled = !canDraw;
  undoBtn.disabled = !canDraw;

  const canEditSettings = Boolean(isHost && !currentRoom?.roundActive);
  saveSettingsBtn.disabled = !canEditSettings;
  roundDurationInput.disabled = !canEditSettings;
  maxRoundsInput.disabled = !canEditSettings;

  if (!isHost) {
    settingsHint.classList.remove("warn");
    settingsHint.textContent = "Only the host can change room settings.";
  } else if (currentRoom?.roundActive) {
    settingsHint.classList.add("warn");
    settingsHint.textContent = "Settings are locked while a round is active.";
  } else {
    settingsHint.classList.remove("warn");
    settingsHint.textContent = "You are host. Adjust settings and press Save Settings.";
  }

  chatInput.disabled = false;

  if (canDraw) {
    turnDisplay.textContent = "Your turn to draw!";
    wordDisplay.textContent = `Your word: ${myWord || "..."}`;
    chatInput.placeholder = "You are drawing this round";
  } else {
    turnDisplay.textContent = "Guess the word from the drawing!";
    chatInput.placeholder = "Type your guess...";
    if (myWord) {
      wordDisplay.textContent = "Word: " + "_ ".repeat(myWord.length).trim();
    }
  }
}

function showEndGameScreen(winners, leaderboard, maxRounds) {
  const winnerNames = winners.map((winner) => winner.name).join(", ");
  winnerTitle.textContent = winners.length > 1 ? `Winners: ${winnerNames}` : `Winner: ${winnerNames}`;
  winnerSubtitle.textContent = `Game finished after ${maxRounds} rounds.`;
  renderSimpleLeaderboard(finalLeaderboardList, leaderboard);
  restartGameBtn.classList.toggle("hidden", currentRoom?.hostId !== myId);
  endGameModal.classList.remove("hidden");
}

function getPointerPosition(event) {
  const rect = board.getBoundingClientRect();
  const clientX = event.clientX ?? event.touches?.[0]?.clientX;
  const clientY = event.clientY ?? event.touches?.[0]?.clientY;

  const x = (clientX - rect.left) / rect.width;
  const y = (clientY - rect.top) / rect.height;

  return {
    x: Math.max(0, Math.min(1, x)),
    y: Math.max(0, Math.min(1, y))
  };
}

let lastPoint = null;

function startDraw(event) {
  if (!canDraw) {
    return;
  }

  if (currentTool === "fill") {
    const fillAction = {
      type: "fill",
      color: colorPicker.value
    };
    applyFill(fillAction.color);
    socket.emit("fillCanvas", { color: colorPicker.value });
    return;
  }

  drawing = true;
  lastPoint = getPointerPosition(event);
}

function moveDraw(event) {
  if (!drawing || !canDraw) {
    return;
  }

  event.preventDefault();
  const current = getPointerPosition(event);
  const strokeColor = currentTool === "eraser" ? "#ffffff" : colorPicker.value;
  const stroke = {
    type: "stroke",
    x0: lastPoint.x,
    y0: lastPoint.y,
    x1: current.x,
    y1: current.y,
    color: strokeColor,
    size: Number(brushSize.value)
  };

  redrawStroke(stroke);
  socket.emit("draw", stroke);
  lastPoint = current;
}

function endDraw() {
  drawing = false;
  lastPoint = null;
}

board.addEventListener("mousedown", startDraw);
board.addEventListener("mousemove", moveDraw);
window.addEventListener("mouseup", endDraw);

board.addEventListener("touchstart", startDraw, { passive: false });
board.addEventListener("touchmove", moveDraw, { passive: false });
window.addEventListener("touchend", endDraw);

clearCanvasBtn.addEventListener("click", () => {
  if (!canDraw) {
    return;
  }

  clearBoard();
  socket.emit("clearCanvas");
});

penToolBtn.addEventListener("click", () => setTool("pen"));
eraserToolBtn.addEventListener("click", () => setTool("eraser"));
fillToolBtn.addEventListener("click", () => setTool("fill"));

undoBtn.addEventListener("click", () => {
  if (!canDraw) {
    return;
  }

  socket.emit("undoStroke");
});

saveSettingsBtn.addEventListener("click", () => {
  const roundDurationSeconds = Number(roundDurationInput.value);
  const maxRounds = Number(maxRoundsInput.value);

  socket.emit("updateRoomSettings", {
    roundDurationSeconds,
    maxRounds
  });
});

window.addEventListener("keydown", (event) => {
  const target = event.target;
  const isTypingTarget = target instanceof HTMLElement &&
    (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable);

  if (isTypingTarget) {
    return;
  }

  const key = event.key.toLowerCase();

  if (event.ctrlKey && key === "z") {
    if (!canDraw) {
      return;
    }

    event.preventDefault();
    socket.emit("undoStroke");
    return;
  }

  if (!canDraw) {
    return;
  }

  if (key === "p") {
    setTool("pen");
  } else if (key === "e") {
    setTool("eraser");
  } else if (key === "f") {
    setTool("fill");
  }
});

copyRoomBtn.addEventListener("click", async () => {
  if (!currentRoom?.code) {
    return;
  }

  try {
    await navigator.clipboard.writeText(currentRoom.code);
    addMessage(`Room code ${currentRoom.code} copied to clipboard.`, "system");
  } catch (error) {
    addMessage(`Room code: ${currentRoom.code}`, "system");
  }
});

restartGameBtn.addEventListener("click", () => {
  socket.emit("restartGame");
});

backToLobbyBtn.addEventListener("click", () => {
  clearSession();
  window.location.href = "index.html";
});

chatForm.addEventListener("submit", (event) => {
  event.preventDefault();

  const text = chatInput.value.trim();
  if (!text) {
    return;
  }

  if (canDraw) {
    addMessage("You are the drawer this round.", "system");
    chatInput.value = "";
    return;
  }

  socket.emit("chatMessage", { text });
  chatInput.value = "";
});

socket.on("connect", () => {
  const storedSession = getStoredSession();
  const canReconnect =
    storedSession &&
    storedSession.playerName === playerName &&
    storedSession.playerToken &&
    (createRoom || storedSession.roomCode === requestedRoom);

  if (canReconnect) {
    socket.emit("reconnectRoom", {
      name: playerName,
      roomCode: storedSession.roomCode,
      playerToken: storedSession.playerToken
    });
  } else if (createRoom) {
    socket.emit("createRoom", { name: playerName });
  } else {
    socket.emit("joinRoom", { name: playerName, roomCode: requestedRoom });
  }
});

socket.on("disconnect", () => {
  addMessage("Connection lost. Trying to restore your session...", "system");
});

socket.on("errorMessage", (message) => {
  if (!myId) {
    alert(message);
    clearSession();
    window.location.href = "index.html";
    return;
  }

  addMessage(message, "system");
});

socket.on("roomJoined", ({ roomCode, playerId, playerToken, room }) => {
  myId = playerId;
  currentRoom = room;
  saveSession(roomCode, playerToken);

  const shareUrl = new URL(window.location.href);
  shareUrl.search = new URLSearchParams({ name: playerName, room: roomCode }).toString();
  window.history.replaceState({}, "", shareUrl.toString());

  roomDisplay.textContent = `Room: ${roomCode}`;
  roundDisplay.textContent = `Round: ${room.roundNumber}/${room.maxRounds}`;
  timerDisplay.textContent = `Time: ${room.timeLeft}`;
  roundDurationInput.value = room.roundDurationSeconds;
  maxRoundsInput.value = room.maxRounds;

  drawerId = room.drawerId;
  myWord = "";

  if (!drawerId) {
    turnDisplay.textContent = "Waiting for more players to start...";
    wordDisplay.textContent = "Word: _ _ _";
  }

  renderPlayers(room);
  renderLeaderboard(room);
  updateTurnUi();
});

socket.on("roomUpdate", (room) => {
  currentRoom = room;
  drawerId = room.drawerId;

  roundDisplay.textContent = `Round: ${room.roundNumber}/${room.maxRounds}`;
  timerDisplay.textContent = `Time: ${room.timeLeft}`;
  roundDurationInput.value = room.roundDurationSeconds;
  maxRoundsInput.value = room.maxRounds;

  renderPlayers(room);
  renderLeaderboard(room);
  updateTurnUi();
});

socket.on("strokeHistory", (history) => {
  clearBoard();
  history.forEach(redrawStroke);
});

socket.on("fillCanvas", (fillAction) => {
  redrawStroke(fillAction);
});

socket.on("draw", (stroke) => {
  redrawStroke(stroke);
});

socket.on("clearCanvas", () => {
  clearBoard();
});

socket.on("roundStarted", ({ drawerId: newDrawerId, drawerName, roundNumber, wordLength, timeLeft }) => {
  drawerId = newDrawerId;
  myWord = "";
  setTool("pen");

  roundDisplay.textContent = `Round: ${roundNumber}/${currentRoom?.maxRounds || roundNumber}`;
  timerDisplay.textContent = `Time: ${timeLeft}`;

  turnDisplay.textContent = `${drawerName} is drawing.`;
  wordDisplay.textContent = `Word: ${"_ ".repeat(wordLength).trim()}`;

  updateTurnUi();
  addMessage(`Round ${roundNumber} started. ${drawerName} is drawing.`, "system");
});

socket.on("yourWord", ({ word }) => {
  myWord = word;
  updateTurnUi();
});

socket.on("timerUpdate", ({ timeLeft }) => {
  timerDisplay.textContent = `Time: ${timeLeft}`;
});

socket.on("roundEnded", ({ word, reason, leaderboard }) => {
  myWord = "";
  canDraw = false;
  clearCanvasBtn.disabled = true;
  colorPicker.disabled = true;
  brushSize.disabled = true;
  penToolBtn.disabled = true;
  eraserToolBtn.disabled = true;
  fillToolBtn.disabled = true;
  undoBtn.disabled = true;
  wordDisplay.textContent = `Word: ${word}`;
  turnDisplay.textContent = reason;

  renderLeaderboard(leaderboard);

  addMessage(`Round ended: ${reason}`, "system");
});

socket.on("gameFinished", ({ winners, leaderboard, maxRounds }) => {
  currentRoom = {
    ...currentRoom,
    gameOver: true
  };

  turnDisplay.textContent = "Game over";
  wordDisplay.textContent = "Start a new room to play again.";
  renderLeaderboard(leaderboard);
  updateTurnUi();
  showEndGameScreen(winners, leaderboard, maxRounds);
  addMessage("Game finished. Final scores are locked.", "system");
});

socket.on("gameReset", ({ room }) => {
  currentRoom = room;
  drawerId = room.drawerId;
  myWord = "";
  setTool("pen");
  clearBoard();
  endGameModal.classList.add("hidden");
  roomDisplay.textContent = `Room: ${room.code}`;
  roundDisplay.textContent = `Round: ${room.roundNumber}/${room.maxRounds}`;
  timerDisplay.textContent = `Time: ${room.timeLeft}`;
  roundDurationInput.value = room.roundDurationSeconds;
  maxRoundsInput.value = room.maxRounds;
  turnDisplay.textContent = "Waiting for the next round...";
  wordDisplay.textContent = "Word: _ _ _";
  renderPlayers(room);
  renderLeaderboard(room);
  updateTurnUi();
  addMessage("A new game has started. Scores have been reset.", "system");
});

socket.on("chatMessage", ({ playerName: fromName, text }) => {
  addMessage(`${fromName}: ${text}`);
});

socket.on("systemMessage", ({ message }) => {
  addMessage(message, "system");
});

socket.on("playerGuessedCorrectly", ({ playerName: guesser, earned }) => {
  addMessage(`${guesser} guessed correctly (+${earned})`, "system");
});
