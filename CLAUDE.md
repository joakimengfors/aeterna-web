# Aeterna: Clash of Elements

## Running the project

```bash
bun run dev
```

This starts the Vite dev server at http://localhost:5173.

## Building

```bash
bun run build
bun run preview
```

## Key facts

- Vanilla TypeScript + Vite, no framework
- Three.js for 3D meeple models
- Game logic lives in `src/game/` (no DOM dependencies)
- UI/rendering lives in `src/ui/`
- Networking lives in `src/network/` (WebRTC with signaling relay fallback)
- Signaling server: `signaling-worker/` (Cloudflare Worker + Durable Objects)
- Entry point: `src/main.ts`
- All styles: `src/assets/styles.css` + inline in `index.html`
- Assets (images): `public/assets/`

## Deployment

- **Live site**: https://aeterna-541.pages.dev/ (Cloudflare Pages)
- **Signaling server**: https://aeterna-signaling.joakim-engfors.workers.dev (Cloudflare Worker)
- Build & deploy: `bun run build && bun x wrangler@3 pages deploy dist --project-name aeterna --branch main --commit-dirty=true`
- Note: Use wrangler@3 for Pages deploy (v4 has a silent output bug)

## Multiplayer

- WebRTC peer-to-peer with Cloudflare Worker signaling
- **Signaling relay fallback**: if WebRTC can't connect (NAT/firewall), game data is automatically routed through the signaling WebSocket instead
- Host browser is the game authority (full state sync after each turn)
- Signaling server relays WebRTC offers/answers/ICE, lobby state, and game data (as fallback)
- Signaling WebSocket has a 30s keepalive ping to prevent idle timeout
- WebRTC `disconnected` state has a 4s grace period before triggering disconnect (transient blips are ignored)
- Game-start messages are deduplicated (sent via both WebRTC + signaling, only first is processed)
- `isMyTurn` guard in `applyRemoteState` prevents stale/duplicate remote updates from overwriting the active player's in-progress turn
- Network disconnect events use `console.warn` instead of modal dialogs to avoid overwriting active game dialogs
- Phase transitions (e.g. SOT skip → CHOOSE_ACTION) clean up all interaction state to prevent stale targets from interfering
- **Remote animation sync**: Turn animations (standee moves, fog token moves) are collected in `turnAnimations[]` during a turn, sent alongside state updates, and replayed on remote players' boards before applying the new state
- **Background tab safety**: `requestAnimationFrame` is paused in hidden tabs, which would block animation promises and prevent `finishTurn()`/`syncState()`. Three safeguards: (1) `BoardRenderer.animateStandee/animateTokenMove` skip immediately if `document.hidden`, (2) `animateWithTabSafety()` races animation promises against `visibilitychange` to unblock mid-animation tab switches, (3) `visibilitychange` listener refreshes board/panel/topbar (but NOT dialogs) when tab becomes visible
- **Rematch**: After game ends, players vote for rematch via `rematch-request` messages. Victory dialog shows vote count ("Rematch ✓ (2/3)"). When all players vote, host creates fresh GameState and broadcasts `rematch-start` to all peers. Game resets in-place without leaving the game screen.
- **Return to Lobby**: Any player can click "Return to Lobby" after game ends. Sends `return-to-lobby` via signaling server, which resets `started` flag and elemental picks, then broadcasts to all players. All clients transition back to the lobby screen with network connections preserved.
- Deploy signaling: `cd signaling-worker && bun install && bun x wrangler deploy`
- Override signaling URL: `?server=wss://your-worker.workers.dev`

## Game mechanics

- **Fog stops movement (except Water)**: Entering a fog hex ends movement immediately for Earth, Fire and Air. An elemental can move INTO a fog hex but cannot continue past it. This applies to earth movement (Uproot, Landslide), fire movement (Smoke Dash, Flame Dash, Firestorm), Air movement, special card movement (Move 2, Move 3 in a Line), and animation pathfinding. `getConnectedFire` BFS also stops at fog — fire tokens beyond fog are unreachable. **Water is never stopped by Fog** (only matters for Special card moves; see `getSpecialMoveTargets`).
- **Special card moves** (`getSpecialMoveTargets` / `applyLandingEffects` in ActionExecutor): may pass over terrain and Elementals but must END on a hex the mover may normally stand on; they trigger all normal landing effects (Earth on Lake → Forest, Water on Fire → Lake, Fire on Forest → Fire).
- **Raise Mountain with all 4 Mountains on the board** moves an existing Mountain to an empty hex (`targets = [moveHex, fromHex, toHex]`). **Conjure Lakes with an empty supply** moves up to 2 Lakes to empty hexes within 3 of Water (`targets = [from1, to1, from2, to2]`). The UI applies both step by step and only logs on confirm.
- **Fire movement bonus**: When fire's supply has 4 or fewer tokens remaining, fire gets +1 range on all movement actions (Smoke Dash, Flame Dash, Firestorm). The player panel shows "Bonus movement!" indicator when active. Note: firestorm places tokens before the movement phase, so placing tokens can reduce supply below the threshold mid-action.
- **Forced moves**: When an elemental is displaced to an invalid hex, it must move. `pendingForcedMove` stores `{ player, validTargets }` and the UI handles it generically for any elemental type:
  - **Earth on fire**: When fire is placed on earth's hex, earth must move 1 space (if trapped, fire wins)
  - **Fire on lake**: When fire lands on a lake (e.g. via Swap Places), fire must move 1 space (if trapped, water wins)
- **Special card (Aeterna) landing effects**: Movement special cards (`move-2-ignore`, `move-3-line`) trigger landing effects: earth on lake → forest conversion, water movement → fog movement option. Teleport cards (`teleport-shore`) do NOT trigger fog movement. All special card movements check win conditions and forced moves.

## 2v2 variant (Water + Earth vs Fire + Air)

- Started from the menu via "2 vs 2 Teams"; `GameState.mode === 'teams'` (`new GameState(4, 'teams')`). Online, the mode is derived from the lobby picks: someone playing Air means 2v2.
- **Turn order** alternates teams: Earth → Fire → Water → Air.
- **Win conditions** (`checkTeamWin` in `WinChecker.ts`): Water + Earth win by capturing Fire (Water, Earth or the Stone Minion on Fire's hex; Fire trapped on a lake also counts). Fire + Air win by placing all 11 Fire tokens or capturing Earth (trapping Earth also counts). Earth's solo wins (capture Water, 3 Forests) are disabled, and teammates cannot share a hex.
- **Air (Aethora)** has two meeples, stored in `state.airHexes` (NOT in `HexState.elemental`, because Air never blocks hexes). `state.windDir` indexes `WIND_DIRECTIONS` (the compass).
  - **Start of turn**: remove all but one meeple (player picks), then move the compass OR spread 1 Fire (from Fire's supply) to the hex downwind of an existing Fire token.
  - **Wind Shear**: second meeple joins, each meeple moves up to 3. **Tempest Barrier**: move 1; Water and Earth cannot enter Air's hex until Air's next turn (`state.tempestBarrier`). **Gale-force Wind**: second meeple joins, one moves up to 4 downwind. **Change Bearing**: every Fog may move up to 2 downwind.
  - Cannot enter Forests. Fog stops its movement like everyone else.
  - Moving over Fire (start hex or path) places a Fire under the meeple where it ends.
  - Both meeples ending on a player's hex blows that player 1 hex downwind (automatic). A player who ends their own move on an Air meeple is offered an optional 1-hex push downwind at the end of their turn (`getWindRideTarget`).
- Assets: `public/assets/meeples/air-elemental.png`, `public/assets/aethora.png` (character board), `public/assets/characters/elementals_illustration (air).png`. Air has no GLB model; it uses the HTML standee fallback.

## Balance simulation (`sim/`)

Bots play the game headlessly to measure balance (3-player, Scenario 1, no Special Ability cards). Everything runs locally with bun.

- **Fast engine** (`sim/fast/game.ts`): the rules in one Int32Array (copy = one array slice). Must stay identical to the app's rules: run `bun sim/fast/diff.ts 30000` after ANY rule change in `src/game/` — it plays random games in both engines (fast vs `sim/engine.ts`, which drives the real `src/game` code) and stops at the first mismatch. Rule variants for experiments: `RULES="firestormMax=2,fireBonusAt=3,uprootBase=4,uprootForest=5,forestsToWin=2"` (simulation only).
- **Bots** (`sim/fast/bots.ts`): `planner` (every distinct end-of-turn position; win if possible; keep positions where the next opponent can't win, checked exactly; then best by evaluation), `planner2` (also plays out the next opponent's best reply), `mcts`. Evaluation weights `v1`/`v2` (`EVAL`, `SEATEVAL`). Per-seat bots: `SEATBOTS="fire=planner2"`.
- **Runs**: `LABEL="name" SEATBOTS="fire=planner2" bun sim/run.ts --bot planner --games 300 --modes ffa3` — 12 parallel workers in Bun `--smol` mode (~2–3 GB total). Every game is appended to `sim/results/all.jsonl` with its settings; `sim/results/history.jsonl` holds earlier runs labelled by bot-improvement step. Campaign scripts: `sim/fast/campaign-*.sh`.
- **Report**: `bun sim/report.ts` → `sim/report/aeterna-balance.html` (self-contained). Narrative text and which setups each section shows: `sim/report/notes.json`; page template: `sim/report/template.html`.
- **Tools**: `bun sim/fast/trace.ts` (one game, turn by turn, with safe-position counts), `bun sim/fast/denial.ts` (Fire tokens removed vs possible), `bun sim/smoke.ts` (random games on the real engine with token-conservation checks). The older real-engine bot (`sim/engine.ts`, `sim/ai.ts`, `sim/planner.ts`, `sim/worker.ts`) is still used for non-3-player modes.
- 4-player (Aeterna) and 2v2 (Air) are reserved in the fast engine's layout but not implemented yet.
