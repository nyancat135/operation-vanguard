# Operation Vanguard

**Operation Vanguard** is a free browser FPS that joins Nyan_Cat's two games in one place:

- **Operation Nightfall** maps, characters, zombie models, Battlefield flags, Gun Game and 1v1 multiplayer.
- **Project Vanguard** systems: gunsmith attachments (24 parts, 5 slots, 5 guns), 9 perks, 4 field upgrades, 4 killstreaks (UAV, Cruise Missile, Sentry Turret, Attack Chopper), ramping recoil with spring recovery, wall-bang ballistics and procedural Web Audio gunfire and explosions.
- **Extra Vanguard modes:** Free-for-All (first to 30 kills), Domination (zones A/B/C, first to 200 points) and Hardpoint (moving hill, first to 200 points). These use respawns, so the run does not end on death.
- **Crossover hub:** one start screen with a button for the crossover, a button for Operation Nightfall, a button for Project Vanguard and a GitHub button. The shared callsign is **Nyan_Cat**. XP, rank, kills, wins, attachments, perks, field upgrade, camos and killstreak unlocks are saved in the browser under `operation_vanguard_profile_v1`. Nightfall highscore records and the Miku unlock are read from the same browser and shown on the hub.
- **Nightfall rules stay:** Ready or Not style menu, touch controls on phones, PC keys, installable PWA, offline cache, downloadable web ZIP and live site.
- **Credits:** Created by **Nyan_Cat**. The original Nightfall credits, third-party model licences and the Miku credit row are kept in the in-game Credits & licences panel.

## Play and download

- Play online: https://operation-vanguard-9tgznk.freebuff.site
- Download ZIP: `/download/operation-vanguard-web.zip` on the live site (also attached to GitHub releases built from `v*` tags). The ZIP keeps every map, character, weapon, mode and sound; it skips the menu background and map preview posters so the file stays under the 25 MiB host limit, and missing images are hidden cleanly.
- Original games: [Operation Nightfall](https://operation-nightfall-bbtt3i.freebuff.site) and [Project Vanguard](https://browser-game-7dyiug-preview.freebuff.site).

## Controls (crossover additions)

| Key | Action |
| --- | --- |
| `Q` | Field upgrade (Dead Silence, Trophy System, Munitions Box or Tactical Insertion) |
| `F1` | UAV Recon (3 kills in one life, radar reveal for 20s) |
| `F2` | Cruise Missile (5 kills, 10m blast on aimed target) |
| `F3` | Sentry Turret (7 kills, 45s auto-turret) |
| `F4` | Attack Chopper (10 kills, 40s overwatch) |

Open Gunsmith & Perks with the hub button or the GUNSMITH & PERKS button in the Singleplayer map screen. All original Nightfall keys, touch buttons, emotes, 1v1 room codes and map choices are unchanged. Killstreaks only charge from gun kills in FFA, Domination and Hardpoint. Bots respawn after 4 seconds in those modes.

## Development

```bash
npm ci
npm test        # rules, gunsmith math, profile and progression tests
npm run dev     # local dev server on port 3000
npm run build:all  # build, pack public/download/operation-vanguard-web.zip, rebuild
```

Project layout additions:

- `src/vanguard/definitions.js` - pure rules: links, profile, attachments, perks, field upgrades, streaks, camos, stat resolver, wallbang helpers, progression.
- `src/vanguard/audio.js` - procedural Web Audio synth for gunshots (including suppressed shots), explosions, streaks and UI cues.
- `src/vanguard/layer.js` - Vanguard layer: hub, gunsmith/perks modal, killstreaks, field upgrades, FFA/Domination/Hardpoint logic, recoil, radar and Vanguard HUD.
- `src/vanguard.css` - hub and Vanguard HUD styles.
- `tests/vanguard.test.mjs` - `node --test` unit tests.
- `docs/vanguard-source/` - reference snapshot of the Project Vanguard source, not shipped in the game build.

## Legacy Operation Nightfall notes

The notes below describe the original Operation Nightfall game that forms the base of this crossover. They are kept for feature history, controls, credits and licences.

# Operation Nightfall

A third-person shooter demo for the browser with modern PBR graphics. It runs on desktop, phone and tablet, and can be installed as an app on your phone. After the first load it works offline.

- Play online: https://operation-nightfall-bbtt3i.freebuff.site
- Downloads: see the [Releases](../../releases) page: web ZIP (`operation-nightfall-web.zip`) and Windows PC portable build (`operation-nightfall-windows-x64.zip`).

## What is in the game

- 13 maps: Sector 7 (compound and shooting range), Dune Outpost, **Resoforge Arena** (warehouse by Space_One / ResoForge, imported from Sketchfab and enlarged to a 2x world scale on a 112 x 112 m generated 0.5 m collision grid, with a playable 40 x 40 m hall, 8 hostile spawns, 6 larger lamps, dark warehouse lighting and 60 m border walls; playable in Classic and all zombie modes), **Industrial Zone** (enlarged to 106 x 92 m at 2x world scale, factory island by novikto, imported from Sketchfab with a generated 112 x 112 m 0.5 m collision grid, 10 hostile spawns, 5 larger lamps, daytime sky lighting and border walls; playable in Classic and all zombie modes), **FPS TDM Arena** (enlarged to 79.2 x 98.4 m at 2x world scale, brick-and-concrete team deathmatch arena by Riyan, imported from Sketchfab with a converted PBR material set, a generated 112 x 112 m 0.5 m collision grid, 10 hostile spawns, 5 larger lamps, daylight sky lighting and border walls; playable in Classic and all zombie modes), Frost Ridge, Harbor Docks, Neon District, Jungle Ruins, **Gun Game Arena** (neon colosseum built for Gun Game: open floor, ring cover, gun gates and a 40-gun centre monument), Sandbox Yard, the Battlefield (108 × 108 m open map with hills, buildings, cover, 3 capture flags and gun pickups; used by the Battlefield mode) and Miku Landia. Miku Landia is a secret, bright teal, pink and white castle world with a big castle (towers, walls, gate and a courtyard with a palace hall), giant twin-tails, music notes, stars, hearts, speakers and two stages. It shows in the map list and can be played only while Hatsune Miku is equipped and unlocked in that browser. If you switch to the man or the woman, Miku Landia disappears from the map list and the selected map falls back to Sector 7. Without the unlock cookie it stays hidden in every case and cannot be loaded. Every map has solid walls at its edges (60 m high) and a position clamp, so players cannot jump over a fence or leave the map.
- Sandbox Yard: a custom training and fun map with a walled yard, a grounded SANDBOX sign gantry, a shooting range with a backstop and targets, cover crates, barriers, barrels, CQB shacks and parkour pads. Pick 0–20 bots, bot difficulty (easy, normal, hard), bot behaviour (patrol, hold, rush, mixed, passive), bot weapons, your loadout, move speed, health, time of day, weather, training dummies, low gravity and infinite ammo in the setup panel before you deploy. The setup is saved in your browser.
- Guns: the 00amza **Weapons Pack Lowpoly Pro** (CC BY 4.0) is the gun model set for the 5 core guns (M4A1, AK-47, Mini Uzi SMG, M1014 shotgun, AWP sniper), both knives and all 40 Gun Game ladder steps. The textured Sketchfab models are loaded from `public/assets/weapons-pack/scene.gltf`, rotated to the game gun space (barrel -Z, up +Y), auto-centred, measured for muzzle and sight height, and skinned with higher metalness/roughness and anisotropy. They are used in first person, third person, on bots, on Battlefield pickups and in the regenerated HUD icons (`public/assets/weapons-pack/icons/*.webp`). The Quaternius 50+ LowPoly Guns `.nfm` files (CC0) stay as the fallback and supply the scope overlays and 40-step ladder stats. Scoped guns keep the ACOG prism and 8x scope view; the AK-47 has iron sights only.
- Character models: in the **Characters** menu you pick a man (Quaternius SWAT soldier), a woman (Quaternius soldier), **Chun-Li** ("chun-li fortnite skin" by that kid, CC-BY-4.0), **Military Man** ("Military Man - Army Man Soldier" by TimeSquadStudios, CC-BY-4.0, about 1.86 m tall, camo uniform, dark gloves and boots, his own JPEG textures and the same 36 clips and gun IK) or the unlockable Hatsune Miku card. The choice is saved in your browser. The man and woman bodies are built wide and solid like a real soldier (thick arms, legs and torso) by `tools/bake_chars.py`. Chun-Li is about 1.84 m tall with her own embedded JPEG textures and the same 36 retargeted clips; her first-person arms use her blue sleeve, gold trim and light skin. Human enemies and bots in Classic, Battlefield and Gun Game use the **Forest soldier** model ("Forest soldier (outdated)" by buh, CC-BY-4.0, about 1.86 m tall) with a compressed texture set, shown with their guns like the old bots; the Quaternius man is no longer used as the default bot. Zombie modes use the **Zombie** model by piRat / GrimZu (CC-BY-4.0, about 1.80 m tall) instead of the Quaternius zombies, with three clear monster types: **big yellow** (slow, 2x melee damage, extra health), **purple** (normal speed, explodes on touch or death for 40 damage, or 30 damage if you have under 40 HP before the blast) and **small orange-red** (fast, low health, normal damage). Each has its own size, colour tint, glow and ground ring so it is easy to tell them apart at a distance. All 36 animation clips (run, crouch, reload, medkit, emotes and more) are retargeted to the soldier models, Chun-Li, Military Man and the Forest soldier; the zombies reuse the existing zombie walk, attack and death clips on the piRat / GrimZu model.
- Secret character: **Hatsune Miku** (fan character) is a locked card on the Characters screen. Enter the secret promo code on her card to unlock her for that browser only; a small note on the card says a secret code unlocks a character. The unlock is saved in a browser cookie for one year, works on the live site, and is cleared when the browser cookies are cleared. She uses the same widened rig and clips, with huge teal twin-tails, teal eyes, a grey sleeveless top with teal collar and tie, a black pleated skirt, black thigh-high socks with teal trim, dark boots with teal accents and a headset. Her first-person arms have light skin, a grey sleeve and a teal cuff. When Miku is the chosen character, every gun (the 5 core guns and all 40 Gun Game pack guns) gets her colour style: teal (#2fc4ba / #1a8284) furniture, dark grey/black metal and a teal-tinted scope lens. Since v34 the guns have no white accent band or white box on them; the teal skin and synth gun sounds stay. The skin shows in first person, in her hands in third person and on her back when holstered; bots, gun pickups and other characters keep the normal colours. Every gun type also gets its own Miku sound set when she fires or reloads it: bright, electronic synth shots and reloads for the pistol, revolver, SMG, M4/carbine, AK/rifle, shotgun and sniper, each shaped to the gun. Other characters keep the normal sounds. The Miku Landia map is also tied to Miku: it appears in the map list only while Miku is unlocked and selected as your character. It disappears when you switch to the man or the woman (and the selected map falls back to Sector 7), and it stays hidden when the browser cookies are cleared.
- First-person and third-person view. In third person the chosen character holds the drawn gun with both hands (arm IK): long guns sit low-ready on the right hip with the stock outside the torso and rise to the shoulder when you aim or fire; pistols and revolvers are held forward in both hands; the support hand slides along the gun to stay in reach. The gun aims where the camera looks and rests on the back when holstered. First-person arms match the chosen character: the man has uniform sleeves and tanned hands, the woman has bare arms and lighter skin with a dark top. Changing the character in Characters changes the first-person arms at once.
- Scopes: when you zoom in with a scoped gun, the gun model hides and a clean scope view opens (lens mask, reticle, zoom tag and small breathing sway). Sniper rifles are very accurate through the scope (0.02° base spread) but clearly inaccurate when fired from the hip without aiming (8.5° base spread, wider crosshair).
- Score system on the HUD: +100 for a kill, +150 for a headshot kill, wave clear bonus 250 × wave (350 × wave in Nightmare), +100 for a sandbox dummy. Every mode or map change and every Deploy fully clears the old match (bots, zombies, bullets, pickups and effects) and resets score, wave, timers, health and ammo.
- 6 hostile enemies per map (the compound is a training range with targets). Bots hear nearby gunfire and react. A dead bot falls over with a small burst, then returns after 10 seconds with a short rise-up animation. Zombies play a better death effect: a burst of sparks, dust puffs and a blast ring, plus a kick-up, spin, fall and sink animation before the body is removed.
- No respawning for the player: when you die, the run is over. A **YOU LOSE** game-over screen shows your round reached and final score, the best record for that map and mode, and buttons to try again (a fresh match) or change map / mode. There is no respawn key, no auto-respawn and no sandbox player-respawn option. Highscores are saved in the browser per individual map and per mode (best round ever reached and best score ever scored, for every map + mode pair, including Battlefield). They persist across page reloads and show in the map record line, the mode panel and the result screen.
- Map-first Singleplayer flow: first pick the map, then pick a game mode for that map. Gun Game Arena is the home of Gun Game and only offers Gun Game. The Battlefield map only offers the Battlefield mode. No other map offers Battlefield at all, and an old saved or direct Battlefield request on another map falls back to Classic on that map. Other maps offer **Classic**, **Zombie Endless**, **Zombie Waves** and **Nightmare**. Classic bots are easier: they react slower, miss more and do less damage. The sandbox difficulty presets (easy, normal, hard) still set bot strength in Sandbox Yard. Zombie modes work on every standard map, including Sector 7, Jungle Ruins, Sandbox Yard and Miku Landia. Spawn points stay inside the map border and on free ground. In Zombie Waves each round adds more and slightly stronger zombies, starting easy; a wave clears when every zombie is dead, then the next wave starts. Nightmare uses the same rounds but the zombies are tougher. Zombie Endless keeps sending zombies and raises their number and strength over time. Every zombie mode (Zombie Endless, Zombie Waves and Nightmare) spawns all three monster types in rotation: big yellow (slow, 2x damage), purple (normal speed, explodes on touch or death for 40 damage, or 30 if your HP is under 40) and small orange-red (fast, weak, normal damage). The purple explosion has a larger blast radius and a louder, layered explosion sound (deep sub-bass boom, blast body, crack, rumble tail and debris), so keep away from it when it dies.
- **Multiplayer (1 vs 1)** button on the main menu: two real players on one map, no bots. Classic rules only (standard guns and 100 health), first person only, one life each with no respawn: the first kill wins. The HUD shows both scores, the link status and a short kill feed. Works on every standard map, including Sandbox Yard and Miku Landia (Miku Landia shows in the room map list only while Miku is unlocked and equipped; both players need Miku equipped to play it). The connection uses WebRTC with the free PeerJS cloud room service, so the game needs no server of its own. If the room service is blocked, the host and the guest can swap invite codes by hand instead (copy and paste). If the link drops, the game shows a clear message and lets you reconnect or leave.
- **Battlefield** is a map in the Singleplayer map list. Pick **Battlefield** as the map, then pick the **Battlefield** game mode, the only mode shown for that map. Battlefield is not offered on any other map, and its capture flags exist only on the Battlefield map. It uses a big open map with hills, buildings, walls, sandbags, trees and 3 capture flags (A, B, C). Blue team (you and 4 friendly bots) against Red team (6 enemy bots). There is no loadout pick: you start with a pistol, and guns lie on crates and in crates around the map (SMG, rifle, shotgun, sniper, revolver). Walk to a gun and press **E** on a keyboard, **A** on a controller, or click or tap the on-screen pickup button (it shows **TAP** on a phone or tablet) to pick it up; it goes to your second slot. Kills give +1 point, capturing a flag gives +2, and each flag your team owns gives +1 every 6 seconds. First team to 30 points wins. If you die, the match ends with **YOU LOSE** (no respawn); **TRY AGAIN** starts a fresh Battlefield match and **CHANGE MAP / MODE** returns to the map list. The HUD has a score bar with goal, flag chips (A, B, C in team colour), objective markers with distance that sit at each flag pole just above the pole and hide when the flag is off-screen, behind the camera or off the map, and team-coloured rings and tint on bots. Battlefield keeps its own highscore record.
- Gun sounds: all sounds are made in the browser with WebAudio (no sound files, so the game stays small on phones). Each gun type has its own fixed sound (pistol pop, revolver pop, SMG rattle, M4 crack, AK bang, shotgun boom with pump, sniper heavy crack with bolt), plus a reload sequence and a dry-fire click when a gun is empty. A compressor on the master bus keeps gunshots balanced with footsteps and other effects. When Miku uses a gun, that gun type switches to its own Miku synth sound set for the shot and the reload (a bright pistol pop, a growling revolver, a fast SMG tick, a rising carbine chip arpeggio, a teal AK chirp, a heavy synth shotgun boom with pump chirps, or a long falling-beam sniper shot with bolt blips); all other characters keep the normal sounds.
- **Gun Game** has its own map, **Gun Game Arena**, a neon colosseum built for the 40-gun ladder. Gun Game is available only on that map in Singleplayer. You start with Pistol 1 and every kill gives you the next gun, in order through all 40 pack guns (pistols, revolvers, SMGs, shotguns, assault rifles, scoped carbines, bullpups, snipers). The HUD shows the current gun, the next gun, a step counter (1 / 40) and a progress bar. Gun switching is locked in this mode. Zombies and bots both count as kills. After a kill with the last gun (Sniper Rifle 6) you win: +1000 score and a win screen. If you die you get the **YOU LOSE** screen; Gun Game keeps its own highscore record.
- Gamepad, keyboard/mouse and touch controls. The on-screen key hints and the control card follow the active input: keyboard and mouse keys on a PC, touch controls on a phone or tablet, and controller button hints as soon as a controller button or stick moves. On touch screens, hold the FIRE button and slide your thumb to turn the aim and the gun. Touch screens also show a dedicated MEDKIT button next to JUMP and FIRE with a white medkit box and red cross icon, a MEDKIT label and a count badge. It is greyed out when you have no medkits, and it glows green with a HEALING label and progress bar while a medkit heals you. The keyboard/controller Medkit button stays in the bottom HUD on PC and controller.
- 36 emote animations, plus a **Medkit** button with a real item animation: in first person you hold an open olive medkit box, take a pill from the blister and raise it to your mouth, then lift the brown bottle and drink; in third person the operator holds the box at the chest and brings the pill and bottle to the face. The lid opens and closes, there are sound cues, and a green heal ring plays. Each life has 2 medkits (max 2), each one heals 55 HP over 2.8 seconds. Medkits restock from supply drops and at the start of each new match. Using a medkit does not switch view and keeps the gun drawn (firing and aiming are locked for the 2.8 s). On touch screens the medkit has its own on-screen button (icon, MEDKIT label, count) instead of the bottom HUD button.
- Supply drops in Zombie Waves and Nightmare: after every third wave clear a crate falls in with a parachute, beam, ground ring and floating marker. Walk up to the crate and it opens by itself: you get ammo for every gun, and medkits if you have used at least one medkit since you last spawned (never more than 2 medkits). The crate sinks away after about 15 seconds.
- Graphics: PBR detail maps (albedo detail, normal map and roughness map) generated in the browser for concrete, plaster, asphalt, metal, wood, fabric, polymer, rubber, sand, snow, rock, dirt, leaf and camo; world-space UVs on the maps; rounded high-detail medkit, supply crate and hand models with merged meshes to keep draw calls low; instanced ground cover (grass tufts, rocks, snow lumps); ACES Filmic tone mapping, a 4096 shadow map with a tighter shadow camera that follows the player, stronger ground-truth ambient occlusion (radius 0.7, 24 samples, 3 rings, 16 Poisson samples, blend 1.3), anisotropic 8x filtering on map and gun textures, rounded bloom and colour grading, and SMAA anti-aliasing on desktop. The new maps add dense 512 px base-colour and normal textures (Industrial Zone), procedural bump detail and warm/cool lamp pools (Resoforge Arena), concrete-water base and sun shadows. The ambient occlusion pass skips sprites and transparent effects, so muzzle smoke and flashes never show a black square when you start shooting. On touch screens ambient occlusion and anti-aliasing are skipped, the shadow map is smaller, and the game steps quality down automatically if the frame rate drops.
- **v30 fixes:** the touch stick now uses pointer capture and is handled before mouse pointer lock, so pushing the stick left, right or back moves in that exact direction; touch button handlers also work on hybrid devices. Player radius is 0.30 m, jumps reach 1.63 m, jump momentum is kept against low cover, and landing uses a swept check so the player lands on a barricade instead of falling through it. Sandbag walls (Dune Outpost), concrete/stone barriers and Frost ramparts can be jumped over at walking speed. Tall obstacles keep their real height (up to 20 m) and the whole Central Station footprint is solid, so tall buildings and other objects cannot be walked or jumped through. Sector 7 spawn moved to a clear spot beside the station view. Menus show only "Created by Nyan_Cat"; the full third-party licence text stays in the Credits & licences panel. Press B to open the emote chooser and 1–7 to select guns. Phone play is locked to landscape and pauses in portrait. Colour grading, bloom, fog and exposure were tuned for a clearer, sharper image.
- **v31:** the secret Hatsune Miku character now uses the Sketchfab model "Hatsune Miku" by Tigerar1 (Sketchfab Standard licence, 148,084 bytes, SHA-256 031a962665d9acd3c8a3252210990fb47020953b1f5d996e762799b76b74781a) instead of the old fan-made low-poly model. The model has no bones, so `tools/bake_miku.py` scales it to 1.78 m and skins it to the game's 62-joint rig: arms and legs follow walk, idle and shoot clips, the twin-tails and face follow the head, and both hands keep the gun IK. Unlock code `miku4`, cookie `nightfall_miku`, her gun skins, synth gun sounds and the Miku Landia map are unchanged. Miku stays a fan character; the Credits & licences panel credits Tigerar1 and the menu still shows only "Created by Nyan_Cat".
- **v32:** capture flags exist only on the Battlefield map. The three imported Sketchfab maps (Resoforge Arena, Industrial Zone and FPS TDM Arena) and every other non-Battlefield map build no flags, flag markers or capture points. Battlefield is offered only when the Battlefield map is chosen; every other map hides it. An old saved setting or direct request for Battlefield on another map falls back to Classic on that map, so Battlefield never runs off the Battlefield map. Miku, `miku4`, `nightfall_miku` and Miku Landia are unchanged.
- **v33:** the Battlefield A, B and C HUD markers no longer clamp to the screen edges and float in the void. Each marker is anchored to its flag pole, just above the pole with the flag, at the flag world position. A marker hides when its flag is behind the camera, outside the screen view, or off the map. Flags still exist only on the Battlefield map, Battlefield mode is still offered only with that map, and Miku, `miku4`, `nightfall_miku` and Miku Landia are unchanged.
- **v34:** the white accent box on the Miku gun skin is removed from every gun in every view (first person, third person, bots and pickups), so no white plate shows on a gun when it is idle, firing or reloading. Each pistol and revolver now sits in the hand with the grip in the palm and the support hand wrapped around it, in first person and third person. Both-hand IK for rifles, SMGs, shotguns and snipers is unchanged. Battlefield flags, markers and the Miku work stay.
- **v35:** a new **INSPECT** button on the weapon panel (next to VIEW / HOLSTER / RELOAD, works on phone touch) and the **I** key play a weapon inspect animation in first person: the gun lifts toward the center, turns to show its side, then returns to the normal hold. It works for every gun and knife, and firing cancels it at once, so firing is never blocked. The key can be changed in Settings, Keybinds. The pack sniper rifles (Intervention Sniper and Sniper Rifle 1–6) now sit further forward in the first-person hands with the forearms angled down and away from the stock, so they no longer clip into the arm or body; the scoped view stays clean with the gun hidden. Sniper shots, scoped and unscoped, now leave before the recoil kick, so the bullet goes to the red dot / crosshair and never lifts above it. Scoped spread stays 0.02° and unscoped spread stays 8.5°. Battlefield flags, markers and the Miku work stay.
- "Randomized deploy" option: picks a random map and shuffles enemy positions.

## How to play

Open the live link. The whole interface uses a dark Ready or Not inspired tactical style: a night-city background with two SWAT soldiers, a white block **OPERATION NIGHTFALL** logo with a red slash, stacked text menus, dark translucent panels, red accents and a light scanline overlay on every screen. The start screen is a main menu with five buttons: **Singleplayer**, **Multiplayer**, **Characters**, **Settings** and **Credits**. In **Singleplayer**, first pick a map (including Battlefield and Gun Game Arena), then pick a game mode for that map, then press Deploy. In **Multiplayer**, pick a map, then press **CREATE ROOM** or type a code and press **JOIN ROOM**. In **Characters**, pick a man or a woman and see their models, or enter the promo code on the locked Hatsune Miku card to unlock her (fan character). **Settings** opens the settings panel. **Credits** shows the credits panel. The **Back** button or the Esc key returns to the main menu. The game shows a short control card on screen while you play.

### Multiplayer (1 vs 1)

1. Open the live link on two devices (or two browser windows).
2. On both, choose **Multiplayer** on the main menu, then pick the same map.
3. Player 1 presses **CREATE ROOM**. A short 5-letter room code appears.
4. Player 2 types the code and presses **JOIN ROOM**. Both players start together at different places on the map.
5. If the room service is blocked: Player 1 presses the link **Room service blocked? Join with an invite code instead**, copies the invite code and sends it to Player 2. Player 2 pastes it in the panel and presses **CREATE REPLY CODE**, then sends the reply code back. Player 1 pastes the reply code in the waiting screen and presses **CONNECT**.
6. If the link drops, press **RECONNECT** (the host keeps the room open) or **LEAVE MATCH**.

### Keyboard and mouse

| Action | Keys |
| --- | --- |
| Move | W A S D |
| Sprint | Left Shift |
| Jump | Space |
| Look | Mouse |
| Fire / Aim | Left mouse button / Right mouse button (you can hold right to aim and press left to fire) |
| Reload / Draw or holster | R / G |
| Emote menu (choose an emote) | B |
| Pick a gun | 1 - 5 (number keys) |
| Pick a knife | 6 - 7 (number keys) |
| Medkit | K |
| First or third person | V |
| Maps / Settings / HUD / Wave | P / O / H / Z |

### Controller

Pair the controller by Bluetooth, then press a button. Left stick moves, right stick looks, RT fires, LT aims, A jumps and picks up guns, L3 sprints, B opens the emote menu, D-pad uses emotes, X reloads, Back changes view. The game shows controller hints while you use the controller, and switches back to keyboard/mouse or touch hints when you use those again.

### Phone and tablet

The game runs only in landscape on phones and tablets. In portrait mode a full-screen "rotate your phone" gate pauses the game and hides the menus and touch controls; turn the phone sideways to continue. On touch devices the Deploy tap also tries to enter full screen and lock landscape. Touch sticks and buttons appear only in landscape. Push the left stick in any direction to move that way, and press JUMP to clear sandbag walls and stone barriers.

Hold **FIRE** and slide the same thumb to aim: the view and the gun turn with the drag. The left stick moves, the right side of the screen looks around, and **AIM** toggles zoom. When you are near a gun, a large **TAP** pickup button shows above the bottom controls; tap it to take the gun.

## Install as an app on your phone

The web version is a full-screen app (PWA) with its own icon and name.

- **Android (Chrome):** open the live link. Tap the **INSTALL APP** button in the game menu, or open the browser menu and choose **Install app** / **Add to Home screen**.
- **iPhone / iPad (Safari):** open the live link, tap **Share**, then **Add to Home Screen**.

The app opens full screen with no browser bars. After the first load it works offline: the service worker caches the game files.

## Download and run on your computer

The release ZIP has the ready-to-run game with all assets. The git repository has the full source code and all game files too.

1. Download the ZIP from the Releases page and unzip it.
2. Serve the folder with any static web server. For example:

   ```sh
   cd operation-nightfall-web
   python3 -m http.server 8080
   ```

   Then open http://localhost:8080 in your browser. A local server is needed because browsers block local module and model files opened directly from `file://`. Offline mode needs `https://` or `localhost`.

## Build from source

The source needs Node.js 18 or newer.

```sh
npm install
npm run dev      # local dev server on port 3000
npm run build    # production build into dist/
npm run preview  # serve the built game
```

Source layout:

- `index.html` — page shell and start menu.
- `src/main.js` — game loop, player, camera, HUD, settings, sky, effects, multiplayer match logic.
- `src/multiplayer.js` — multiplayer connection: PeerJS cloud rooms and the invite-code fallback (WebRTC data channel).
- `src/maps.js` — procedural maps (Frost Ridge, Harbor Docks, Neon District, Jungle Ruins, Gun Game Arena, Sandbox Yard, Battlefield and the secret Miku Landia map).
- `src/map2.js` — Dune Outpost map.
- `src/weapons.js` — gun and knife stats, model assembly, the `.nfm` loader and first-person hands.
- `src/gunPack.js`, `src/gunPackData.js` — Quaternius gun pack mapping, tuning, Gun Game order and generated model data.
- `src/gunModels.js`, `src/gunKit.js` — knife builders and shared gun materials.
- `src/importedMaps.js`, `src/importedMapData.js` — Sketchfab glTF map assembly (Resoforge Arena, Industrial Zone, FPS TDM Arena): transforms, material upgrades, generated collision meshes, lamps and gameplay points (no capture flags). `tools/build_imported_maps.py` voxelises the raw glTF maps into the 112 x 112 collision grids and writes `src/importedMapData.js`.
- `desktop/` — Windows PC wrapper: `main.cjs` (Electron full-screen window), `server.cjs` (127.0.0.1-only offline static server), `package.json`, `build-windows.sh` (downloads Electron 33.4.11 win32-x64 and packs the portable ZIP) and `README-WINDOWS.txt`.
- `tools/bake_guns.py` — converts the original Quaternius GLB files (`tools/quaternius_guns/`) into the compact `.nfm` files and `src/gunPackData.js`.
- `tools/bake_chars.py` — retargets the 36 animation clips from the old mannequin model (`tools/operator_source.glb`) to the Quaternius soldier models and builds the compact character files in `public/assets/chars/` from `tools/quaternius_chars/` (`soldier_m.glb`, `soldier_f.glb` and the three zombies).
- `tools/bake_sketchfab_chars.py` — bakes the Sketchfab Chun-Li and Forest soldier source files in `../models_raw/` into `public/assets/chars/chunli.glb` (2.6 MB) and `public/assets/chars/enemy_soldier.glb` (6.9 MB): retargets the 36 clips, maps the skeleton to the game's canonical bone names, bakes the bind pose into the vertices and resizes/compresses the large textures (base colour and normal 2048 px, metal-roughness 1024 px).
- `tools/bake_military_man.py` — skins the static Sketchfab Military Man T-pose mesh in `../models_raw/military-man/` onto the 62-joint character skeleton (arm joints fitted to his arm proportions) and keeps the 36 clips from `soldier_m.glb`, writing `public/assets/chars/military_man.glb` (3.9 MB) with diffuse and normal textures re-encoded as JPEG.
- `tools/bake_miku.py` — bakes the static Sketchfab "Hatsune Miku" model by Tigerar1 in `../models_raw/hatsune-miku/` into `public/assets/chars/miku.glb` (1.8 MB): scales it to 1.78 m, skins it to the 62-joint character skeleton from `soldier_m.glb` (arm joints fitted to her T-pose sleeves and hands, twin-tails and face weighted to the head) and keeps the 36 clips, with the four textures re-encoded as JPEG.
- `tools/bake_zombie.py` — bakes the static Sketchfab Zombie by piRat / GrimZu in `../models_raw/zombie/` into `public/assets/chars/zombie_pirat.glb` (1.2 MB): scales it to 1.80 m, rigs it to a fitted human-proportioned skeleton, retargets the existing zombie clips from `tools/quaternius_chars/zombie_basic.gltf`, fits the zombie stride pose, and re-encodes the textures as JPEG.
- `tools/icon_bake.html`, `tools/icon_bake.js` — dev page that renders the HUD gun icons.
- `src/medkit.js`, `src/supply.js` — medkit box and supply crate models.
- `src/textures.js` — procedural PBR detail texture sets.
- `src/audio.js` — sound effects.
- `src/style.css` — base interface and menu styles.
- `src/theme-ron.css` — dark Ready or Not inspired theme (menu background image `public/assets/menu-bg.jpg`, logo, panels, HUD, touch controls and phone landscape layout).
- `public/` — models, posters, icons, web app manifest and service worker. Gun pack files are in `public/assets/guns/` (`.nfm` fallback models, `icons/*.webp` HUD icons, `QUATERNIUS_GUNS_LICENSE.txt`) and `public/assets/weapons-pack/` (`scene.gltf`, `scene.bin`, 30 base-colour textures, 20 HUD icons, `license.txt`). Imported maps are in `public/assets/maps/resoforge/`, `public/assets/maps/industrial-zone/` and `public/assets/maps/fps-tdm-map/` with their textures and `license.txt` files. The FPS TDM copy of `scene.gltf` converts the old Sketchfab spec/gloss materials to standard metallic-roughness PBR so Three.js loads the 19 diffuse textures. Character files are in `public/assets/chars/` (`soldier_m.glb`, `soldier_f.glb`, `chunli.glb`, `military_man.glb`, `enemy_soldier.glb`, `miku.glb`, `zombie_pirat.glb`, `QUATERNIUS_CHARS_LICENSE.txt`, `CHUNLI_LICENSE.txt`, `MILITARY_MAN_LICENSE.txt`, `FOREST_SOLDIER_LICENSE.txt`, `HATSUNE_MIKU_LICENSE.txt`, `ZOMBIE_PIRAT_LICENSE.txt`). Original downloaded ZIPs are kept in `../models_raw/`.
- `worker/worker.js` — small Cloudflare Worker that serves the built files with no-cache HTML.

## Android APK

There is no APK in the releases. The build machine used for this release had no Java or Android SDK tools, so a real APK could not be built or tested. The installable web app above is the phone version.

## Windows PC download

The GitHub release `v1.0.0` has `operation-nightfall-windows-x64.zip` next to the web ZIP. Unzip it, open the `OperationNightfall` folder and run `OperationNightfall.exe`. It is a portable Electron 33.4.11 wrapper (Windows x64) that opens the built game full screen with mouse and keyboard controls, runs from local files only and needs no internet connection. F11 or Alt+Enter toggles full screen. The wrapper starts an offline static server on `127.0.0.1` and loads `dist/index.html` from `resources/app/dist`, so all `/assets/...` paths, the service worker and the manifest work without a network. The wrapper was built on the Linux GitHub Actions runner with `desktop/build-windows.sh`; the release package can be inspected here, but this Linux build machine has no Windows, Wine or X display, so the Windows `.exe` itself could not be launched from this machine. The local static server (`desktop/server.cjs`) was tested directly with Node, and the Electron main script is syntax-checked.

## Sketchfab download note

All four map/gun ZIPs downloaded and were imported: the 00amza Weapons Pack Lowpoly Pro ZIP, the Resoforge map ZIP, the novikto Low Poly Industrial Zone ZIP and the Fps Tdm Map ZIP by Riyan. The fourth map link first returned HTTP 400 / expired; a fresh link downloaded the real ZIP (3,164,447 bytes), which is now the FPS TDM Arena. The fifth model, Military Man rigged, cannot be downloaded by this Sketchfab account (no permission) and was left out. In v27 the "chun-li fortnite skin" ZIP (3,861,040 bytes) and the "Forest soldier (outdated)" ZIP (105,050,647 bytes) downloaded and were imported; "military character gameready", "tdm map modular warehouse" and "zombie pack basic with mesh" returned "This model is not ready for download" and were left out. In v28 the "Military Man - Army Man Soldier" ZIP (8,446,351 bytes) downloaded and was imported as the playable Military Man. In v29 the "Zombie" ZIP by piRat / GrimZu (4,425,410 bytes) downloaded with a fresh signed link and was imported as the zombie model for Zombie Endless, Zombie Waves and Nightmare. In v31 the "Hatsune Miku" model by Tigerar1 was supplied as a ZIP of 148,084 bytes (SHA-256 031a962665d9acd3c8a3252210990fb47020953b1f5d996e762799b76b74781a), checked, and imported as the playable Miku model; it has no bones, so it is skinned to the game rig by `tools/bake_miku.py`.

## Credits and licence

- Game and code created by Nyan_Cat.
- Animation clips: "Mannequin Man" by vinish.dev (CC BY 4.0), licence in `public/assets/PLAYER_MODEL_LICENSE.txt`. The 36 clips are retargeted to the soldier models. The zombie clips from Quaternius's Zombie Apocalypse Kit are retargeted to the piRat / GrimZu Zombie.
- Character models by Quaternius (CC0 1.0, public domain): soldiers from **Ultimate Modular Men** and **Ultimate Modular Women**; the zombie rig and animation clips also come from the **Zombie Apocalypse Kit**. Original files are kept in `tools/quaternius_chars/`, licence in `public/assets/chars/QUATERNIUS_CHARS_LICENSE.txt`.
- Hatsune Miku is a fan character. The unlockable Miku model is **"Hatsune Miku" by Tigerar1**, Sketchfab Standard licence, https://sketchfab.com/3d-models/hatsune-miku-34f3e7daa4c64c8a8000ae7f90b01ceb, author https://sketchfab.com/allanromanreyes, licence in `public/assets/chars/HATSUNE_MIKU_LICENSE.txt`. The static model has no bones; it is scaled to 1.78 m, skinned to the game's 62-joint rig by `tools/bake_miku.py`, uses the game's 36 animation clips, and its textures are re-encoded as JPEG. Her gun colour skins, her synth gun sounds and the Miku Landia map are fan-made for this project with code and Web Audio only; no Crypton Future Media or Piapro assets are included, and Miku Landia adds no outside assets. All rights to Hatsune Miku belong to Crypton Future Media and Piapro. This game is not affiliated with or endorsed by them.
- Character: **"chun-li fortnite skin" by that kid**, CC-BY-4.0. Licence in `public/assets/chars/CHUNLI_LICENSE.txt`.
- Character: **"Military Man - Army Man Soldier" by TimeSquadStudios**, CC-BY-4.0, https://sketchfab.com/3d-models/military-man-army-man-soldier-eb61c5c8ac4e42d08776fe0e405eaeba, author https://sketchfab.com/TimeSquadStudios. Licence in `public/assets/chars/MILITARY_MAN_LICENSE.txt`.
- Enemy character: **"Forest soldier (outdated)" by buh**, CC-BY-4.0. Licence in `public/assets/chars/FOREST_SOLDIER_LICENSE.txt`.
- Zombie: **"Zombie" by piRat / GrimZu**, CC-BY-4.0, https://sketchfab.com/3d-models/zombie-0541416bd635486f95cb3d44f8f676c1, author https://sketchfab.com/GrimZu (author name in license.txt is πRat). Used for all zombies in Zombie Endless, Zombie Waves and Nightmare; the static mesh is scaled to 1.80 m, skinned to a fitted skeleton and the existing zombie clips are retargeted to it. Licence in `public/assets/chars/ZOMBIE_PIRAT_LICENSE.txt`.
- Gun models: **"Weapons Pack Lowpoly Pro" by 00amza**, CC BY 4.0 (CC Attribution). https://sketchfab.com/3d-models/weapons-pack-lowpoly-pro-094a428a5dc54bb1a7a06eabae6b7f87, author https://sketchfab.com/00amza. Licence in `public/assets/weapons-pack/license.txt`.
- Map: **"LOWPOLY | FPS | TDM | GAME | MAP by ResoForge" by Space_One (ResoForge)**, CC BY 4.0. https://sketchfab.com/3d-models/lowpoly-fps-tdm-game-map-by-resoforge-d41a19f699ea421a9aa32b407cb7537b, author https://sketchfab.com/aslbekburonbey. The exact author name in `license.txt` is Space_One; the model title and profile use ResoForge. Licence in `public/assets/maps/resoforge/license.txt`.
- Map: **"Low Poly Industrial Zone" by novikto**, CC BY 4.0. https://sketchfab.com/3d-models/low-poly-industrial-zone-17816ea520cc40db9b094ec7779d2757, author https://sketchfab.com/novikto. Licence in `public/assets/maps/industrial-zone/license.txt`.
- Map: **"Fps Tdm Map" by Riyan**, CC BY 4.0 (CC Attribution). https://sketchfab.com/3d-models/fps-tdm-map-b4f318d2de4749a59b63c66c6a274585, author https://sketchfab.com/ImperialEel5363Riyan. Licence in `public/assets/maps/fps-tdm-map/license.txt`.
- Base gun pack and fallback gun meshes: **Quaternius — 50+ LowPoly Guns** pack (CC0 1.0, public domain). Original files are kept in `tools/quaternius_guns/`, licence in `public/assets/guns/QUATERNIUS_GUNS_LICENSE.txt`.
