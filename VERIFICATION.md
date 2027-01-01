# Verification — 19 October 2026

## Google sign-in and responsive UI update

- 22 integration tests pass against real SQLite using all generated migrations and the production API handler.
- TypeScript checking and the production Vinext/Vite build pass.
- New additive OAuth migration applied locally and to production; existing household schema/data is unchanged.
- Local browser checks passed on login, dashboard, phone navigation, and horizontally scrolling meal planning. Phone (390px) and tablet (820px) checks found no horizontal document overflow; phone form inputs use 16px text. Desktop login was visually checked at 1280px.
- Phone login preview saved in `screenshots/google-login-phone.jpg`.
- Real user account sessions and household data were preserved during browser QA; no existing user was signed out.

## Authentication coverage

Google authorization code + PKCE, actual RS256 signatures, provider certificate checks, issuer/audience/nonce/expiry validation, verified email, one-time browser-bound state, expired attempts, denied consent, first-run Google setup, repeated Google login, explicit linking from a logged-in account, refusal of uninvited Google accounts, rejection of silent email-based linking, duplicate Google-account linking denial, session revocation during linking, and rejection of account linking from a shared-screen PIN session.

Existing account/password recovery, child permissions, PIN pairing/revocation, recurrence/rotation, completion approval races, reward reservation/refund races, grocery synchronization, recipe URLs, Manila dates and request validation remain covered.

## Configuration and remaining verification

Google requires GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and APP_ORIGIN. Production APP_ORIGIN is configured in `web/wrangler.production.jsonc`. At the time checked, Cloudflare's secret list was empty, so real Google login is not enabled or end-to-end verified. The sign-in button stays disabled until configuration is complete. Setup and deployment instructions are in `web/GOOGLE_LOGIN.md`.

A real family usability trial and Google consent/login round-trip remain outstanding. Mobile packaging, push delivery, offline editing, automatic presence and a formal accessibility audit remain deferred.

## Deployment

Deployed to https://digital-home.ren-desuwa.workers.dev on 19 October 2026.
Cloudflare Worker version: `bc2b89a3-297e-42b7-8ccc-18bced737f72`.

## Current local additions — device inventory and 3D home builder

- Added parent-managed device inventory and a shared single-floor room/furniture layout with server-side persistence in the existing household aggregate. No schema migration is needed for these fields; existing households can use them without a reset.
- Added room links for chore routines, room-based due/pending dashboards and the existing household home/away roster in the 3D view.
- 27 integration tests pass, including new coverage for inventory CRUD, role/access checks, legacy households without layout fields, geometry validation, concurrent/stale layout saves and room-link cleanup without deleting tasks.
- TypeScript checking and the production build pass. Parent/member server renders were checked for role-specific controls, starter rooms and finite projected geometry.
- The starter SVG scene was rendered to PNG and visually inspected; the image is saved in `screenshots/home-builder-starter.png`. This is a scene render, not a browser screenshot.
- Browser automation was unavailable: no browser surfaces were connected, and opening the in-app browser returned “Browser is not available: iab”. Interactive and responsive visual QA remains outstanding.
- Changes are local and have not been deployed. No production data was modified and no actual family devices were entered.
- The original October 19 production and Google configuration notes above are historical; production configuration was not rechecked for this addition.

## 28 October 2026 — grid-based Home Studio

- Built a separate static React/Three.js Studio for Vercel. Existing Cloudflare/D1 household workflows and layout storage remain separate; the new grid schema saves locally in the browser.
- Added versioned JSON validation, geometry and collision rules, undo/redo, browser autosave with storage-error handling and cross-tab overwrite detection, export/import, PNG snapshots and interactive SVG fallback.
- Seven new builder model tests pass: starter and empty-layout round-trips, rotated footprints, furniture collisions/rugs, wall crossing, canonical shared edges, malformed imports and unknown-field stripping. All 27 existing household integration tests pass.
- TypeScript checking and both the standalone Vite production build and existing Vinext production build pass. The lazy-loaded Three.js chunk produces a size warning; it is not a build error.
- Browser checks exercised floor painting through precise placement, walls/doors, furniture placement and collision rejection, removal, undo/redo, save, JSON export, empty plot, restoring the exported file, camera rotation and top view. The 390 px responsive check has no horizontal document overflow. Physical touchscreen gestures, long-session performance and family usability have not been verified.
- Vercel configuration is supplied for repository-root and `web` project roots.
- Published the verified static build to production on 28 October 2026 in the personal `ren-72c4` workspace. Vercel reports READY for deployment `dpl_Ev4sbKhM43QQdu3rUe4XKhD8K1ZP`, project `prj_5vDB8MSGrhRuQ9ugXXU9GrBrSfc0`, builder source commit `56d548dd3a30101df8e923847bda90c4894986e2`.
- Live URL: https://digital-home-dusky.vercel.app (also https://digital-home-ren-72c4.vercel.app). Browser verification on the live site confirmed the 3D scene, camera rotation, floor-plan switching and camera reset. A live screenshot is retained with the chat artifacts.
- This release used a direct upload of the locally verified static build. Git linking was rejected because the personal Vercel account needs a GitHub Login Connection; automatic deployments from future pushes to main are not configured. The GitHub source remains pushed and the project keeps the source build settings for future Git linking.
- Studio saves remain browser-local; the Cloudflare household deployment and its data were not changed.

## 27 December 2026 — Studio layouts in household storage (branch `studio-household-sync`)

- Studio grid layouts save to the household aggregate as `studioPlan` with a `studioPlanVersion` counter through `POST /api/studio/save`. The server validates with the same `validatePlan` used by Studio (`web/builder/model.ts`, unchanged). No database migration is needed; households saved before this change load without the new fields.
- Rectangular-room layouts (`homePlan`) are kept and remain editable in the original editor. Studio opens a converted copy (`web/builder/migrate.ts`) when no Studio layout exists; the conversion keeps room ids so routine links carry over. Once a Studio layout is saved it is the active layout for routine room links (`chores/set-room`, `chores/add`), and saves clear links only to rooms the active layout no longer has.
- GitHub Actions (`.github/workflows/checks.yml`, Node 24) passed on this branch: 32 household integration tests, 12 Studio tests, TypeScript checking, the Studio Vite build and the household Vinext build. The existing large Three.js chunk warning remains; it is not an error.
- New integration tests cover parent-only Studio saves, member and paired-screen read access, signed-out denial, stale and simultaneous saves, malformed grids leaving the saved layout unchanged, the largest valid grid fitting the 100 KB request limit, conversion with routine links kept, Studio becoming the active layout for links, the original layout staying readable after a Studio save, and households saved before this change. Studio tests cover the conversion (rounding, trimming beyond 20 m, dropped furniture notes), backend detection for the static deployment (HTML, 404, offline, no household, signed out) and the save/link client.
- Not verified: no browser, touch or visual check of the new Studio save flow or room routine panel against a running household app; no real family trial. Nothing was deployed to Cloudflare or Vercel, and no production data was read or changed. The household's own 3D dashboard still draws the rectangular layout.

## 28 December 2026 — furniture dragging and layout versions (branch `studio-drag-and-versions`)

- Added direct drag-and-snap for furniture in the 3D view and the 2D plan (Build mode, Select tool). Dragging keeps the grabbed tile under the pointer, snaps to whole tiles, clamps the footprint to the plot, and on drop applies the existing floor, collision, rug and wall rules; a blocked drop leaves the piece where it was. The left button and one finger move furniture; the right button, two fingers and Camera mode stay with the camera, and a second finger cancels a drag. Arrow keys nudge the selected piece one tile with the same rules.
- Added browser-local layout versions (`digital-home-studio-versions-v1`, up to 20, newest first): save with an optional name (blank uses the save time), list with thumbnails, preview read-only in the main view, restore and delete. Restoring is a normal edit, so undo/redo and autosave cover it; the replaced layout is also kept as a version when no saved version matches it. Malformed stored versions are left untouched and saving versions pauses.
- The 2D plan now maps the pointer with the SVG screen transform instead of hand-computed scaling, so hover and drag follow the plan's padding.
- No changes to `web/builder/model.ts`; new logic lives in `web/builder/drag.ts` and `web/builder/versions.ts`.
- Rebased on `main` after the household-sync merge. Versions stay browser-local in both deployments; restoring in the household app changes the working layout, which parents still share with Save home. Household members in view-only mode cannot drag, nudge or restore.
- Rebased again after the Studio QA fixes. Locally (Node 22, `npm run test:builder` and `npm test`): 19 Studio tests (6 new for drag snapping, drop rules, nudging, version naming/limits, round-trips and malformed storage), 32 household integration tests, TypeScript checking, the Studio Vite build and the household Vinext build pass. ESLint reports no new errors in `web/builder`; its existing errors are unchanged.
- Not verified: no browser, touchscreen or phone check of dragging, previews or the versions dialog. Nothing was deployed.

## 28 December 2026 — Studio layout in the household 3D dashboard (branch `dashboard-studio-layout`)

- **Household view** in *Our home · 3D* now draws the saved Studio layout (`studioPlan`) when it has at least one floor tile: one floor per tile in its surface color, 90 cm cutaway walls and windows (the Cutaway walls switch hides them), door gaps, and Studio furniture (rugs painted under other pieces). Room labels sit at the middle of each room's tiles and show due/pending chore counts; the room tabs, inspector, routine linking and "no room link" count use the Studio rooms. Without a saved Studio floor the original rectangular layout is drawn as before.
- **Build & furnish** is unchanged and still edits the rectangular `homePlan`; it no longer appears in Household view once a Studio layout is saved, and the home note says so.
- Routine linking from Household view now checks the active layout (Studio rooms when saved), matching the server's `chores/set-room` rule; before, the button checked the rectangular rooms even after a Studio save.
- New geometry module `web/components/studio-dashboard.ts` (pure, no React). `web/builder/model.ts` and the server are unchanged.
- Locally (Node 22): 25 Studio tests (6 new in `tests/studio-dashboard.test.ts`: floors per tile, door gaps and wall ownership, furniture rooms and rugs, label positions and areas, migrated room ids kept, fallback when no floor is saved), 32 household integration tests, TypeScript checking, the Studio Vite build and the household Vinext build pass. ESLint reports no new errors in `home-builder.tsx`; its 3 existing errors are unchanged.
- A server-side render of the dashboard with the Studio starter plan produced the scene without invalid coordinates, and the SVG was converted to an image and looked over for overlaps and labels. That is not a browser check.
- Not verified: no browser, touch or phone check of the new view, camera rotation or room selection against a running household app. Nothing was deployed.

## 28 December 2026 — chore actions on the 3D dashboard's room cards (branch `dashboard-room-chores`)

- Room task cards in the household's 3D dashboard (Our home · 3D, Household view) now have actions. Members mark their own open chores done (children who need approval see "Done · send for review"); parents can mark anyone's done, and approve or return pending ones. Returning opens a short note box on the card, required as in Chores & tasks. A paired home screen with no profile open shows no buttons and a note to open a profile in Household.
- The cards call the existing `tasks/complete` and `tasks/review` endpoints; no server, schema or permission change. `web/lib/room-tasks.mjs` mirrors the server rules for which buttons appear, and the toasts match Chores & tasks. Reassign, help requests and archiving stay in Chores & tasks. New code is in `web/components/room-tasks.tsx`; `home-builder.tsx` only swaps the read-only list for it.
- Rebased on the Studio-layout dashboard change, so the cards show the chores of whichever room is selected in the active layout (Studio rooms once saved). Locally (Node 22): 36 household tests (4 new in `tests/room-tasks.test.mjs`), 25 Studio tests, TypeScript checking, the Studio Vite build and the household Vinext build pass. The new tests check, against the real API handler, that the card offers Mark done and review exactly when the server accepts them for a parent, a signed-in child, a paired screen with no profile and a child opened on a paired screen by PIN, that a return keeps its note, and server-rendered card markup for each viewer. ESLint reports no errors in the new files; `home-builder.tsx` keeps its existing errors.
- Not verified: no browser, touch or phone check of the cards (no browser is available in the cloud sandbox). Nothing was deployed.

## 28 December 2026 — accessibility pass (branch `a11y-pass`)

- Audited the household app and Home Studio in the code against WCAG 2.2 AA; findings, fixes and what is left are in `ACCESSIBILITY.md`.
- Darkened 118 text colours that were below AA contrast (only colour values changed), exposed toggle state with `aria-pressed`/`aria-current` on 18 buttons, named the Studio dialog, added a skip link, hid decorative glyphs from screen readers and turned off camera damping under reduced motion.
- New `web/tests/a11y.test.mjs` (5 tests, part of `npm test`) checks CSS contrast, the strict jsx-a11y rules, toggle state, names on icon-only buttons, page language and dialog names. It reuses the repo's existing lint packages; no dependency was added.
- Locally (Node 22): household tests including the new checks, Studio tests, TypeScript checking, the Studio Vite build and the household Vinext build pass.
- Not verified: no browser, keyboard-only, screen reader, zoom or phone check. Nothing was deployed.

## 28 December 2026 — floors, stairs, tall windows and roofs in Home Studio (branch `studio-floors-stairs`)

- **Plan schema 2** (`web/builder/model.ts`): tiles, walls and furniture carry a floor `level` (0 = ground, up to 4 floors); `floors` names each floor; `stairs` are straight 1 × 3 m flights that climb one floor; `roof` holds a style (none, flat, gable, hip), a color and a ridge direction. Ground-floor items leave `level` out, so single-floor layouts keep their old shape and size. Schema 1 layouts (browser saves, exports, versions and the household's saved `studioPlan`) load as the ground floor with no stairs and no roof; room ids are unchanged, so chore links carry over. The server validates with the same `validatePlan`.
- **Editor** (`Studio.tsx`, `scene.ts`): a Floors list to add a floor, pick the floor to build on, rename it, and remove the top floor (asks first when it isn't empty; undo brings it back). Floors above the one being built are hidden until Floors above is turned on. A Stairs tool places stairs that open the floor above them; stairs can be selected, turned, removed, and used to go up. Windows come as the existing sill window or a new floor-to-ceiling tall window. The roof (new `roof.ts`) is worked out from every floor area with nothing above it, so a one-storey wing gets its own roof; gable ends are closed and the ridge runs along the longer side unless set. Build mode starts with the roof hidden; Explore shows the whole home with its roof. The 2D plan shows one floor at a time, the floor below faintly, and stairs up or down.
- Defaults chosen: four floors at most, 2.6 m floor to floor, roof pitch 0.5 m per metre capped at 3 m, the starter home now has a clay gable roof, layouts from before this change have no roof, furniture limit raised from 150 to 300.
- **Household app**: the API request limit rose from 100 KB to 400 KB so a full four-floor layout saves (the largest single-floor layout was already at 99.6 KB with the old limit). The 3D dashboard accepts schema 2 and draws the floor of the selected room; the room summary names its floors in multi-floor homes.
- Locally (Node 22): 32 Studio tests (7 new: schema 1 upgrade, per-floor keys and rules, stair rules, adding/removing floors, roof shapes, roof validation, dashboard floors), 42 household tests including the accessibility checks and a new four-floor save, TypeScript checking, the Studio Vite build and the household Vinext build. A scripted run of Studio in a simulated browser page (jsdom, which has no WebGL, so the 2D plan) added a floor, painted it, placed stairs, set a roof, selected the stairs, placed a tall window upstairs, removed and restored the floor, with no console errors. The 3D roof and stair meshes were built in Node and checked for invalid coordinates and climb direction.
- Not verified: no real browser, WebGL, touch or phone check of the 3D floors, stairs, roofs or the new controls, and no visual check of how they look. Nothing was deployed.

## 1 January 2027 — layout versions shared through the household (branch `studio-versions-household`)

- New D1 table `studio_versions` (migration `web/drizzle/0002_studio_versions.sql`, additive only). Versions live outside the household row so the row stays small for chore and reward updates. Apply the migration before deploying; until then the household app answers version requests with a 503 that says a database update is needed.
- New endpoints: `GET /api/studio/versions` (any signed-in member or paired screen), `POST /api/studio/versions/save` and `/remove` (parents only). Up to 20 per household, newest first; older ones are trimmed. A save keeps a valid past `savedAt` (used when copying browser versions) and records who saved it. Saving an id that already exists keeps the first copy, so retried copies don't duplicate. Saves and deletes go in the activity log.
- Studio in the household app loads the shared list on start and whenever Versions opens, and every save or delete returns the whole list. View-only members can preview but not save, delete or restore. A parent with versions saved earlier in this browser gets Copy to household; browser copies are left as they are. The static Vercel Studio keeps browser-local versions as before.
- Tests: new household integration tests for sharing, parent-only changes, invalid input, the 20-version cap, idempotent saves and deletes, activity entries and the missing-table message; new Studio tests for the version client, its failure messages and which browser versions are offered for copying. Household tests and the Studio tests that don't need `tsx` ran locally on Node 22 without installing packages; the full suite, typecheck and both builds run in GitHub Actions.
- Not verified: no browser or phone check of the versions dialog, and nothing deployed.
