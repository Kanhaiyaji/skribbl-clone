
Link :- [https://ordinary.onrender.com/](https://ordinary.onrender.com/)

# Ordinary

Ordinary is a full stack multiplayer drawing and guessing game inspired by Skribbl-style gameplay.

## Tech Stack

- Backend: Node.js, Express, Socket.io
- Frontend: HTML, CSS, JavaScript
- Drawing: Canvas API

## Features

- Create or join rooms with room codes
- Multiplayer rooms with real-time updates
- Turn-based drawer rotation
- Random word for the current drawer each round
- Real-time collaborative drawing sync
- Drawing tools: pen, eraser, fill, undo, clear
- Keyboard shortcuts: P (Pen), E (Eraser), F (Fill), Ctrl+Z (Undo)
- Chat-based guessing system
- Score points for correct guesses
- Live leaderboard and player list
- Round timer and automatic next-round transitions
- Host room settings for round time and total rounds
- Fixed-length match with a final winner screen
- Copyable room code from the game HUD
- Lobby can auto-copy your deploy base URL for quick sharing
- Lobby shows a deploy status badge (Local/Render/Railway/Custom + host)
- Host-owned Play Again control after a match ends
- Session restore after refresh or short disconnects
- Simple avatar badges for players, host, drawer, and guessed status

## Project Structure

- `client/` - Frontend pages, styling, and browser game logic
- `server/` - Express + Socket.io backend and game state management

## Run Locally

1. Open a terminal in the project root.
2. Install backend dependencies:

```bash
npm run install:server
```

3. Start the server:

```bash
npm start
```

4. Open your browser at:

```text
http://localhost:3000
```

5. Open multiple tabs/windows (or different devices on the same network if hosted) to test multiplayer gameplay.

## Gameplay Notes

- Each match runs for 6 rounds total.
- At the end of the match, Ordinary shows the winning player or tied winners.
- The room host can start a fresh match in the same room with the Play Again button.
- If a player refreshes or briefly disconnects, Ordinary keeps their seat for 30 seconds and restores the session when possible.
- If the drawer disconnects during an active round, that round ends immediately.
- Host can change round duration (20-180s) and total rounds (3-15) between rounds.
- Host-only setting controls show clear lock/unlock messaging based on game state.

## Deploy Online

### Render

1. Push this project to GitHub.
2. In Render, create a new Web Service from the repository.
3. Render can auto-detect `render.yaml`, or set manually:
	- Build command: `npm run install:server`
	- Start command: `npm start`
4. Deploy and open your Render URL.

Optional one-click deploy from GitHub Actions:
- Create secret `RENDER_DEPLOY_HOOK_URL` in your repository settings.
- Run workflow: Actions -> Deploy Ordinary -> Run workflow -> target `render`.

### Railway

1. Push this project to GitHub.
2. Create a new Railway project from the repository.
3. Railway will use `railway.toml` and run `npm start`.
4. Deploy and use the generated Railway domain.

Optional one-click deploy from GitHub Actions:
- Create secret `RAILWAY_DEPLOY_HOOK_URL` in your repository settings.
- Run workflow: Actions -> Deploy Ordinary -> Run workflow -> target `railway`.

### VPS (Docker)

1. Install Docker on your VPS.
2. Clone the repository on the server.
3. Build and run:

```bash
docker build -t ordinary .
docker run -d --name ordinary -p 3000:3000 ordinary
```

4. Place Nginx/Caddy in front of port 3000 for HTTPS in production.

Sample Nginx HTTPS reverse proxy is available at `deploy/nginx/ordinary.conf`.
Update your domain and certificate paths before enabling it.

## GitHub Actions Deploy

- Workflow file: `.github/workflows/deploy.yml`
- Trigger type: manual (`workflow_dispatch`)
- Targets: `render` or `railway`

Required repository secrets:
- `RENDER_DEPLOY_HOOK_URL`
- `RAILWAY_DEPLOY_HOOK_URL`

## Notes

- Room state is persisted to `server/data/rooms.json` and loaded on restart.
- Active rounds do not resume mid-timer after restart; rooms resume in a safe waiting state.
- For production use, add persistence, authentication, and stronger validation/rate limits.
