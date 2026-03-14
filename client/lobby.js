const nameInput = document.getElementById("playerName");
const roomInput = document.getElementById("roomCode");
const createRoomBtn = document.getElementById("createRoomBtn");
const joinRoomBtn = document.getElementById("joinRoomBtn");
const copyDeployUrlBtn = document.getElementById("copyDeployUrlBtn");
const shareStatus = document.getElementById("shareStatus");
const deployBadge = document.getElementById("deployBadge");
const lobbyError = document.getElementById("lobbyError");
const SESSION_STORAGE_KEY = "ordinary-session";
const DEPLOY_URL_COPIED_KEY = "ordinary-deploy-url-copied-v1";

function detectEnvironment(hostname) {
  const host = (hostname || "").toLowerCase();

  if (host === "localhost" || host === "127.0.0.1") {
    return "Local";
  }

  if (host.endsWith("onrender.com")) {
    return "Render";
  }

  if (host.endsWith("railway.app") || host.endsWith("up.railway.app")) {
    return "Railway";
  }

  return "Custom";
}

function renderDeployBadge() {
  const env = detectEnvironment(window.location.hostname);
  const normalized = env.toLowerCase();

  deployBadge.classList.remove(
    "deploy-badge-local",
    "deploy-badge-render",
    "deploy-badge-railway",
    "deploy-badge-custom"
  );
  deployBadge.classList.add(`deploy-badge-${normalized}`);
  deployBadge.textContent = `Environment: ${env} | Host: ${window.location.host}`;
}

renderDeployBadge();

try {
  const stored = JSON.parse(localStorage.getItem(SESSION_STORAGE_KEY) || "null");
  if (stored?.playerName) {
    nameInput.value = stored.playerName;
  }
  if (stored?.roomCode) {
    roomInput.value = stored.roomCode;
  }
} catch (error) {
  localStorage.removeItem(SESSION_STORAGE_KEY);
}

function showError(message) {
  lobbyError.textContent = message;
}

function setShareStatus(message, isError = false) {
  shareStatus.textContent = message;
  shareStatus.classList.toggle("error", isError);
}

async function copyDeployUrl(manual = false) {
  const deployUrl = window.location.origin;

  if (!navigator.clipboard || !window.isSecureContext) {
    if (manual) {
      setShareStatus(`Copy this link manually: ${deployUrl}`, true);
    }
    return false;
  }

  try {
    await navigator.clipboard.writeText(deployUrl);
    setShareStatus("Game link copied. Share it so others can join.");
    return true;
  } catch (error) {
    if (manual) {
      setShareStatus(`Could not auto-copy. Share this manually: ${deployUrl}`, true);
    }
    return false;
  }
}

function getName() {
  return nameInput.value.trim();
}

function navigateToGame(params) {
  const query = new URLSearchParams(params);
  window.location.href = `game.html?${query.toString()}`;
}

createRoomBtn.addEventListener("click", () => {
  const name = getName();

  if (!name) {
    showError("Please enter your name.");
    return;
  }

  navigateToGame({ name, create: "1" });
});

joinRoomBtn.addEventListener("click", () => {
  const name = getName();
  const roomCode = roomInput.value.trim().toUpperCase();

  if (!name || !roomCode) {
    showError("Please enter your name and a room code to join.");
    return;
  }

  navigateToGame({ name, room: roomCode });
});

copyDeployUrlBtn.addEventListener("click", async () => {
  const copied = await copyDeployUrl(true);
  if (copied) {
    localStorage.setItem(DEPLOY_URL_COPIED_KEY, "1");
  }
});

window.addEventListener("load", async () => {
  const alreadyCopied = localStorage.getItem(DEPLOY_URL_COPIED_KEY) === "1";
  if (alreadyCopied) {
    return;
  }

  const copied = await copyDeployUrl(false);
  if (copied) {
    localStorage.setItem(DEPLOY_URL_COPIED_KEY, "1");
  }
});
