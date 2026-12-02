# Shatter Shot — Multiplayer Server

> **Status:** Scaffolded in Phase 1. Full authoritative Colyseus room, crack-damage validation, and team/FFA match loop arrive in **Phase 6**.
>
> Note: The GitHub Pages build runs **offline / Bot Practice mode** with zero server dependency.

## Local Development (Phase 6+)

```bash
cd server
npm install
npm run dev
```

Point the client to your local server in the root `.env`:

```env
VITE_SERVER_URL=ws://localhost:2567
```

## Deploying for Free (Render or Fly.io)

### Option A: Render (Free Web Service)
1. Push this repo to GitHub.
2. In Render, click **New → Web Service** and connect `Singh-malvin/shatter-shot`.
3. Set **Root Directory** to `server`.
4. Set **Build Command** to `npm install && npm run build`.
5. Set **Start Command** to `npm start`.
6. Once live, copy the `wss://<your-service>.onrender.com` URL and set it as the `VITE_SERVER_URL` repository variable in GitHub Actions (or in `.env` locally).

### Option B: Fly.io
1. Install `flyctl` and run `fly launch` inside `/server`.
2. Deploy with `fly deploy`.
3. Set `VITE_SERVER_URL=wss://<your-app>.fly.dev` for the client build.
