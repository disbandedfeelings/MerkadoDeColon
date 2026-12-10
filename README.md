# Merkado de Colon

A single-player 3D night-market food stall sim set on Colon Street, Cebu, seen from a third-person street camera.
You run a *puwesto* (stall): buy ingredients in the Merkado, stock the cooler, set the menu,
place tables, stools and appliances, then keep up with the evening crowd while the auto kitchen cooks.

```
npm install
npm run dev        # http://localhost:5173
npm run build      # type-check + production bundle in dist/
npm test           # vitest, 11 suites
npm run models     # optional: rebuild the 3D model kit with Blender (see below)
npm run sprites    # optional: rebuild the 2D sprite atlas with Blender
```

Stack: Vite + React 18 + TypeScript (strict, `noUncheckedIndexedAccess`) + Zustand + three.js (3D view).

## Controls

| Action | Keyboard / mouse | Touch |
|---|---|---|
| Move (relative to the camera) | WASD or arrow keys | Left virtual joystick |
| Look around (orbit the camera) | Drag with the mouse, or hold Q / R | Drag on the scene |
| Street camera / overhead view | V | — |
| Interact (pick up, serve, buy, stock cooler, sleep) | E (hold E to confront a thief) | E button |
| Customize mode at your Puwesto | B | Gear button |
| Rotate item while placing | R | Rotate button in the panel |
| Undo last placement | Ctrl/Cmd + Z | Undo button |
| Menu panel (from tutorial step 4) | M | Sidebar |
| Toggle ticket rail | Tab | Tickets pill |
| Close panel | Esc | X button |
| Camera distance | Mouse wheel | — |
| Photo mode (3D view): free camera, depth of field, Save PNG | P (WASD fly, Space / Shift up and down, drag to look, Enter save, P or Esc exit) | — |
| Skip the day-start fly-in | Any key or click | Tap |
| Switch 3D / classic 2D view | Settings → 3D view | Same |
| Teleport between districts | Top tabs (Puwesto / Grocery) | Same |

## How a day runs

* A day lasts 6 real minutes: 15:00 to 24:00, 40 s per in-game hour.
* 15:00–18:00 is **Prep** (shop, stock, arrange); 18:00–23:00 is **Service**; 23:00–24:00 is **Closing** (no new customers).
* Rush hours are 19:00–20:00 and 22:00–23:00 (spawn interval halved).
* At 24:00 the Day Summary shows sales, tips, waits, stars and the ₱140 stall fee. Saves happen every 20 s and at day end.

## Architecture

```
src/
  engine/   rng (mulberry32 + labelled sub-streams), loop (fixed 60 Hz, max 5 steps/frame),
            input, camera, pathfinding (binary-heap A*, incremental 200-node budget per
            entity per tick, path cache keyed by collision version, 8x8 cluster corridor pass),
            audio (WebAudio synth only)
  data/     dishes, ingredients, customers, furniture, upgrades, codes, i18n (en / ceb)
  world/    tiles + District model, seeded generators for each district, BFS validation
  sim/      Sim (owns all game state), commands, customer FSM, auto kitchen, counter,
            orders (ticket FSM), economy, spawner, ambient traffic, placement rules
  state/    save (versioned, migrate()), Zustand store (10 Hz snapshot for React)
  render/   three/: the 3D renderer (Renderer3D, street camera, character batch, sky,
            district scene builder, stall layer, kit loader, sign atlas, names); renderer.ts: the classic 2D canvas renderer;
            types.ts: the WorldRenderer interface both implement; groundPaint, particles
  ui/       React HUD, panels and modals; never mutate sim state directly
  tests/    vitest suites
tools/blender/  Blender generators: build_models.py (3D kit .glb), build_sprites.py (2D atlas)
```

* **Simulation is plain TypeScript.** `Sim.update(dt)` runs at a fixed 60 Hz. React reads a snapshot that Zustand publishes 10 times a second. Every mutation goes through `sim.dispatch(command)` (`src/sim/commands.ts`), including UI actions.
* **Determinism.** All randomness in `sim/` and `world/` comes from the seeded `Rng`. `Math.random` is not used there. The same seed gives the same map, stall layout, shop stock and customer stream.
* **Map generation.** Each district retries up to 20 seeds. Every attempt is validated: BFS reachability, an aisle at least 4 tiles wide in the Merkado, and eatery pad/gap/queue rules. A hand-checked fallback layout is used only if all 20 fail; tests check that seeds 0–199 never need it.
* **Customer state machine:** spawned → strolling → queueing → ordering → walking_to_seat → seated_waiting → eating → paying → leaving. Side exits are `ran_away` (patience hit 0) and `thief_fleeing` (3% sneaky customers who skip paying unless you hold E on them).
* **Ticket state machine:** ordered → queued_for_cooking → (blocked_no_stock ⇄) cooking → (held_at_appliance →) on_counter → carried → served, plus cancelled from any active state. Illegal transitions are refused.
* **Auto kitchen.** Each tick: held tickets retry the counter; cooking advances by `dt × tier speed / cookTime`; queued tickets are scheduled urgent-first (patience < 30%), then FIFO; ingredients are consumed on start. A missing ingredient blocks only that ticket and re-checks every second.
* **3D view.** The sim is unchanged: it still works in tiles. The renderer maps tile (x, y) to three.js (x, height, y), one tile = 1 m.
  * **Street camera** (`render/three/camera3p.ts`): third person, about 6.5 m behind you and 14° above the horizontal, looking down the street. Drag (mouse or touch) or Q / R to orbit; the wheel sets the distance (3–16 m). Movement is camera-relative, so W always walks away from the camera. The camera marches a ray through a per-tile height grid (buildings, walls, tent canopies) and pulls in instead of clipping into them.
  * **Overhead view:** Customize mode eases the camera to a high north-up view of your stall, so clicks (raycast onto the ground plane) land on the tile you see. V toggles the same view anywhere.
  * **Street dressing** (`render/three/build.ts`): wooden booths with the stall goods, a glowing signboard per stall with a generated Cebuano name (`BAKANTE` on empty slots), one market parasol per three tent tiles tilted toward the aisle, wires with bulbs plus bunting, parol stars or paper lanterns, and a district banner on poles. Building faces are 1 m × 3 m Blender modules (windows with recesses, shutters, shopfronts, cornices, corner piers) instanced across every face, tinted per building, with lit windows by hash and a shop sign over each street-facing ground floor.
  * **Characters** (`render/three/chars.ts`): everyone (you, passers-by, vendors, customers) has one skinned Blender body (`chr_body`). Its 10-bone skeleton (hips, knees, shoulders, elbows, chest) is skinned on the GPU in an instanced vertex shader, so the whole crowd's bodies are one draw call. Each person carries their joint angles, skin, shirt, trouser and shoe colours, and sleeve and trouser length. Height and build come from the look. A chest bone leans and twists at the waist and carries the arms. Head, hair and hats turn and nod on the neck, the apron rides on the chest, and each of those is a rigid part, one InstancedMesh each. Poses come from hand-keyed clips (`render/three/clips.ts`): a walk cycle with heel strike, knee fold, arm swing, chest counter-twist and hip sway (the pelvis shifts over the standing foot and dips on the swinging side, the chest leaning back against it); an idle that breathes, shifts weight and looks around; sitting; and fan, chop, wave, eat, carry, umbrella, dance and drum. The clips are baked into a frame table at startup. A new action fades in over 0.3 s, and short one-shots play on top when someone sets off (leaning into the first step) or stops (the body carries on, settles back, knees soaking it up). The gait advances by the distance actually walked, with longer steps at speed, so feet don't slide. Vendors and passers-by glance at you as you pass. Without the kit, the old box parts stand in.
  * **Batching:** the static Blender models merge into one solid and one glow mesh per 16-tile band (swaying and rigid pieces together). Facades, glass and characters are instanced, all sign faces share one atlas texture, and all the wires are one line set.
  * **Overlay:** name tags, bubbles and patience rings are drawn on a 2D canvas at projected positions. Passers-by get names from the same Cebuano name list as customers; tags show within 14 m.
* **Lighting (3D).** A sky dome with drifting procedural clouds and a matching exponential haze follow the clock from afternoon through golden dusk to night. By day the sky is physically based: Rayleigh and Mie single scattering, ray-marched into a small lookup table whenever the sun moves (`render/three/sky.ts`). That gives a deep blue zenith, a pale hazy horizon and a reddening sun as it sets. The haze takes the sky's colour at the horizon you're facing, and the hand-tuned palette takes over again at night and under rain cloud. The sun crosses the sky with the clock (high in the south-west at 15:00, setting in the west around 18:10) and draws a disc behind the clouds; after dark the shadows swing to a moon, and stars come out. The same sky is rendered into a prefiltered environment map whenever its light changes (checked every 4 s), which lights and reflects off every surface (indoors a neutral room map does that). Materials are physically based (`MeshStandardMaterial`), with roughness and metalness per face from the kit (see `render/three/pbr.ts`), so steel pots, chrome trims, lacquered jeepneys, ceramic plates, dark window panes and the wet street shine while cloth and plaster stay matte. The ground carries high-resolution surface detail per tile (asphalt, pavers, concrete, wood planks, glazed tile), generated in code at startup (`render/three/groundDetail.ts`); in the rain it darkens, turns glossy and fills puddles that mirror the street and ripple. Lit windows look into a fake room (walls, floor, ceiling lamp, furniture, curtains) worked out per pixel, so they show depth as you walk past (`render/three/windows.ts`). Smoke and steam puffs are shaped by their own drifting noise. Sun and moon shadows are cascaded (three's CSM): three cascades out to 110 m, sharp near the camera and still there at the far end of the street, each snapped to whole texels so edges don't crawl. They use 2048 maps per cascade on High and 1024 below. Every lit material is set up for the cascades automatically. On High, a GTAO ambient-occlusion pass darkens contact areas, the post chain renders with 4× MSAA, and tone mapping is Khronos PBR Neutral. At night, every static light is baked into a glow map on the ground and gets a halo sprite. The 8 lights nearest you become real point lights (grills, headlights and traffic signals included). Bulbs, lanterns and signs are unlit materials that a bloom pass picks up, and embers drift through the air. If frames average over 25 ms, bloom switches off first, then shadows, then the resolution drops to 1×. Turning **Lighting** off in Settings drops bloom and shadows.
* **Lighting (2D).** A multiply layer in the night colour, with static lights baked per 512 px chunk and up to 80 dynamic lights (grills, headlights, traffic signals).
* **Living street (3D).**
  * **Food you can see** (`render/three/food3d.ts`): every dish has its own Blender model. Raw skewers, fish or a wok sit on each working appliance and darken as they cook; plates show up on the pass counter, in your hands when carrying (one between both hands, two one per hand) and on the tables in front of seated customers, who lift a spoon now and then. Empty plates stay behind as leftovers.
  * **Smoke and steam** (`render/three/smoke.ts`): soft particles from grills (heavy, drifting), woks (puffs) and pots (thin steam). They drift with the wind and catch the warm bulb light at night.
  * **Vendors** fan the coals at grill stalls, chop or mind the stall elsewhere, wave at people walking past and blink. People more than 30 m away drop their hair, hats and bags.
  * **Wind** (`render/three/wind.ts`): Blender bakes a `_sway` weight per vertex (parasol tags, parols, lanterns, bunting, hanging puso, laundry, flags). A patched vertex shader moves only those vertices, so rigid geometry costs nothing extra.
  * **Night air:** soft light cones under parasol bulbs and lanterns, a few shop signs and rooftop neons that stutter (one sign per street is properly broken), and moths circling the bright bulbs near you.
  * **Interiors:** the Tindahan has stocked wall shelves, fluorescent tubes, slow ceiling fans, candy jars on the cashier counter and posters; the Balay has a Santo Niño altar, a CRT TV, a banig by the bed and laundry on the balcony.
* **Weather and festival nights** (`sim/weather.ts`): each day's weather comes from the save seed and the day number alone, so nothing new is saved and old saves get the same sky. Days are clear 70%, drizzle 18% or downpour 12%, with the shower starting 1–6.5 hours after opening.
  * Rain thins the crowd (40% fewer passers-by in a downpour) and sends 15% more customers to your covered stall.
  * In 3D you get rain streaks and splashes, a darker sky, denser haze and stronger wind. The street goes wet (darker, with the signs and bulbs mirrored in it) and stays wet a while after. People hurry, and about a third put up umbrellas. A rain bed plays on the street bus.
  * Every 7th day is a **Sinulog night**: "PIT SEÑOR! SINULOG" on the banner, parols on every wire, a seeded firework show from 20:00 to 23:45 (finales at 21:00 and 23:00, a boom you hear from where it bursts) and a parade of dancers, drummers and Santo Niño flag bearers down the aisle from 19:00.
  * No puddle decals yet.
* **Street sound** (`engine/spatial.ts`, `render/soundscape.ts`): up to 12 synthesized voices behind PannerNodes follow the nearest grill sizzles, wok hisses, vendor calls, a videoke bar and jeepney horns, so sounds pan as you walk and turn. The **Street sounds** slider sets their level, and the street swells after dark.
* **Camera and graphics settings:**
  * The street camera trails you slightly (a 0.15 s spring). It has optional head bob, a field of view of 50–75°, look speed and invert-Y.
  * The first street view after a page load opens with a 10 s fly-in (`render/three/intro.ts`), shot as one continuous camera move:
    * It fades up from black on a low dolly gliding down the street toward you, focused on you.
    * It cranes up over the roofs and turns to look along the whole market as a flock of pigeons takes off (`render/three/birds.ts`) and the title card plays.
    * It swoops round and settles into the normal camera behind you.
    * The camera banks into its turns and the lens opens wide for the reveal. Letterbox bars frame it, and the HUD and name tags step aside until it's done.
    * The path is planned from the district's own layout (its long axis and the clear space along it), so it works anywhere. Any key or click skips it.
  * **Graphics** is Auto (adaptive), Low, Medium or High. It sets bloom, shadows, resolution and particle budgets.
  * Buildings more than 35 m from the camera swap their modules for one window-textured facade per face.
  * A night street at 1280×720 on High measures about 93 draw calls, 0.70M triangles and 5–6 ms a frame. It was 1.93M triangles before the facade swap. The ambient-occlusion pass renders the scene a second time (for normals and depth), which roughly doubles draw calls and triangles; on a GTX 1060 a night street at 1024×768 went from 4.9 to 5.2 ms a frame (AO itself costs about 1.4 ms).
  * The worst case, a Sinulog night in a downpour, is about 113 draw calls and 8.5 ms.
* **Save.** localStorage key `merkado_save_v1`, schema `SaveV1` in `src/types.ts`. `migrate()` accepts v0 saves and sanitises every field. Export/import JSON is in Settings.

## Art: Blender kit

All world art is modelled procedurally in Python. Nothing is hand-drawn or downloaded. `tools/blender/build_sprites.py` holds the shared builder and the market models (stall goods, tents, vehicles, props, furniture, appliances) and renders the 2D atlas. `tools/blender/build_models.py` imports it and exports the 3D kit.

### 3D models (`npm run models`)

`build_models.py` writes `public/models/kit.glb`, with one node per model: 166 models, about 78k triangles and 3.2 MB. After Blender exports it, `tools/blender/pack-glb.mjs` quantizes the vertex data (`KHR_mesh_quantization`: int16 positions and box UVs with a per-mesh scale, int8 normals, 8-bit colours, surface values and wind weights). That takes it from 5.5 MB to 3.2 MB with no visible change: positions stay within 0.1 mm. three reads the extension natively, and the game turns it back into floats on load (`dequantize` in `kit.ts`). `npm run models` runs both steps; to pack an existing file by hand, run `node tools/blender/pack-glb.mjs public/models/kit.glb`.

It adds the 13 dish models (`dish_<id>`), plus:
* `dish_empty` and `food_raw_<grill|kawali|kaldero|steamer|chiller>`;
* `puso_hanging`, `umbrella`, `flag_sinulog` and `drum`;
* the `int_*` interior pieces (shelf, candy jars, fluorescent tube, ceiling fan, banig, altar, TV, laundry) and the `chr_blink` eyelids.

Wind weights are exported as the `_SWAY` vertex attribute.

* **Street-level kit:**
  * characters: one skinned body (`chr_body`), whose vertices carry a `_skin` attribute (bone pair, blend weight and clothing region; the skeleton numbers live in `build_models.py` and `SKEL` in `chars.ts`), plus rigid parts (`chr_head`, `chr_hair_0..2`, `chr_hat_fedora/cap/salakot/bandana`, `chr_apron`, `chr_bag`, and the old `chr_torso`/`chr_sleeve`/`chr_hand`/`chr_leg` as a fallback). They are built white for tinting; each rigid part's node sits on its neck or waist pivot;
  * `booth`, `signboard`, `parasol_<orange|red|pink|blue|green|yellow>`, `parol_<gold|red|blue>`, `lantern_red`, `banner_pole`;
  * building modules `bw_wall_plain/heritage/glass`, `bw_glass`, `bw_shopfront`, `bw_shutter`, `bw_cornice`, `bw_corner`, `bw_sign_frame`.
* **Shared models:** the 2D atlas's stall goods, tents, vehicles, props, furniture and appliances, with one model per thing (no facings, walk frames or oblique shear).
* Part colours are baked into vertex colours, so the kit draws with two shared materials. Each face also gets a roughness and metalness, chosen by model and part colour in `surface()` (`build_models.py`), exported in the second UV set as (1 − roughness, metalness). The first UV set is a box projection in metres, ready for tiling textures. Bulbs, coals, lamps, sign faces, parols and lanterns are split into `|glow` meshes, which are drawn unlit and bloom at night.
* Blender −Y (front) becomes +Z in glTF, which is map south. Every model's origin is its ground anchor (or its pivot, for character parts).

**If `kit.glb` is missing, the 3D view still runs** with box stand-ins, and so does the 2D view without the atlas.

### 2D sprites (`npm run sprites`)

1. Every model is built from bmesh primitives (boxes, cylinders, spheres, extruded profiles) with flat per-part colours.
2. The game's oblique 3/4 projection is baked into the geometry (`y += 0.7 × z`), so a straight-down orthographic Workbench render matches the in-game view exactly.
3. Sprites are bbox-trimmed and shelf-packed into 2048 px sheets. One Workbench render runs per sheet (studio light, cavity, outline, 16× AA, transparent background).
4. `public/sprites/atlas.json` maps each key to a frame and an anchor (the model's ground origin). The game draws at 32 px per tile from 64 px-per-tile art.

Current output: 349 sprites, 1 sheet, about 295k triangles, about 10 s headless on Blender 5.3. It includes 24 NPC variants × 3 facings × 3 walk frames, 4 player aprons, 5 tent colours × 2 lengths, 16 stall kinds, 15 appliances and 15 vehicles.

`npm run sprites` finds Blender through `$BLENDER`, the default install folders or `PATH`. While iterating, `npm run sprites -- --only char_ --out <scratch folder>` renders a subset into a separate folder (do not point a subset run at `public/sprites`: it rewrites `atlas.json` with only those keys). **If the atlas is missing, the game still runs**: every key has a canvas-drawn fallback in `src/render/sprites.ts`.

## Balance table

### Dishes

| Dish | Appliance | Cook s | Base ₱ | Ingredients | Unlock lvl |
|---|---|---|---|---|---|
| Sinugba Baboy with Puso | Grill | 12 | 60 | pork, puso, soy-vinegar dip | 1 |
| Ngohiong | Kawali | 11 | 50 | five-spice filling, wrapper, oil | 1 |
| Pungko-pungko Platter | Kawali | 10 | 55 | fritter mix, shrimp, puso, spiced vinegar, oil | 1 |
| Siomai | Steamer | 12 | 55 | siomai, chili garlic | 2 |
| Danggit with Garlic Rice | Kawali | 12 | 80 | dried danggit, rice, egg, garlic | 2 |
| Sikwate | Kaldero | 8 | 40 | tablea, sugar, milk | 2 |
| Buko Juice | Chiller | 6 | 45 | buko, ice | 2 |
| Tuslob Buwa | Kaldero | 14 | 70 | broth mix, puso, onion | 3 |
| Bam-i | Kawali | 15 | 75 | noodles, vegetables, soy sauce | 3 |
| Sinugba Isda | Grill | 16 | 95 | fish, lime, vinegar | 4 |
| Humba | Kaldero | 26 | 110 | pork belly, soy sauce, vinegar, garlic, rice | 5 |
| Balbacua | Kaldero | 30 | 120 | beef, spices, rice | 6 |
| Lechon Cebu Plate | Grill | 24 | 140 | lechon cut, puso, spiced vinegar | 7 |

### Appliance tiers

| Tier | Slots | Speed | Food stays warm | Decay after warm | Price |
|---|---|---|---|---|---|
| Basic | 1 | ×1.0 | 45 s | −5%/s to 50% floor | ₱150 |
| Standard | 2 | ×1.35 | 45 s | −5%/s | ₱600 |
| Deluxe | 3 | ×1.8 | 90 s | −2.5%/s | ₱1,800 |

### Customers

| Rarity | Spawn weight | Needs stars | Spend × | Base patience | Dishes | XP |
|---|---|---|---|---|---|---|
| Classic | 50 | 0 | 1.0 | 60 s | 1 | 10 |
| Common | 30 | 0 | 1.15 | 55 s | 1 | 12 |
| Rare | 12 | 1 | 1.5 | 50 s | 1–2 | 18 |
| Epic | 6 | 2 | 2.2 | 40 s | 2 | 30 |
| Legendary | 2 | 3 | 4.0 | 35 s | 3 | 60 |

* Patience after ordering = base + 1.5 × longest cook time. It drains at half speed while you are away from the Puwesto. The menu price slider (0.8×–1.5×) scales drain by `1 + 0.25 × (mult − 1) / 0.5`.
* Spawn interval = lerp(14 s, 5 s, stars / 5) × U(0.8, 1.2), halved in rush hours, ÷ (1 + 0.1 × signage level). Live customers are capped at ⌊1.5 × seats + 4⌋.

### Economy

| Formula | Value |
|---|---|
| Starting cash | ₱500 (+₱200 tutorial reward) |
| Sale price | round(base × menu mult × spend mult) |
| Tip | sale × 25% × patience left × quality; cold food −20%; Rare ×1.3; Legendary at least 10% |
| Nightly stall fee | ₱140 |
| XP to next level | round(100 × level^1.5) |
| Menu slots | 3 + level |
| Stars (0–5, moves ≤1 per day) | 5 × (0.6 × served rate + 0.4 × (1 − avg wait / 60 s)) − 0.25 × ran away, rounded to ½ |

Upgrades (Puwesto panel, cash plus materials from the Tindahan): counter slots 4→8, appliance pads 6→10, cooler capacity, Area B (₱1,500), Area C (₱3,000), signage ×3.

Codes (the Redeem code button on the HUD, once per save): `LAMI`, `SINUGBA`, `LECHON`, `SEMENTO`, `KAHOY`, `COLON`.

## Assumptions

Where the brief was ambiguous or contradicted itself, these are the choices made:

1. **3D view (three.js) instead of a 2D canvas.** The brief specified a 2D top-down game with react, react-dom and zustand as the only runtime dependencies. The follow-up "I want it 3D" overrides that: three.js is added and the 3D view is the default. A later reference shot asked for a street-level look, so the default camera is third-person (orbit with drag, camera-relative movement), with an overhead view for Customize mode. Stall and shop names on the signs are generated (Cebuano patterns), not copied from the reference. The 2D renderer stays, as a Settings option and as the fallback when WebGL is unavailable. Switching views keeps the running game. The simulation, rules and tests are untouched by the change.
2. **Blender art instead of "zero image files".** The brief asked for procedural canvas art only. The follow-up instruction to "use Blender for map, NPC, stall generation" overrides that. Sprites are generated by a script in this repo (still fully procedural, no third-party assets), and canvas fallbacks keep the game runnable without them. The map *layout* stays in seeded TypeScript, so it is deterministic and unit-tested. Blender renders the kit that the layout places.
3. **Lean-to awnings and a cut-away stall roof.** Seen from above, a full-width canopy would cover each stall's table completely. Tents are therefore lean-to awnings over the two back (vendor) columns, leaving the goods visible. Your own stall shows only its valance and a faint roof tint.
4. **Tab gating.** The Grocery tab unlocks at tutorial step 3 and the Menu at step 4, so the tutorial can send you shopping before the general gating rules would allow it.
5. **Stall categories.** 11 food categories do not fit 4× per side in 30 slots, so each appears about twice per side. Each street side gets 10% empty slots (a tarp pile) and 15% non-food (clothes, shoes, bags, toys, phones).
6. **Areas B and C** sit inside the plot rows (y 5–8 and 20–24) rather than extending the plot. Until bought, they are hatched and blocked.
7. **Puwesto return tab.** A "Puwesto" tab appears whenever you are in another district, so you can always teleport home.
8. **Stocking.** Ingredients bought in the Merkado go to a basket. They reach the cooler (which the kitchen reads) when you press **[E] Stock Cooler** at the cooler.
9. **First evening waits for you.** During tutorial steps 1–4, the clock holds at 17:59, so a new player is never charged the stall fee for a day they could not open. Step 5 adds an "Open now" button that jumps straight to 18:00.
10. **Menu filtering.** Customers only order dishes whose appliance family you have placed. Ordering something that cannot be cooked would just be a guaranteed ran-away.
11. **Mid-day saves** keep the clock, cash, stock, furniture and the running day stats, so the Day Summary stays correct after a reload. Customers currently in the stall are not saved: reloading mid-service starts with an empty dining area.
12. **No staff, co-op or networking.** The auto kitchen replaces all staff logic, as specified.
