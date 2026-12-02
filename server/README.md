# Shatter Shot — Authoritative Multiplayer Server

Server-authoritative Node.js + Socket.IO real-time multiplayer backend for **Shatter Shot**.

## Features
- **20 Hz Authoritative Room Tick** (`server/src/MatchRoom.ts`)
- **Server-Authoritative 3D Hit Detection** (ray-vs-cap sphere & ray-vs-body cylinder validation)
- **Authoritative Combat Rules:** fire-rate enforcement, crack limits (`2–4`), Cap Shot `+1` bonus, Hot Sauce close-range heavy drop-off, Milk `3.4m` splash radius & Pasteurize 2-hit shield, 5s/2s crack healing, and 3s spawn-crate respawn
- **Game Modes:** `ffa` (First to 25) and `tdm` (Team Glass vs Team Plastic auto-balanced, First to 25)
- **Health Endpoint:** `GET /health` returns active rooms & player count

---

## Run Locally

```bash
cd server
npm install
npm run dev
```

The server listens on `http://localhost:2567`. Verify with:

```bash
curl http://localhost:2567/health
```

Then connect the browser client in either of two ways:
1. **In-Game Menu:** Open the **Online Multiplayer** bar on the Start/Pause screen, enter `http://localhost:2567`, pick your bottle & mode (`FFA` or `TDM`), and click **Connect Online**.
2. **Environment Variable / URL Query:**
   - Set `VITE_SERVER_URL=http://localhost:2567` in the root `.env` (or GitHub Actions repository variable), **or**
   - Append `?server=http://localhost:2567` to the live GitHub Pages URL.

---

## Free Cloud Deployment

### Option A: Render (1-Click Free Tier via `render.yaml`)
1. Go to https://dashboard.render.com → **New → Blueprint** and select `Singh-malvin/shatter-shot`.
2. Render automatically reads the root [`render.yaml`](../render.yaml), builds `/server`, and exposes `https://shatter-shot-server.onrender.com`.
3. Copy that URL into your GitHub repository **Settings → Secrets and variables → Actions → Variables** as `VITE_SERVER_URL=https://shatter-shot-server.onrender.com` (or paste it directly in the in-game Online Multiplayer box!).

### Option B: Fly.io
1. Install `flyctl` and sign in (`fly auth login`).
2. From the `/server` directory:
   ```bash
   fly launch --no-deploy
   fly deploy
   ```
3. Set `VITE_SERVER_URL=https://<your-app>.fly.dev` for the GitHub Pages client or paste it into the in-game Online Multiplayer box.

> **Security Note:** Never commit secrets or tokens. Use `CORS_ORIGIN` and `PORT` environment variables on your host.
