# Merkado de Colon: 100 recommendations for more realistic, detailed graphics

Written 2026-12-09, from a read of the 3D renderer (`src/render/three/*`), the Blender kit generators (`tools/blender/*`), and screenshots of the running game (the Puwesto by day, the Merkado at 16:48 and at 20:30).

## Where the look stands today

The game looks clean, readable and stylized. Its night scene already has good bones: bloom, light halos, warm point lights, smoke, wet-street mirroring and wind sway. These are the main things that hold it back from looking realistic:

| What limits realism | Where |
|---|---|
| Everything is **`MeshLambertMaterial` with flat per-face vertex colours**: no texture, no specular, no roughness, no metal, no reflections. Steel, plastic, wood, cloth and skin all look like the same matte clay. | `kit.ts:15-19`, `build_models.py` |
| **The kit has no UVs** (`export_texcoords=False`), so the models can't take textures even if you add some. | `build_models.py:949` |
| **No image-based lighting.** The only ambient term is a `HemisphereLight`, so there are no environment reflections and no ambient occlusion; objects look like they float. | `Renderer3D.ts:143` |
| **Anti-aliasing is lost when bloom is on.** `antialias: true` only applies to the default framebuffer. The `EffectComposer` renders into non-multisampled targets, so on High with Lighting on, edges alias. | `Renderer3D.ts:223, 232, 764` |
| The **ground is a canvas painting at ≤32 px/m** with flat fills, which looks blurry and plasticky at a 1.55 m eye height. | `build.ts:677-703`, `groundPaint.ts` |
| **Characters are 14 rigid boxes.** They have no skinning, painted box eyes, and every person has the same silhouette. | `chars.ts`, `build_models.py:105-195` |
| **The sky has no sun disc, no stars and no moon.** The sun's direction is fixed relative to the player and doesn't match the sky's glow vector. | `sky.ts:75`, `Renderer3D.ts:583` |
| **Lines and particles are 1 px or point sprites.** Wires and rain are `LineSegments`, and smoke uses `gl_PointSize`, which is capped by the GPU and clips hard into geometry. | `build.ts:966`, `weather3d.ts`, `smoke.ts` |

### Licence note on assets

The README says *"All world art is modelled procedurally in Python. Nothing is hand-drawn or downloaded."* Many items below suggest CC0 downloads. Each one also gives a **procedural route** where there is one, so you can keep that rule if you want to. Every source listed is CC0 (public domain) unless marked otherwise:

| Source | What | Licence |
|---|---|---|
| **Poly Haven** (polyhaven.com) | HDRIs, PBR textures, scanned models | CC0 |
| **ambientCG** (ambientcg.com) | PBR material sets (Color/Normal/Roughness/AO/Displacement) | CC0 |
| **Blender Studio "Human Base Meshes"** (Blender asset bundle) | Clean human base meshes | CC0 |
| **MakeHuman** (makehumancommunity.org) | Parametric realistic humans; exported models are CC0 | CC0 exports |
| **Mixamo** (mixamo.com) | Auto-rig + walk/idle/sit/carry/wave animations | Free with an Adobe ID, royalty-free in games, not redistributable as raw files |
| **Quaternius / Kenney** | Low-poly characters and props (stylized, useful for blockouts) | CC0 |
| **Sketchfab** (filter: Downloadable) | Jeepneys, tricycles, Filipino props | **Per model**: check CC-BY (needs credit) vs CC0 |
| **Google Fonts** | Sign lettering (e.g. Anton, Bebas Neue, Bangers, Permanent Marker) | OFL / Apache 2.0 |
| **three.js addons** (`three/examples/jsm/...`) | Passes, loaders, objects named below | MIT (already a dependency) |

Tags on each item: **[Code]** TypeScript/three.js change · **[Blender]** change to `tools/blender/*` · **[Asset]** download. Effort: S (hours) · M (a day or two) · L (a week+). Perf: how much GPU it costs.

---

## Top 12: do these first (the biggest jump in realism for the work)

> **Status (2026-12-09):** first wave done: #1 (MSAA under post), #13 (sky-based IBL, generated from the game's own sky, no download), #14 + #15 (clock-driven sun shared by the light and the sky, with a sun disc), #26 in part (stars and a moon), #35 + #36 (UVs and per-face roughness/metalness exported from Blender, physical materials), #3 (GTAO), #5 (Khronos PBR Neutral; AgX was tried and greyed the cream signs), #44 in part (reflective dark window panes) and wet-street gloss. #2 was already true: the composer targets were half float.
>
> **Second wave (2026-12-09):** #47 (per-tile street surfaces: asphalt, pavers, concrete, wood planks and glazed tile, generated in code at 128 texels per metre with roughness and normal detail), #48 (puddles that spread as the street soaks, mirror the street and ripple in the rain), #58 (interior-mapped lit windows: each shows a room with walls, floor, ceiling lamp, furniture and curtains), #90 in part (wispy noise-shaped smoke and steam; AO no longer prints outlines through smoke) and #16 in part (shadow box centred ahead of the camera, 4096 on High, texel-snapped so edges don't crawl; true cascades still to do).
>
> **Third wave (2026-12-10):** #46 (kit quantized with KHR_mesh_quantization, 5.5 MB -> 3.2 MB, no decoder or new dependency; meshopt/Draco would go further but need a decoder), #16 (true cascaded shadows: three cascades to 110 m via three's CSM, chained after each material's own shader patches), #25 (physically based sky: Rayleigh + Mie single scattering in a lookup table refreshed as the sun moves, driving the dome, the haze colour and the sun disc colour; the palette still owns night and rain). The environment map now refreshes only when the sky's light changes. Still open from the top 12: #77 rigged characters.
>
> **Characters (2026-12-10):** #77, the skinned half. One low-poly body (`chr_body`, about 1.2k triangles) replaces the torso, sleeve, hand and leg boxes. It is built in Blender with per-vertex skin weights over a 9-bone skeleton (hips, knees, shoulders, elbows) and skinned on the GPU by an instanced vertex shader, so the whole crowd's bodies are still one draw call. Each instance carries its joint angles, skin, shirt, trouser and shoe colours, and sleeve and trouser length. It also carries a height and build from its look, which covers part of #79. Every action now has elbow and knee bends, and props stay in the hand. The skeleton lives in code and in the Blender script, not as a glTF armature, and the poses are still procedural. Head, hair, hats, apron and bag stay rigid parts.
>
> **Characters, second pass (2026-12-10):** the rest of #77 and most of #83.
> - **Motion clips:** walk, idle, sit, fan, chop, wave, eat, carry, umbrella, dance and drum are hand-keyed (`render/three/clips.ts`). They are baked at startup into a table of 48 frames per loop: 11 clips × 13 channels, about 27 KB, the same data a vertex-animation texture would hold. Each character samples the table every frame.
> - **Upper body:** the skeleton gains a chest bone (lean and twist at the waist, carrying the arms) and a neck. The head, hair and hats turn and nod on the neck, and the apron rides on the chest.
> - **Walk:** an eight-key gait cycle with heel strike, knee fold after toe-off, arm swing, chest counter-twist and bounce. The idle breathes, shifts weight and looks around.
> - **Blending:** a new action fades in over 0.3 s. Walking and standing blend by how fast someone moves.
> - **No foot sliding (#83):** the gait advances by distance covered, and step length grows with speed.
> - **Glances:** vendors and passers-by turn their heads toward you when you're near.
> - **CPU, not GPU:** the table is sampled on the CPU and sent as per-instance joint angles, so props can find the hands. A real GPU texture lookup only pays off at thousands of characters; at 300 it would save well under a millisecond.
> - **Cost:** about 5 µs per character on the CPU (1.2 ms for 300), and about 0.3 ms on the GPU for 28 bodies.
> - **Since then:** start and stop one-shots (layered on the pose when someone sets off or stops) and hip sway (pelvis shift and roll, with the chest rolling back against it) are in, which completes #83.
>
> **Intro (2026-12-10):** the day-start fly-in is now a 10 s single take, planned from the district's layout:
> - a low dolly down the street, with shallow depth of field on you;
> - a crane over the roofs looking back along the market as a flock of pigeons takes off (new instanced `birds.ts`) and the title card plays;
> - a swoop that lands on the follow camera.
>
> It adds banking, lens changes, letterbox bars and a fade from black. The HUD and name tags hide while it plays.

1. **#1** Restore MSAA under post-processing (S, free-ish)
2. **#13** Image-based lighting with an HDRI (S)
3. **#35** Move the kit to `MeshStandardMaterial` (M)
4. **#36** Export UVs from Blender (S)
5. **#3** Ambient occlusion pass (S–M)
6. **#47** Tiled PBR street surface (M)
7. **#16** Cascaded shadows (M)
8. **#25** Physical sky with a moving sun and a night sky (M)
9. **#5** Switch tone mapping to AgX or Neutral, plus a colour-grade LUT (S)
10. **#77** Skinned, rigged characters (L)
11. **#58** Interior-mapped windows (M)
12. **#90** Soft, textured smoke particles (M)

---

## A. Render pipeline and post-processing (1–12)

1. **Restore anti-aliasing when the composer runs.** [Code] S. With bloom on, `composer.render()` draws into plain render targets, so the `antialias: true` flag does nothing. Pass `new THREE.WebGLRenderTarget(w, h, { samples: 4, type: THREE.HalfFloatType })` to `new EffectComposer(gl, rt)` in `Renderer3D.ts:232`, or add `SMAAPass` before `OutputPass`. This is the single cheapest visible upgrade.
   *Asset:* `three/examples/jsm/postprocessing/SMAAPass.js`.
2. **Use a half-float HDR pipeline end to end.** [Code] S. Keep the composer targets in `HalfFloatType` so bulbs, coals and signs can carry values far above 1.0. Bloom then picks up true highlights instead of everything near white, and the `bloom.threshold = 1.0` hack (`Renderer3D.ts:618`) becomes physically meaningful.
3. **Ambient occlusion.** [Code] S–M, perf medium. Add `GTAOPass` (three addon) or the **N8AO** npm package (`n8ao`) after the `RenderPass`. Contact darkening under stalls, between booth slats, at wall bases and under tables is the most "real" cue the scene lacks right now.
   *Asset:* `three/examples/jsm/postprocessing/GTAOPass.js` or `npm i n8ao`.
4. **Colour grading LUT.** [Code] S. Add `LUTPass` with a `.cube` LUT for warm sodium nights and hazy tropical afternoons. You can author one in Blender, DaVinci Resolve (free) or Photoshop from a screenshot.
   *Asset:* `LUTCubeLoader` + `LUTPass` (three addons); Resolve's built-in film-look LUTs as a starting point.
5. **Switch tone mapping to AgX or Khronos Neutral.** [Code] S. ACES (`Renderer3D.ts:226`) shifts saturated reds and yellows (parasols, jeepneys) towards orange and crushes them. `THREE.AgXToneMapping` keeps saturated signage and skin more natural; `THREE.NeutralToneMapping` keeps the albedo truest. Re-tune exposure after switching.
6. **Bloom that respects distance.** [Code] S. Bloom is currently one global strength. Lower it for distant halos (they already read as points) and raise it slightly for near bulbs, or swap to pmndrs `postprocessing` `SelectiveBloomEffect` so only real emitters glow.
   *Asset:* `npm i postprocessing` (MIT).
7. **Subtle film grain and chromatic aberration.** [Code] S. A very low-strength grain (about 2%) hides banding in the night gradients and fog. Add a 0.5 px chromatic aberration at the frame edges only. Both are cheap `ShaderPass`es.
8. **Vignette.** [Code] S. A soft vignette (`VignetteShader` via `ShaderPass`) pulls the eye to the player and makes night shots look photographed.
9. **Screen-space reflections for the wet street.** [Code] M, perf high (High preset only). Replace or augment the mirrored-geometry trick (`build.ts:1130-1151`) with `SSRPass` or the pmndrs SSR. Then *everything* reflects (characters, jeepneys, stall lights), not just signs and bulbs.
10. **Dynamic resolution instead of fixed tier drops.** [Code] M. The quality ladder (`watchPerformance`) jumps straight to "no bloom". Scale `setPixelRatio` between 0.75 and 1.5 continuously first, so high-end effects survive on mid GPUs.
11. **Temporal anti-aliasing for photo mode.** [Code] S. `TAARenderPass` (three addon) accumulates jittered frames while the camera is still. That gives offline-quality edges in Photo mode for free.
12. **Motion blur on the camera only.** [Code] M. A per-pixel velocity buffer is heavy. A cheap camera-rotation blur while orbiting fast, or during the fly-in crane shot, sells speed and smoothness.

## B. Lighting and shadows (13–24)

13. **Image-based lighting.** [Code] [Asset] S. Load an HDRI through `PMREMGenerator` and set `scene.environment`. Blend between two or three by time of day (afternoon / golden hour / night city). Metal, glass, plastic and wet surfaces only look real when they reflect something.
    *Asset:* Poly Haven → HDRIs → *Outdoor › Urban*; pick an afternoon street, a sunset street and a night street. Load with `HDRLoader` (named `RGBELoader` in older three). *Procedural route:* render the game's own sky dome into a `CubeCamera` once per in-game hour.
14. **Sync the sun with the sky.** [Code] S. The light sits at `(px-16, 26-12·dusk, py-20)` (`Renderer3D.ts:583`) while the sky's glow uses a fixed `uSun = (-0.5, 0.15, -0.8)` (`sky.ts:75`). Compute one sun vector from the clock (azimuth west for Cebu's afternoon) and feed it to both, so shadows point away from the bright part of the sky.
15. **Long golden-hour shadows.** [Code] S. Drive the sun's elevation from the hour (about 40° at 15:00, about 3° at 18:00) instead of the current small `dusk` dip. Long raking shadows across the street at 17:30 are a strong realism cue.
16. **Cascaded shadow maps.** [Code] M. One 2048² map covering 44 m (`Renderer3D.ts:244-249`) is about 2 cm/texel near and very blurry for the stalls at your feet. Use `CSM` (three addon, 3 cascades) for crisp near shadows and soft far ones.
    *Asset:* `three/examples/jsm/csm/CSM.js`.
17. **Shadows from the main market lights.** [Code] M, perf medium. Give 1–2 of the nearest point lights `castShadow` with a 512² cube map, tightly near/far bounded. Under-canopy shadows from the bulb strings are what make night markets look like photographs.
18. **Area lights for signboards and fluorescent tubes.** [Code] M. Glowing stall boards and the Tindahan tubes light nothing today. A `RectAreaLight` (with `RectAreaLightUniformsLib`) on the nearest few casts the soft rectangular wash real signs throw onto vendors and goods.
19. **Light colour realism.** [Code] S. Real Colon Street mixes warm incandescent (about 2700 K), cold LED white (about 6000 K), sodium orange street lamps and green-tinted fluorescents. Assign light colours by source kind in `world/tiles.ts` lights, not one warm `#FFC66B` for every pool light.
20. **Physically based light falloff.** [Code] S. Set point light `decay = 2` and real intensities in candela (with `renderer.useLegacyLights` gone, three is physical by default) instead of `decay 1.4` and hand-scaled intensity. Pools of light gain a realistic hot core and fast falloff.
21. **Baked ambient occlusion in vertex colours.** [Blender] M, perf free. In `build_models.py`, bake Cycles AO into a second colour attribute (or multiply it into `Color`) before export. Every crevice in booths, parasols, appliances and food gets free contact shading, with no runtime cost.
22. **Baked light maps for static props.** [Blender] L. Bake the warm bulb light onto the booth and tent geometry for the night state (second UV set, lightmap texture) and blend by `lightsOn`. That costs nothing at runtime and looks like global illumination.
23. **Bounce light from coloured canopies.** [Code] S. Under a red parasol everything should pick up red. Add a dim, wide, non-shadow `PointLight` or a tinted hemisphere term per nearest canopy colour.
24. **Light probes for characters.** [Code] M. Bake a grid of `LightProbe`s (`LightProbeGenerator.fromCubeRenderTarget`) along the street, so people walking under a red tent or past a blue LED screen pick up that colour.

## C. Sky, atmosphere and time of day (25–33)

25. **Physical sky.** [Code] M. Replace or blend the gradient dome with three's `Sky` object (Preetham model; `turbidity`, `rayleigh`, `mieCoefficient`, `sunPosition`). It gives a correct sunset hue and horizon brightening, and it drives #14.
    *Asset:* `three/examples/jsm/objects/Sky.js`.
26. **Stars, moon and city sky-glow at night.** [Code] S. The night sky is a flat gradient. Add a star field (a hashed point layer in the sky shader, dimmed by `uCover`), a moon disc with a glow, and an orange light-pollution band at the horizon. Cebu city glow is very visible.
    *Asset:* Poly Haven "night sky" HDRIs, or a procedural star hash in `sky.ts`.
27. **Volumetric clouds.** [Code] M. Upgrade the 2D fbm clouds (`sky.ts:49-56`) to ray-marched slab clouds (8–16 steps) lit by the sun vector. Big cumulus towers are typical of Cebu afternoons.
28. **Height fog.** [Code] S. Exponential fog is uniform in height. A custom fog chunk that thickens near the ground (fading with height) gives the hazy, humid, smoky night-market air and lets rooftop neons punch through.
29. **God rays through smoke and haze.** [Code] M. Grill smoke plus bulbs is the money shot. Add a screen-space radial light-scattering pass for the brightest 1–2 bright sources near the camera, or real volumetric cones (see #95).
30. **Sun disc and lens flare.** [Code] S. A visible sun disc in the sky shader, plus three's `Lensflare` on the sun light at golden hour.
    *Asset:* `three/examples/jsm/objects/Lensflare.js`; flare sprites can be generated in canvas.
31. **Overcast that really greys the light.** [Code] S. On rain days, lerp the environment map to an overcast HDRI and drop sun intensity further. Shadows should almost disappear under a downpour.
    *Asset:* Poly Haven → HDRIs → *Overcast* category.
32. **Blue hour.** [Code] S. Between about 18:15 and 18:45 the sky should go deep saturated blue while the market lights are already on. That is the most photogenic moment, and it's currently a short lerp from dusk to night. Add a dedicated `BLUE_HOUR` palette to `sky.ts`.
33. **Distant city skyline.** [Code] [Blender] M. The ground beyond the map is a flat plane (`build.ts:712`). Ring the district with low-poly skyline silhouettes at 80–150 m: high-rises, church domes and power poles, with lit windows at night.
    *Procedural route:* extrude random rectangles in Blender and use the existing far-facade texture.

## D. Materials and textures (34–46)

34. **Material audit table.** [Code] S. Define a small material library keyed by palette colour (wood, steel, plastic, fabric, ceramic, glass, paint, skin, food) with roughness and metalness, so the Blender colour → material mapping stays declarative.
35. **Move the kit from Lambert to `MeshStandardMaterial`.** [Code] M. `kit.solid` / `kit.glow` are Lambert (`kit.ts:15-19`). Switch the solid ones to `MeshStandardMaterial` and drive roughness and metalness per vertex: export a second vertex attribute (e.g. `_rm`), then patch it in with `onBeforeCompile`, as you already do for sway. That keeps the two-material, merged-draw-call design.
36. **Export UVs from Blender.** [Blender] S. Set `export_texcoords=True` (`build_models.py:949`) and add `bmesh.ops` box-projection UVs (or `bpy.ops.uv.cube_project`) per primitive. Nothing can be textured until this is done.
37. **Trim sheet plus texture atlas.** [Blender] [Asset] M. Build one 2048² trim sheet (wood planks, painted metal, corrugated sheet, tarp, plastic, ceramic, cloth) and UV every kit primitive onto it. It's one texture set for the whole kit, so you keep your low draw-call count.
    *Asset:* ambientCG families `Wood`, `Planks`, `Metal`, `CorrugatedSteel`, `Fabric`, `Plastic`, `PaintedPlaster`, `Rust`.
38. **Fabric with sheen for canopies, tarps and parasols.** [Code] S. `MeshPhysicalMaterial` with `sheen` and a weave normal map makes the tents read as cloth instead of painted cardboard, and back-lit at night they glow (see #72).
    *Asset:* ambientCG `Fabric` family.
39. **Car paint.** [Code] S. Give jeepneys and sedans `MeshPhysicalMaterial` with `clearcoat: 1`, low roughness and the HDRI. Chrome trims get `metalness: 1, roughness: 0.15`. Jeepneys are mostly chrome and lacquer, so they will transform.
40. **Stainless steel.** [Code] S. Counters (`counter_steel`), steamers, kaldero pots and grills need `metalness: 1` with a brushed-metal roughness map. They are the stall's most realistic-looking objects when done well.
    *Asset:* ambientCG `Metal` family (brushed variants).
41. **Wood grain everywhere wooden.** [Asset] S. Booth posts, benches, tables and signboards with a wood albedo, normal and roughness map.
    *Asset:* ambientCG `Wood` / `WoodFloor` / `Planks`; Poly Haven textures with the *wood* tag. *Procedural route:* Blender's Wave + Noise texture baked to the trim sheet.
42. **Weathering and grime masks.** [Blender] M. Bake curvature and AO, then blend edge wear (lighter worn paint on edges), dirt in cavities and rust streaks below metal joints. Nothing in a 50-year-old Cebu street is clean.
    *Procedural route:* this repo's `blender-texturing` skill covers smart-material layers from curvature/AO masks.
43. **Detail normal maps.** [Code] S. A small tiling micro-normal (concrete pores, fabric weave, wood grain) on top of each material, faded out with distance, adds close-up detail at near-zero cost.
44. **Glass that refracts and reflects.** [Code] S. Shop windows (`glassLit` / `glassDark`) are flat colour quads. Give dark panes a reflective `MeshStandardMaterial` (metalness 0, roughness 0.05, env map) so they mirror the street. Bottles and candy jars get `transmission`.
45. **Plastic monobloc and tarp tones.** [Code] S. Plastic should have low roughness (0.35) with a subtle subsurface warmth. The red/white monobloc chairs and blue tarps are iconic, and their specular highlight is what reads as "plastic".
46. **Compressed textures.** [Code] S. Ship all new textures as KTX2 (Basis UASTC for normals, ETC1S for albedo) through `KTX2Loader`, and compress `kit.glb` with meshopt. More detail then costs little download and VRAM.
    *Asset:* `@gltf-transform/cli` (MIT): `gltf-transform optimize kit.glb out.glb --texture-compress ktx2`.

## E. Ground and streets (47–55)

47. **Tiled PBR street surface.** [Code] [Asset] M. Keep the baked canvas (`build.ts:677`) only as a low-res tint and mask, and layer high-res tiling materials on top per tile type: worn asphalt, concrete pavers, tent-floor concrete and tile. A small splat shader picks the material by an index texture.
    *Asset:* ambientCG `Asphalt`, `PavingStones`, `Concrete`, `Tiles` families; Poly Haven textures tagged *asphalt* and *cobblestone*.
48. **Puddles (the README says "No puddle decals yet").** [Code] M. A world-space noise mask that darkens albedo, drops roughness to about 0.02 and flattens normals where water pools. It grows with `this.wet` and shrinks as the street dries. With IBL and SSR you get real reflections in puddles.
49. **Raindrop ripples.** [Code] S. An animated ripple normal map (procedural rings in the shader, as in the `blender-weather-fx` approach) on puddles while it rains.
50. **Ground decals.** [Code] [Asset] M. Use `DecalGeometry` for oil stains under grills, chewing gum, cracks, manhole covers, drain grates, painted parking numbers, cigarette butts and spilled-sauce stains near eateries.
    *Asset:* `three/examples/jsm/geometries/DecalGeometry.js`; stains generated in canvas or Blender. ambientCG also has some decal-style sets.
51. **Real curbs with height.** [Code] S. `Tile.CURB` is painted flat. Extrude an actual 15 cm curb with a chamfer and a gutter. A ground that changes height is a huge realism cue at street-camera height.
52. **Road markings with wear.** [Code] S. Crosswalks and yellow lines are crisp canvas rectangles. Add noise-eroded edges and tyre-darkening in the driving lanes.
53. **Litter and debris.** [Blender] S. Scatter instanced plastic bags, banana-leaf scraps, bamboo skewers, styro cups, cardboard flats and coconut husks near stalls (seeded by the existing `hash2`).
54. **Ground-contact shadows for dynamic objects.** [Code] S. Characters and moving vehicles get a soft blob shadow decal under them even when the sun shadow is off (Low preset) or too blurry. It anchors everyone to the ground.
55. **Higher ground texture density near the camera.** [Code] S. If you keep the canvas approach, raise `S` past 32 px/m for the Puwesto district (it's small), and set `anisotropy` to `gl.capabilities.getMaxAnisotropy()` instead of 8.

## F. Buildings and architecture (56–66)

56. **Facade material breakup.** [Code] S. Every module of a building has the same tint (`facade` instance colour). Add per-instance hue, value and dirt jitter, plus a vertical grime gradient (darker at the base, streaks under the windows).
57. **Realistic Cebu building types.** [Blender] M. Add modules for capiz-shell sliding windows, ventanillas with wooden grilles (heritage style), wrought-iron balcony rails, concrete hollow-block walls, exposed rebar on unfinished top floors and painted galvanized roofs. These are what make it read as Colon Street and not a generic city.
58. **Interior-mapped windows.** [Code] M. Lit windows are flat colour panes. An interior-mapping shader (fake room box per window: walls, floor, ceiling, back-wall photo) gives parallax rooms with curtains and a ceiling light. It's one of the highest-impact facade upgrades and costs one shader.
    *Asset:* room atlas generated in canvas, or rendered from Blender boxes.
59. **Curtains, blinds and silhouettes.** [Code] S. A per-window random layer in the far and near facade: half-drawn curtains, blinds, a TV's blue flicker, the occasional moving silhouette.
60. **Rooftop clutter with real models.** [Blender] S. Replace the grey boxes (`build.ts:590`) with water tanks on steel stands, satellite dishes, laundry lines, potted plants, rusted corrugated sheds and TV antennas.
61. **The overhead power-line jungle.** [Code] [Blender] M. Philippine streets have dense sagging cable bundles. Add thick catenary cable bundles between buildings and poles (tube geometry, 3–12 cables each), transformer cans and street-light arms. See #62 for rendering them.
62. **Wires as geometry, not 1 px lines.** [Code] S. `LineBasicMaterial` is always 1 px (`build.ts:966`), so wires vanish up close and alias far away. Use `TubeGeometry` (2 cm radius, 4 sides) merged into one mesh, or `LineSegments2` / `LineMaterial` with `worldUnits: true`.
63. **Better far-facade LOD.** [Code] S. Far facades use a 128×192 canvas (`build.ts:216`). Render the real near-module facade once to a texture per building style (an impostor bake) so the swap at 35 m is invisible.
64. **Window AC units and grilles.** [Blender] S. AC units are white boxes (`build.ts:568`). Model a split-AC outdoor unit with a fan grille, a drip stain below and a bracket, plus burglar bars over the ground-floor windows.
65. **Storefront interiors.** [Code] [Blender] M. The shopfront glass is a lit colour panel. Place a shallow interior (shelves, a counter, a person) behind the glass, or use interior mapping (#58), so open shops look open.
66. **Hand-painted and LED signage variety.** [Code] [Asset] S. Shop signs all use Baloo 2 on a flat colour. Mix 4–5 fonts (bold condensed for tarpaulin prints, brush-script for hand-painted, pixel LED for scrolling), add rust bleed, faded tarpaulin wrinkles (normal map), and backlit lightbox signs with visible tube banding.
    *Asset:* Google Fonts: Anton, Bebas Neue, Bangers, Permanent Marker (OFL/Apache). For crisp text at any distance, use `troika-three-text` (MIT; SDF text).

## G. Stalls, props and market dressing (67–76)

67. **Smoother silhouettes.** [Blender] S. Raise cylinder `segs` (many are 4–8: `build_models.py:154-156, 254, 264, 291-294`) to 12–24 near the camera and bevel more edges. Most of the "toy" look comes from 8-sided pots, poles and plates.
68. **Subdivided, sagging canopies.** [Blender] M. Model tent canopies and tarps as subdivided cloth draped over the frame (a Blender cloth sim with pin groups, or a simple catenary sag per panel), with ropes and ties. Flat planes read as cardboard.
    *Procedural route:* the `blender-simulation` skill covers headless cloth baking.
69. **Corrugated metal and tarpaulin walls.** [Blender] [Asset] S. Booth backs and sides as corrugated galvanized sheet (a real sine profile, or a normal map) and printed tarpaulins with brand-like graphics (invented brands, not real ones).
70. **Stall goods in real abundance.** [Blender] M. Stall goods are a few primitives. Real Colon stalls are piled high: heaps of mangoes, bundled kangkong, hanging dried fish, stacked eggs and rows of soft drinks. Build them with Geometry Nodes scatter in Blender (fruit-pile instancing on a mound), baked to merged meshes.
    *Asset:* Poly Haven → Models → *food* (scanned fruit and veg) for reference or direct use.
71. **Plastic crates, baskets and bilao.** [Blender] S. Stacks of coloured plastic crates, woven bamboo baskets and round bilao trays (woven texture) under every stall.
72. **Translucent canopy glow.** [Code] S. At night, canopies lit from below should glow through. Add a back-light term (wrap lighting / `MeshPhysicalMaterial` `transmission` with `thickness`) tinted by the canopy colour. Red and blue tent glow is the signature night-market look.
73. **Bulb details.** [Code] [Blender] S. Bulbs are 8×6 spheres (`build.ts:980`). Use a proper bulb model (glass envelope plus a visible filament core), a socket and a short cord, and add a filament-shaped emissive core that bloom turns into a starburst.
74. **Vehicles with detail.** [Blender] [Asset] L. Jeepneys are the most recognizable object. Give them chrome horses on the hood, side panel art, a stainless body with rivets, lettered route boards, mudflaps, window openings with passengers, and rotating wheels.
    *Asset:* Sketchfab, search "jeepney" (Downloadable; check each licence; many are CC-BY and need a credit line). *Procedural route:* extend `build_sprites.py`'s vehicle builder with bevels, UVs and a chrome material.
75. **Tricycles and habal-habal.** [Blender] M. Add the motorcycle-with-sidecar tricycle, which dominates Cebu side streets, plus parked motorbikes with helmets on the mirrors.
76. **Cables, hoses and gas tanks at stalls.** [Blender] S. LPG tanks with rubber hoses to the burners, extension cords taped to poles, a bucket of water and a rag. Small mess that sells "working kitchen".

## H. Characters and animation (77–88)

77. **Skinned, rigged characters.** [Blender] [Asset] L. Replace the 14 rigid boxes with one low-poly skinned body (about 1.5–3k tris) with clothing variants. For crowds, keep instancing with **vertex animation textures (VAT)**: bake walk, idle, sit, carry, wave, fan, chop, eat and dance into a texture and play them in an instanced vertex shader. That keeps the current one-draw-call-per-part performance.
    *Asset:* Blender Studio *Human Base Meshes* (CC0) or MakeHuman (CC0 exports) for bodies; Mixamo for animation clips (auto-rig, then retarget). *Procedural route:* the `blender-character-rigging` and `blender-animation` skills.
78. **Real faces.** [Blender] [Code] M. Box eyes (`build_models.py:110-113`) read as a toy. Give each character a face texture (eyes with iris and sclera, brows, nose shading, lips) on a small atlas, plus 6–8 face variants and blink via UV offset.
79. **Body diversity.** [Code] S. Every character has the same proportions. Per-instance scale on height (1.50–1.80 m), girth and shoulder width, plus children and lolas (elderly women) with a slight stoop. It's a cheap and big crowd-realism win.
80. **Clothing that reads as clothing.** [Blender] M. T-shirts with sleeves, shorts, basketball jerseys, sando (tank tops), house dresses, school uniforms, tsinelas (flip-flops) and caps worn backwards. Add per-instance pattern textures (stripes, prints, logos you invent) via an atlas index.
81. **Hair cards.** [Blender] M. Replace box hair with simple hair-card meshes (alpha-tested strips) for 5–6 styles.
    *Procedural route:* the `blender-hair-grooming` skill bakes strand atlases for game hair cards.
82. **Skin shading.** [Code] S. Give skin a subtle wrap-lighting or `MeshPhysicalMaterial` `sheen` and a slightly redder shadow terminator. Even without real SSS, skin stops looking like painted plastic.
83. **Smooth locomotion.** [Code] M. Feet slide because swing is driven by `sin(phase)`. Match stride to speed, add hip sway and shoulder counter-rotation, ease turns, and play start and stop clips. With VAT (#77), blend between clips per instance.
84. **Idle behaviours.** [Code] S. Phone-checking, haggling (hand gestures), eating standing up, carrying plastic bags, a parent holding a child's hand, smoking near the street, sitting on the curb.
85. **Vendor work animations with props.** [Code] [Blender] S. Real fan (the pamaypay), tongs, a cleaver on a chopping block, a ladle in the pot, handing over a plastic bag. Props attach to `CharacterBatch.handAt` as the umbrella already does.
86. **Customers that really eat.** [Code] S. Spoon and fork in hand, rice on the spoon, glass lifted, plate contents shrinking with eating progress (swap the dish model to "half" and then the "empty" model).
87. **Secondary motion.** [Code] S. Bags bounce, aprons and dress hems sway (reuse the `_sway` vertex weight in `wind.ts` on character parts), and hair cards swing.
88. **Animals.** [Blender] S. Street cats (more than the one), askal dogs sleeping under stalls, chickens in a cage at one stall, pigeons on the wires. The existing cat has only a breathing scale.

## I. Food, VFX and weather (89–96)

89. **Food that looks edible.** [Blender] [Code] M. Food is primitive shapes with flat colours. Add glossy sauce (low roughness, high specular), char marks on sinugba (a baked texture with dark stripes), rice grain normal maps, steam rising from fresh plates, and a sheen on lechon skin (`clearcoat`).
    *Asset:* Poly Haven → Models → *food* for reference scans; procedural char and grain textures from Blender.
90. **Soft, textured smoke.** [Code] M. The smoke is round `gl_PointSize` blobs (`smoke.ts:37`). Point size is capped by the GPU, so near puffs clip, and the particles intersect geometry with hard edges. Switch to instanced camera-facing quads with a noise or flipbook texture, soft depth fade (read the depth texture), and rotation over life.
    *Asset:* generate a 4×4 smoke flipbook in Blender (Mantaflow smoke render) or in canvas with fbm noise.
91. **Grill fire and glowing coals.** [Code] S. Animated flame cards under the skewers, flickering emissive coals with a heat gradient, and sparks when fat drips (tied to the existing sizzle particles).
92. **Heat haze.** [Code] M. A screen-space distortion pass over grills (a small refraction quad sampling the scene with a noise offset). It's subtle but very real.
93. **Better rain.** [Code] M. Rain streaks are 1 px lines (`weather3d.ts`). Use stretched, camera-facing quads with a motion-blur alpha gradient, lit by nearby lights (brighter streaks in front of bulbs). Add drips off canopy edges, splash crowns and running water in the gutters.
94. **Wet characters and objects.** [Code] S. In the rain, darken albedo and drop roughness on everything outdoors (a global `wet` uniform patched into the standard material), and add umbrella-drip particles.
95. **Volumetric light cones.** [Code] M. The current cones (`build.ts:72-87`) are additive geometry with vertex-colour falloff. Add a ray-marched or depth-aware cone shader so the cone fades where it hits a person or a table, and shows dust and smoke motion inside it.
96. **Firework realism.** [Code] S. Add trails (stretch sparks along velocity), smoke puffs left behind after each burst that the next bursts light up, and a brief flash lighting the street (`fireworks.flash` already exists; tie it to the hemisphere and environment intensity).

## J. Camera, presentation and enablers (97–100)

97. **Camera collision with everything.** [Code] S. The camera only checks a per-tile height grid (`camera3p.ts`), so stall signboards and canopies can sit right in front of the lens (in the 16:48 Merkado screenshot a signboard fills a third of the frame, and a parasol edge cuts the corner). Add a short sphere cast against the booth and signboard meshes (`three-mesh-bvh`, MIT, makes this cheap) and fade occluders out instead of clipping.
98. **Lens and exposure realism.** [Code] S. Auto-exposure (eye adaptation) when walking from the bright Tindahan into the dark street, slight barrel distortion, and a slightly longer default lens (about 45–50°, not 58°) for a more photographic, less game-like perspective.
99. **Less overlay clutter in the world view.** [Code] S. Name pills over every passer-by (`TAG_RANGE = 14`) are the strongest "game, not reality" cue in the screenshots. Show names only on hover, on customers, or within about 4 m, and move cooking bars into small in-world diegetic indicators (a steam column that grows, a grill glow).
100. **A graphics test scene and a budget.** [Code] S. Add a dev-only "lookdev" route: fixed camera spots (stall close-up, street at 17:30, 20:30 rain, Sinulog) rendered to PNG via the existing Photo mode, so each upgrade above can be compared before and after. Keep the README's budget (about 93 draw calls and 5–6 ms on High) as the bar, and track triangles, draw calls and texture MB per change.

---

## Suggested order of work

1. **Pipeline and lighting foundation** (#1, #2, #5, #13, #14, #16, #3). Everything after looks better on top of this. About 2–3 days.
2. **Material system** (#36, #35, #37, #34, #21). This is the Blender export change plus the standard-material switch. About a week, and it unlocks all of section D.
3. **Ground and wet street** (#47, #48, #51, #62). About 3–4 days.
4. **Sky and atmosphere** (#25, #26, #28, #32). About 2–3 days.
5. **Facades and dressing** (#58, #57, #61, #70, #67). About 1–2 weeks.
6. **Characters** (#77–#83). This is the largest single project, 2–4 weeks, and it changes the game's identity most. Decide early whether you want "realistic" or "detailed stylized" for people, because blocky characters in a photoreal street will clash.

**A design decision to make before section H:** fully realistic humans move the game away from its current readable, Roblox-adjacent charm and into uncanny-valley risk. A proven middle path is a **stylized-realistic** look: realistic lighting, materials and environment, with characters that are well-proportioned, skinned and textured but simplified (in the spirit of many modern cozy sims).
