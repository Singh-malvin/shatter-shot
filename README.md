# Shatter Shot

> A fast, cartoonish browser-based multiplayer FPS where every player is a glass bottle with googly eyes, little arms, and an explosive temper — set in a cosy, bottle-scale storybook village!

**Live Playable Build:** https://singh-malvin.github.io/shatter-shot/

---

## Roadmap & Progress

- [x] **Phase 1:** GitHub repo, Vite + TypeScript + Babylon.js 8 + Havok WASM setup, GitHub Actions Pages CI/CD, Soda Bottle `.glb`, first-person controller
- [x] **Phase 2:** **Village Square** Draco greybox map (fountain, bell tower, shops, market stalls, east balcony), shooting & reloading, crack damage + cap shots (+1 bonus crack), 5s/2s crack healing, leaking liquid drips, Havok glass-shard shatter physics (`soda_bottle_shattered.glb`), liquid splash decals, wooden crate respawns, and procedural Web Audio glass SFX
- [x] **Phase 3:** All 6 bottle characters (`Soda`, `Wine`, `Hot Sauce`, `Milk`, `Perfume`, `Message in a Bottle`) modeled & Draco-exported via live Blender MCP (`29–33 KB` each), distinct first-person weapons, character selector (`1–6` hot-swap), and all 6 special `E` abilities (`Shake Up`, `Uncork`, `Spicy Trail`, `Pasteurize`, `Cloud`, `Radar Note`)
- [ ] **Phase 4:** Detailed storybook village maps (after greybox approvals):
  1. **Village Square** *(warm daytime)* — central fountain plaza, cork-roofed shops, alleys & bell tower
  2. **Tavern Hill** *(golden-hour sunset)* — hilltop tavern, brewery, underground cellars & vineyard terraces
  3. **Harbour Docks** *(lantern-lit night)* — fishing piers, boats, lighthouse & warehouses
  4. *(Optional bonus)* **Windmill Farm** — barn, windmill & flanking crop rows
- [ ] **Phase 5:** Bot AI practice mode, Free-for-All (first to 25), and Team Deathmatch (Glass vs Plastic)
- [ ] **Phase 6:** Authoritative Colyseus multiplayer server & Render/Fly.io deployment
- [ ] **Phase 7:** Character select menu with 3D previews, minimap, scoreboard, audio polish & 60 FPS tuning

---

## Controls

| Key | Action |
| --- | --- |
| Click Canvas | Lock mouse pointer & unlock Web Audio |
| `W` `A` `S` `D` | Move |
| `Mouse` | Aim / Look |
| `Left Click` | Shoot character weapon (aim for the **Cap** for +1 bonus crack!) |
| `Right Click` | Sniper Zoom (Wine Bottle) |
| `R` | Reload magazine |
| `Space` | Jump |
| `Shift` | Sprint |
| `E` | Character Special Ability (`Shake Up`, `Uncork`, `Spicy Trail`, `Pasteurize`, `Cloud`, `Radar Note`) |
| `1` – `6` | Hot-swap between all 6 bottle characters live |
| `V` | Toggle 1st-Person / 3rd-Person bottle view |
| `H` | Self-test taking a crack (inspect HUD cracks, 5s auto-heal & 3s crate respawn) |
| `Esc` | Release pointer lock |

---

## Damage & Crack Rules

- **Normal body hit:** `+1` crack (`+2` for heavy weapons)
- **Cap shot (neck/cap headshot):** `+1` extra crack + distinct high glass *PING!*
- **Healing:** avoid damage for **5 seconds** to mend **1 crack every 2 seconds**
- **Shatter & Respawn:** reaching the bottle's crack limit shatters it into Havok physics glass shards + a liquid splash decal; a fresh bottle drops in from a spawn crate after **3 seconds**.

---

## Running Locally

### Client (Browser Game — runs offline with no server)

```bash
npm install
npm run dev
```

Open `http://localhost:5173/shatter-shot/` in Chrome.

```bash
npm run build
npm run preview
```

### Multiplayer Server *(Scaffolded — full logic in Phase 6)*

See [`server/README.md`](./server/README.md) for local run and Render / Fly.io deployment instructions.

---

## Asset & Sound Sources

- **3D Models:** Original low-poly stylized `.glb` models authored and exported via Blender 5.3 (`blender/scripts/`) with Draco compression:
  - `public/assets/models/characters/soda_bottle.glb`
  - `public/assets/models/characters/soda_bottle_shattered.glb`
  - `public/assets/models/maps/village_square_greybox.glb`
- **Audio:** 100% original procedural sound synthesis via the Web Audio API (`src/effects/SoundFX.ts`).
- **Textures:** Original procedural canvas crack & liquid splash textures (`src/effects/CrackTextureFactory.ts`, `src/effects/ShatterSystem.ts`).

---

## License

MIT — see [LICENSE](./LICENSE).
