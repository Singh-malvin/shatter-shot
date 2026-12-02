# Shatter Shot

> A fast, cartoonish browser-based multiplayer FPS where every player is a glass bottle with googly eyes, little arms, and an explosive temper.

**Live Playable Build:** https://singh-malvin.github.io/shatter-shot/

---

## Status: Phase 1 — Foundation & First-Person Movement

- [x] GitHub repository, MIT license, Vite + TypeScript + Babylon.js + Havok setup
- [x] Automatic GitHub Pages deployment via GitHub Actions
- [x] Blender MCP greybox arena & test Soda Bottle `.glb` assets
- [x] First-person movement (WASD, mouse look with pointer lock, Space jump, Shift sprint)
- [ ] Phase 2: Shooting, crack damage system, and shatter death effect
- [ ] Phase 3: All 6 bottle characters, stats config, and special abilities
- [ ] Phase 4: 3 competitive Blender MCP maps (Recycling Plant, Bar Shelf, Kitchen Counter)
- [ ] Phase 5: Bot AI practice mode, Free-for-All, and Team Deathmatch (Glass vs Plastic)
- [ ] Phase 6: Authoritative Colyseus multiplayer server & cloud deploy
- [ ] Phase 7: UI polish, procedural audio, and 60 FPS optimization

---

## Controls

| Key | Action |
| --- | --- |
| Click Canvas | Lock mouse pointer to look around |
| `W` `A` `S` `D` | Move |
| `Mouse` | Aim / Look |
| `Space` | Jump |
| `Shift` | Sprint |
| `E` | Character Ability *(Phase 3)* |
| `R` | Reload *(Phase 2)* |
| `Esc` | Release pointer lock |

---

## Running Locally

### Client (Browser Game — works offline with no server)

```bash
npm install
npm run dev
```

Open `http://localhost:5173/shatter-shot/` in Chrome.

To create a production build:

```bash
npm run build
npm run preview
```

### Multiplayer Server *(Scaffolded — full logic in Phase 6)*

See [`server/README.md`](./server/README.md) for local run and free-tier deployment instructions (Render / Fly.io).

Configure the client to connect to a multiplayer server by copying `.env.example` to `.env` and setting:

```env
VITE_SERVER_URL=wss://your-server-host.example.com
```

---

## Project Structure

```text
shatter-shot/
├── .github/workflows/deploy.yml   # CI build & GitHub Pages deployment
├── public/
│   ├── assets/models/             # Optimized .glb models exported from Blender MCP
│   └── wasm/                      # Havok Physics WASM binary
├── src/
│   ├── config/                    # Character stats & network config
│   ├── core/                      # Engine bootstrap, input manager, FPS controller
│   ├── characters/                # Bottle viewmodels & 3D character helpers
│   ├── maps/                      # GLB map loader (visuals, colliders, spawn empties)
│   ├── effects/                   # Cracks, shatter shards, splashes (Phase 2+)
│   ├── networking/                # Multiplayer client wrapper (Phase 6+)
│   └── ui/                        # HUD & menus
└── server/                        # Node.js multiplayer server (Phase 6+)
```

---

## Asset & Sound Sources

All 3D models and textures in this repository are original stylized low-poly assets modeled and exported via Blender MCP specifically for this project. Audio assets (added in Phases 2 & 7) will be original Web Audio API procedural synthesis or verified CC0 royalty-free sources listed here.

---

## License

MIT — see [LICENSE](./LICENSE).
