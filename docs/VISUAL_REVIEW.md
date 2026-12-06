# Mobile application visual review — 2026-12-05

The design-taste-frontend skill was applied to the working application, retaining the existing React/Tailwind stack and GeoGuard palette/type. Direction: **Accent ladder**, seed **589839419**; no redraw. The idea is to put available nearby safety information and the next action in one view, with explicit freshness and uncertainty. The live product surface is the actual map/incident interface, with a coordinate diagram, saved data and actionable list when a street map is unavailable.

This review concerns the app screen, not a new marketing site. No photographic or video assets were added. Shield app icons were drawn locally; they are application identity, not stand-ins for photographs. Mapbox attribution remains in the live map. Production incident/news/prediction placeholders were removed. Automated fixture incidents exist only in test files.

## Evidence and scope

The original inspection captured a landing state with 7 FAIL/4 WARN; an intermediate app inspection recorded 0 FAIL/3 WARN. These are different states, so their counts are not a controlled before/after quality benchmark. Earlier developer browsing loaded actual tiles on mobile; final automated screenshots use a blank token, denied browser geolocation and unavailable backend, showing the honest no-map/no-data state.

Final inspector command:

```sh
node /home/sujal/.codex/skills/design-taste-frontend/scripts/inspect.mjs 'http://127.0.0.1:4174/?view=map' --app --out .taste-skill/geoguard-final
```

Result: **0 FAIL / 2 WARN** at 1440, 768 and 390 pixels. All six final listed images were opened and reviewed: desktop, tablet and mobile fold plus page photographs. They are under `.taste-skill/geoguard-final/`; `report.json` contains measurements. The gray padding in scaled page photographs is the inspector's contact-sheet background, not horizontal overflow. Browser workflow assertions independently check viewport overflow at seven widths.

Source check over the new mobile/safety components and mobile CSS: **0 FAIL / 7 WARN**. Two color warnings refer to retained brand/focus blue. Blur/shadow warnings match selectors or declarations that explicitly disable those effects (`none`), rather than introducing glass panels. This is a scoped source check; no whole-repository style conformance claim is made.

The two final inspector warnings are retained deliberately: the icon containers are existing functional map controls, not decorative feature/KPI cards; the empty feed keeps its labeled frame and honest zero-data explanation rather than introducing filler incidents. Some legacy visual conventions remain, as required by the limited redesign scope.

## Critique rounds

ROUND 2

Seen in one second: GeoGuard safety map with unavailable data and reachable report/SOS actions.

Idea (one sentence): Keep nearby information, its freshness and a reachable safety action together even when the base map cannot load.

Live thing: Map or coordinate fallback, nearby reports and report/emergency controls.

Layout words by section: shell=compact brand/search / information=connection and unavailable-map guidance / map=dominant spatial field / actions=thumb navigation and report / desktop=retained feed and controls.

Scores: design 6.5 · usability 6 · creativity 6.5 · content 8 → overall 6.5

Caps applied: Overlapping tablet information caps usability at 6; familiar category composition limits creativity. Marketing photography/motion rules do not apply to this app screen.

Top three problems (most visible first), each with the screenshot it shows in and the fix:

1. Tablet feed and connection notice covered unavailable-map guidance (`tablet-fold.jpg` before the last layout correction). Put notices in the clear right-hand column below the filter control; lift the filter panel out of its parent stacking context.
2. Expanded nearby sheet intercepted vote controls in the mobile incident panel (failed browser workflow screenshot). Collapse the nearby sheet on selection and place incident details outside the lower overlay stacking context; use an opaque detail background.
3. Unknown risk was green (`desktop-fold.jpg` before correction). Use neutral text/ring and no filled estimate when risk is unavailable.

ROUND 3

Seen in one second: A safety application with explicit unavailable-data guidance, a location action and visible reporting/navigation controls.

Idea (one sentence): Keep nearby information, its freshness and a reachable safety action together even when the base map cannot load.

Live thing: Existing incident/map tools and the verified offline pack/report workflow; no fabricated content fills the missing map or feed.

Layout words by section: shell=brand and compact search / status=clear connection/location notice / map=coordinate field with plain limitations / nearby=expandable list / actions=report and five-destination mobile bar / tablet=feed left and guidance right.

Scores: design 6.5 · usability 7.5 · creativity 6.5 · content 8 → overall 7.0

Caps applied: The fallback is a restrained, familiar safety tool rather than an original gallery composition; the score remains below 7.5. The icon-control/empty-feed warnings are justified above. No measurement failure remains.

Top three problems (most visible first), each with the screenshot it shows in and the fix:

1. The no-token/no-location state is visually sparse (`desktop-fold.jpg`, `tablet-fold.jpg`). A configured map and actual reports are the intended substance; keep the honest empty state and verify the real provider/route scenario in staging rather than add decorative or fabricated data.
2. Legacy secondary text remains small in the desktop feed/risk bar (`desktop-fold.jpg`). A subsequent focused accessibility pass should enlarge those secondary controls/text and validate physical outdoor readability; the current browser tests do not establish that.
3. The fallback's small North marker can sit behind a guidance notice (`desktop-fold.jpg`); guidance explicitly states north is up. A future fallback-only layout refinement can move the compass annotation into its own clear corner without changing the geographic convention.

The last round fixes the obstructed controls and misleading risk color. It does not claim complete visual/accessibility or physical-device acceptance. The final browser workflow also opens/applies filters at tablet and desktop widths without forced clicks.

## Follow-up final review — 2026-12-06

The same Accent ladder direction and existing brand/type were retained. Reviewed all six photographs from `.taste-skill/geoguard-followup-final/` (desktop/tablet/mobile folds and full-page sheets), the actual phone map/settings/SOS states and the working photo editor. Inspector: **0 FAIL / 2 WARN**; scoped source lint: **0 FAIL / 7 WARN**. The source matcher also flags declarations disabling blur/shadows and real overlay treatments; no suppression was added.

ROUND 1 (follow-up)
Seen in one second: a map workspace with connection/location guidance and an obvious report action.
Idea (one sentence): keep uncertainty and the ability to save a report visible when the street map or network is unavailable.
Live thing: real queue/network/location state, manual location controls and editable image covers; normal phone streets use Mapbox, while inspector screenshots deliberately use the no-token diagram.
Layout words by section: map=workspace / status=notice / nearby=feed / safety=task dialog / redaction=image editor.
Scores: design 7.0 · usability 7.3 · creativity 6.5 · content 7.2 → overall 7.0.
Caps applied: app-screen rubric; retained legacy chrome and dense small desktop labels limit the score. No award-level claim.
Top three problems and fixes:
1. Physical Hindi settings screenshot showed a toast above the modal and bottom navigation through it. Safety dialogs now portal above page stacking contexts; focus remains in the top modal. Browser photo keyboard/pixel checks pass in all engines.
2. Disconnected phone reload showed an entirely blank page despite cached HTML. Android's Origin/Vary static-cache mismatch is fixed and actual disconnected reload/report recovery passes.
3. The initial normal-phone map hid required source attribution and placed duplicate white navigation controls behind the report button. Removed the legacy hide rule, moved mobile actions above the attribution row and kept the compact attribution accessible. Actual device checks confirm logo/attribution visibility. Disconnected sockets also no longer display LIVE badges.

Remaining visible limits: the no-token diagram is sparse by necessity, its north annotation can sit close to the notice, and some legacy desktop controls remain small. The production-token map was separately observed rendering real streets. A failed initial GPS request is stated explicitly; a later browser location fix does not validate outdoor accuracy or closed-app tracking. Inspection meters and screenshots do not establish accessibility/device performance acceptance.

## Light/dark appearance review — 2026-12-06

Retained **Accent ladder**, seed **589839419**, existing GeoGuard brand/type and layout; no redraw. The screen's question remains “what reports and location information are available here, and what can I do next?” GeoGuard's map, uncertainty notice, nearby feed and report action remain its signature. No sample records were added to the configured database.

Round 1 found two practical failures in light mode: the inline green risk label had only 2.5:1 contrast on white, and a white search placeholder disappeared. The map screen also forced dark mode regardless of the saved preference. Semantic foreground/surface/border tokens now cover shared UI, dark/light map styles follow the same choice, status ink is darker on light surfaces, and the placeholder remains readable. Empty desktop feed padding was reduced to remove the inspector's blank-band warning. Native Mapbox controls and attribution were also themed after reviewing real-tile screenshots.

Round 2 reviewed desktop/tablet/mobile folds and full-page photographs in `.taste-skill/theme-light-final/` and `.taste-skill/theme-dark-final/`, the real Mapbox photographs in `docs/theme-evidence/`, and physical Android light/dark settings screenshots. Light inspector: **0 FAIL / 0 WARN**. Dark inspector: **0 FAIL / 1 WARN**, retained icon controls for actual map/report actions rather than decorative metrics. Scoped source lint: **0 FAIL / 7 WARN**, preserving existing brand blues and declarations that disable legacy blur/shadows. No rule suppression was added.

Scores: design 7.2 · usability 7.5 · creativity 6.5 · content 7.2 → overall 7.1. Both themes keep the report action and location/network uncertainty visible. Map/provider attribution remains readable and visible. The offline diagram is necessarily sparse; its north marker can remain close to guidance. Dense legacy desktop labels, broader admin/secondary screens and physical outdoor readability still need acceptance. The screenshot inspections are not an accessibility certification.

Online light/dark Mapbox styles returned 200 and showed streets; the offline coordinate diagram is separately themed. The six browser appearance cases (two widths × three engines) also passed after the final native-control CSS update. Physical Android selection and reload passed in both modes on an isolated origin. Reopen the normal app at localhost:4173 to use the refreshed configured build; no personal phone data, production incidents or emergency providers were used for these checks.


## Sliding navigation review — 2026-12-06

Retained Accent ladder, seed 589839419, GeoGuard brand/type and the map workspace. No redraw, photography or generated imagery was needed for this navigation correction. Before captures are in `.taste-skill/drawer-before/`; final inspector captures/reports are in `.taste-skill/drawer-light-final/` and `.taste-skill/drawer-dark-final/`. Normal configured-preview captures are in `.taste-skill/drawer-live-final/`; those short-wait captures still show map initialization and do not establish a new tile-loading result. Real Mapbox light/dark rendering evidence remains in theme-evidence.

Round 1 exposed transparent frames and blocking backdrops; the shared opaque drawer removes both. Round 2 exposed overly prominent legacy borders, decorative settings icon containers, panel shadow and crowded navigation; explicit opacity utilities, plain settings icons, removal of the shadow and six compact section links corrected these. The range value's light-mode contrast was also corrected. The final round opened every listed fold/page capture at desktop/tablet/mobile, plus normal-preview menu/settings screenshots and both physical Android theme screenshots. The body scrolls within the panel; mobile header and bottom navigation remain outside it.

ROUND 3
Seen in one second: a map workspace with one clearly bounded section and direct links to other tasks.
Idea (one sentence): make GeoGuard's map the shared workspace, with routine tasks sliding into one consistent place.
Live thing: section switching, saved theme, report draft retention and compact manual map picking, exercised in three engines and on the phone.
Layout words by section: map=workspace / header=search and menu / drawer=task / section links=navigation / mobile bar=primary destinations.
Scores: design 7.2 · usability 7.7 · creativity 6.5 · content 7.2 → overall 7.2.
Caps applied: app-screen rubric; creativity capped at 7 because the drawer pattern also fits other map tools. Dense legacy metadata and retained brand chrome limit the design score. No award-level or accessibility-certification claim.
Top three problems (most visible first), each with the screenshot it shows in and the fix:
1. Before menu/settings photographs show competing map text beneath transparent frames. Final mobile menu/settings captures show solid surfaces; replacing unsupported surface opacity classes and removing blocking routine backdrops fixes the reported problem.
2. Intermediate settings captures showed boxed icons and a shadow around an already outlined drawer. Final light settings has plain icons and no panel shadow; this removes duplicate framing.
3. The 360-pixel physical Safety settings view has two horizontal tab rows and long background-sync explanation text. Both rows scroll locally with reachable destinations and the body scrolls independently; a shorter settings explanation is a remaining editorial improvement, not a claim of full device usability acceptance.

Final inspector: light settings **0 FAIL / 4 WARN**, dark menu **0 FAIL / 5 WARN**. No rules were suppressed. Warning decisions:

- Heavy borders: the probe forces border alpha to 1 when comparing contrast (`probe.mjs` panel measurement). Actual 6–12% borders in the final screenshots are quiet; retaining them separates adjacent controls and surfaces.
- Ragged row: the short nearby feed and independent full-height task drawer are separate map overlays, rather than peer cards that should stretch to match.
- Tiny text (light settings): 12-pixel secondary descriptions and numerical captions remain subordinate to 13–16-pixel controls and 20-pixel section titles; broader desktop typography remains a recorded limitation.
- Edge text: the short Map tab sits about 13 pixels from the phone edge inside a 44-pixel-high target; this leaves the primary section links and Close reachable at narrow widths.
- Icon chips (dark): remaining detected containers belong to real map/navigation controls; settings/menu list icons are plain, with no decorative metric cards.
- Font fallback (dark): this isolated capture did not load the remote Google font and used the explicit system fallback. The layout remains usable without that network resource; this capture is not proof that Geist loaded. Local font packaging remains a possible follow-up.

Scoped source lint reports **0 FAIL / 2 WARN**; both are `box-shadow: none` declarations that remove inherited shadows. Existing brand colors are retained. Browser tests and the physical phone check independently confirm no page overflow; photo/authentication/SOS confirmations retain modal behavior. Full screen-reader, keyboard/rotation and outdoor readability acceptance remain open.
