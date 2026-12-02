# Shatter Shot

> A fast, cartoonish browser-based multiplayer FPS where every player is a stylized glass bottle with realistic refraction, googly eyes, and little arms — battling across sprawling, realistic European village maps!

**Live Playable Build:** https://singh-malvin.github.io/shatter-shot/

---

## Roadmap & Progress

- [x] **Phase 1:** GitHub repo, Vite + TypeScript + Babylon.js 8 + Havok WASM setup, GitHub Actions Pages CI/CD, first-person movement
- [x] **Phase 2:** Shooting & reloading, crack damage + Cap Shots (+1 bonus crack), 5s/2s crack healing, leaking liquid drips, Havok glass-shard shatter physics (`soda_bottle_shattered.glb`), liquid splash decals, wooden crate respawns, and procedural Web Audio SFX
- [x] **Phase 3:** All 6 bottle characters (`Soda`, `Wine`, `Hot Sauce`, `Milk`, `Perfume`, `Message in a Bottle`) modeled & Draco-exported via live Blender MCP (`29–33 KB` each), distinct first-person weapons, character selector (`1–6` hot-swap), and all 6 special `E` abilities (`Shake Up`, `Uncork`, `Spicy Trail`, `Pasteurize`, `Cloud`, `Radar Note`)
- [x] **Phase 4 (Map 1 — Village Square v2 Realistic PBR Edition):**
  - Expanded **4× larger** (`~280m × 240m`, ~45–55s spawn-to-spawn bottle run) with natural forested hills, fields, and eastern river (zero box walls)
  - Full **Poly Haven CC0 PBR** textures (2K cobblestones, weathered stone, leafy grass; 1K clay roof tiles, roof slates, weathered timber planks, plaster walls, dirt, moss, bark) + `sunflowers_puresky` HDRI sky dome + sunlit distance fog
  - Varied 2–3 storey half-timbered houses (**all 20 village buildings fully enterable** with open doorways, interior tables/barrels, warm hanging jar lanterns & balconies), St. Cork's Church & 27m Bell Tower sniper perch, 3 river bridges, multi-tiered mossy trees, windows, shutters, flower boxes, lamp posts, shop signs, washing lines, fences, ivy, boulders & grass
  - **Realistic glass bottle shaders** (clearcoat reflections + refraction on High), fullscreen loading screen, frozen static matrices, distance LOD prop culling, and **Low / Medium / High** graphics presets
- [ ] **Future Bonus Maps:** **Tavern Hill** *(golden-hour sunset)* and **Harbour Docks** *(lantern-lit night)*
- [x] **Phase 5:** Autonomous village-navigating AI bots (`BotController`), all 3 offline-playable modes (**Bot Practice**, **Free-for-All** first to 25, **4v4 Team Deathmatch: Glass vs Plastic** colour-coded first to 25), live Match Score HUD, hold-`Tab` Scoreboard, and slow-motion final shatter climax
- [x] **Phase 6:** Authoritative Node.js + Socket.IO multiplayer server (`/server` with 20 Hz tick, server-validated ray-vs-bottle body/cap hit detection, crack healing, TDM/FFA rooms & `/health`), smooth remote bottle interpolation (`MultiplayerClient`), in-game **Online Server** connect panel + live ping HUD, and 1-click **Render (`render.yaml`)** & **Fly.io (`server/fly.toml`, `server/Dockerfile`)** free-tier deploy configs
- [x] **Phase 7 (Final Polish & Physics/Visual Pass):**
  - **All 20 village buildings enterable** with non-overlapping clean corners, warm interior ambient + ceiling jar lanterns, and zero shadow acne
  - **Glitch-free jumping & stair climbing:** jump lockout, walkable slope-normal projection, zero idle hill sliding, and `0.45m` doorway/curb step-up assist
  - **Ballistic gravity shots & persistent shatter aftermath:** fired shot balls arc and fall back down with floor bounces; shattered bottles leave colour-matched broken glass shards and glossy liquid puddles on the ground
  - **UI & Audio Polish:** rotating **3D bottle preview** in Character Select, live **Village Square Minimap** (with Radar Note golden sweeps), cobblestone footsteps + glass-clink landing SFX, Master Volume/Mute & Mouse Sensitivity settings, and split Vite production chunks

---

## Controls

| Key | Action |
| --- | --- |
| Click Play | Lock mouse pointer & unlock Web Audio |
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
| `Tab` | Hold to view live Scoreboard (Shatters, Cap Shots, Deaths, Teams) |
| `H` | Self-test taking a crack (inspect HUD cracks, 5s auto-heal & 3s crate respawn) |
| `Esc` | Open Mode Select, Character Select & Low/Medium/High Graphics menu |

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

### Multiplayer Server (Authoritative Node.js + Socket.IO)

```bash
cd server
npm install
npm run dev
```

Verify with `curl http://localhost:2567/health`, then paste `http://localhost:2567` into the in-game **Online Server** bar (or set `VITE_SERVER_URL` / `?server=http://localhost:2567`).

See [`server/README.md`](./server/README.md) and [`render.yaml`](./render.yaml) for 1-click free deployment on **Render** or **Fly.io**.

---

## Asset & Sound Sources (All Original or CC0)

### Original 3D Models (Authored & Draco-Exported via Blender 5.3 MCP)
- `public/assets/models/maps/village_square.glb` (`26.1 MB` Draco-compressed with embedded PBR maps, all 20 enterable buildings & separate `COL_*` collision meshes)
- `public/assets/models/characters/soda_bottle.glb` (`33 KB`), `wine_bottle.glb` (`31 KB`), `hot_sauce_bottle.glb` (`30 KB`), `milk_bottle.glb` (`29 KB`), `perfume_bottle.glb` (`30 KB`), `message_bottle.glb` (`29 KB`)
- `public/assets/models/characters/soda_bottle_shattered.glb` (`22 KB`)

### Poly Haven Textures & HDRI Sky (All **CC0 1.0 Public Domain** — https://polyhaven.com/license)
| Surface / Role | Poly Haven Asset | Resolution | Source URL | License |
| --- | --- | --- | --- | --- |
| Cobblestone Streets & Plaza | Cobblestone Pavement (`cobblestone_pavement`) | 2K diffuse / 1K nor & rough | https://polyhaven.com/a/cobblestone_pavement | CC0 1.0 |
| Weathered Stone Walls, Church & Bridge | Stone Wall (`stone_wall`) | 2K diffuse / 1K nor & rough | https://polyhaven.com/a/stone_wall | CC0 1.0 |
| Terracotta Roof Tiles | Clay Roof Tiles 02 (`clay_roof_tiles_02`) | 1K | https://polyhaven.com/a/clay_roof_tiles_02 | CC0 1.0 |
| Church & Townhouse Slate Roofs | Roof Slates 03 (`roof_slates_03`) | 1K | https://polyhaven.com/a/roof_slates_03 | CC0 1.0 |
| Aged Timber Beams, Carts, Crates & Barrels | Weathered Brown Planks (`weathered_brown_planks`) | 1K | https://polyhaven.com/a/weathered_brown_planks | CC0 1.0 |
| Village Townhouse Plaster Walls | Plastered Wall (`plastered_wall`) | 1K | https://polyhaven.com/a/plastered_wall | CC0 1.0 |
| Meadow Terrain & Hills | Leafy Grass (`leafy_grass`) | 2K diffuse / 1K nor & rough | https://polyhaven.com/a/leafy_grass | CC0 1.0 |
| Forest Alleys & Dirt Paths | Brown Mud Leaves 01 (`brown_mud_leaves_01`) | 1K | https://polyhaven.com/a/brown_mud_leaves_01 | CC0 1.0 |
| Climbing Ivy & Mossy Foliage | Moss Wood (`moss_wood`) | 1K | https://polyhaven.com/a/moss_wood | CC0 1.0 |
| Forest Tree Trunks | Bark Brown 02 (`bark_brown_02`) | 1K | https://polyhaven.com/a/bark_brown_02 | CC0 1.0 |
| Warm Daytime Sky Dome & Blender HDRI | Sunflowers (Pure Sky) (`sunflowers_puresky`) | 2K (`218 KB` web JPG) | https://polyhaven.com/a/sunflowers_puresky | CC0 1.0 |

### Procedural Audio & Dynamic Textures
- **Audio:** 100% original procedural Web Audio API synthesis (`src/effects/SoundFX.ts`).
- **Crack & Splash Overlays:** Original procedural HTML5 Canvas textures (`src/effects/CrackTextureFactory.ts`, `src/effects/ShatterSystem.ts`).

---

## License

MIT — see [LICENSE](./LICENSE).
