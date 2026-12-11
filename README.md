# Campus Simulator — Digital Edition (v5)

A multimedia, multi-campus digital version of the IITK Campus Simulator board game. The mechanics follow the
*Official Rulebook*. The card data comes from the same CSVs as the V4 prototype in `../Digital_game/`, which is unchanged.

## Run it

```
node tools/serve.mjs
```
Then open http://localhost:5173/. The card art is bundled in `assets/cards/`, so a fresh clone runs as is.
Use Chrome or Edge. Any static host works too (for example GitHub Pages): there is no build step.

Tests (rules, three full simulated games, and a 1 human + 3 AI game):
```
node tests/engine.test.js
```

## Play against AI students

Setup opens on **You vs 3 AI students**. Other presets are 4 humans (pass and play), solo practice, and **Watch 4 AIs**.
Any seat can be switched between Human and AI, and each AI seat picks a personality:

| AI | Personality | Plays for |
|---|---|---|
| Kabir 🧑‍💻 | Coder | Algo, an elite SDE offer, a couple of wing friends |
| Ananya 🎭 | Leader | Two POR ladders, a big social circle, consulting |
| Riya 👩‍🔬 | Topper | CPI 9, research, an AI/ML or research offer |
| Dev 🚀 | Founder | Product projects, the E-Cell ladder, a balanced life |

The AI plays by the same rules as a human, through the same engine calls (`js/bots.js`):
1. **Target.** It picks a company from the campus pack that suits its personality and reads that company's real
   requirements (CPI, Algo, Research, Product, POR, the internship it needs, and that internship's own requirements).
   It re-targets as its CPI and internship luck change. Nothing in it is IITK-specific, so it works with any campus pack.
2. **Planning.** In the campus phase it runs a beam search over sequences of location visits and scores the
   end-of-semester position: SPI reached, stress and health carried forward, social, money, resume gaps, friend progress.
3. **Decisions.** It drafts a card or keeps a friend only if its best possible semester (plus the card's long-term value) is better with it.
4. **Writing a manifesto.** Each AI writes its own, so the AIs can win or lose at Convocation like anyone else.

Bot turns play out move by move in a live feed (▶ Watch, ⏩ Fast, ⏭ Instant, or skip). Click any player chip in the top bar
to see that player's dashboard.

Balance check: `node tools/simulate.js 200` plays 200 four-AI games and prints CPI, stress, resume, offers and manifesto
results per personality. Run it after changing CSVs to see if a card or location became too strong or too weak.

## Playing together (default)

Nobody sits out while one person plays a whole semester. Each turn runs in phases that everyone plays at the same time (`js/table.js`):

| Phase | How it runs |
|---|---|
| Friction, Friends, Interlude, Summer | Everyone decides at once. Friction cards flip together. |
| Opportunities | A draft: one card per player per pass, in seat order, until everyone passes. |
| Campus | One visit per player per move, in seat order. All pawns move on the shared 3D table. |
| Report | Everyone's grade card is revealed together, with superlatives (top of the batch, most stressed, social butterfly). |

**Relative grading (house rule, on by default).** Grades are on a curve, as at IITK. Your grade is released only when the
whole batch has finished the semester. The batch's average Study then sets the curve: a full grade band (14 Study points)
above the average lifts your SPI by 1, and a band below drops it by 1 (never above 10 or below 4). While you play, the
**Curve** panel shows everyone's Study and where you would land. At the release, the campus feed and speech bubbles say whose
grade moved, and the results show "curved from 8". The AI students estimate the batch average from what the others usually
study and try to beat it. With 40 simulated games the curve made every AI study harder, and average CPI rose by about 0.2–0.4.
It is off in solo play, and can be switched off in setup (`relativeGrading: false`). The band is `rules.curve` in the pack.

The first seat rotates every turn. **House rule:** if your pawn arrives where another student is standing, you run into each
other and both get +1 Social (once per pair per turn). The AI students chat in speech bubbles, cheer your good moments and
answer emoji reactions. "Play together" can be switched off in setup for the classic one-player-at-a-time flow.

The design follows the standard fix for board-game downtime, simultaneous action selection (as in 7 Wonders or Race for the
Galaxy). Draft and campus moves stay in seat order because players compete for the same cards and spaces.

## 3D tabletop

In "Play together" mode the whole game is played on a lit 3D table (`js/stage3d.js`, built on three.js with real shadows):

- **The campus board** sits in the middle: a printed board with zone districts and paths, and raised red-brick
  buildings with the card art on their roofs. A building's height follows its Time cost, and locked buildings stay flat
  until their semester.
- **Each player has a mat** in front of their seat, with stat tracks and sliding markers, wooden Time Block cubes, their
  friends as tokens, their cards, and this turn's Friction card. Your mat is always the one nearest you.
- **The two decks** sit on the corners. Click the Life Happens deck to draw your Friction card. Drafted cards fly from
  the Opportunity deck to whoever took them.
- **Pawns** hop between buildings, AI students talk in speech bubbles, and SPI grades rise over the mats at the report.

The camera glides to what matters in each phase: the deck for Friction, your mat for Friends, Interlude and Summer, the whole
table for the draft and the results, and the campus for moves. You can still drag to orbit, scroll to zoom, hover for details,
click a glowing building to go there, or click a player's mat to see their dashboard.

### Card pictures and recognisable buildings

The card pictures come from the printed board game (`Physical_boardgame/iitk sim print`): the places, semester scenes,
Life Happens events, friends, projects, internships and every team's position ladder. They are in `assets/print/`, mapped
in `packs/iitk/meta.json` (`art` for cards, `porTrackArt` for each team's four rungs). Places the print has no photo
for borrow a semester scene: Project Lab (the lab photo), Core Dept Building (the concrete department block), Night
Canteen (evening tables) and Placement Cell (reading an offer). Public Policy Intern uses the Election Commission podium,
Antaragni shares the Media & Cultural pictures, and E-Summit uses E-Cell's top rung. The 8 company cards still have no
pictures, because the placement sheet has none. The older painted pictures stay in `assets/cards/`.

On the 3D table, each game building is modelled after the real one (`buildingStyles` in meta.json). The academic core
is Achyut Kanvinde's concrete grid with exposed brick infill. The Kelkar Library has its wider upper floors, the lecture
halls have concrete fins, the halls are brick with balcony corridors and a rooftop tank, the Central Workshop has a
sawtooth roof, the gym has a vaulted roof, the OAT is a stepped amphitheatre, the Health Centre has a red cross on the
roof, the SAC has a mural band, CCD has a striped awning, and Technopark is glass. Roofs keep their zone colour.

### The real campus map

For IIT Kanpur the board is the actual campus, built from [OpenStreetMap](https://www.openstreetmap.org/copyright) data
(© OpenStreetMap contributors, ODbL). It shows the real roads, lawns, sports fields and water, and every building in
its true place (about 440 of them): halls of residence in brick, academic buildings in concrete, with about 600 trees.
Each game location stands on its real building, raised and painted in its zone colour, with a signpost showing its
card art and name: LHC on the Old Lecture Hall Complex, PKK Library on P K Kelkar Library, CCD by the library, the
Halls, the Health Centre, the New SAC (SAC, OAT and the Student Senate Office), Technopark for the Startup Incubation
Centre, the Outreach Centre for Placements, and so on. Small buildings are enlarged a little so they stay easy to click.

- `packs/iitk/map-anchors.json` says which real building each location stands on. Edit it to move one: Night
  Canteen (Gol Dhaba) is a best guess (next to Hall 1 Mess) because its exact spot could not be confirmed.
- `node tools/osm-map.mjs iitk <overpass.json>` rebuilds `packs/iitk/map.js` from an Overpass API download of the
  campus (buildings, highways, landuse, leisure and water, with `out geom`). The query used is noted in the anchors file.
- Another campus gets the same treatment by adding its own `map-anchors.json` and `map.js`. A campus without a
  map uses the generic board.

three.js 0.170 is bundled in `js/vendor/` (MIT licence included), so it works offline and on GitHub Pages. Browser modules
need `http://`, so if you open `index.html` straight from disk, or WebGL is unavailable, the game falls back to the lighter
CSS 3D campus in `js/board3d.js`. Any campus pack gets its own table automatically.

## What's in it

| Layer | File | Notes |
|---|---|---|
| Rules engine | `js/engine.js` | Pure logic, no UI. Each rule is commented with its rulebook section (§3.4 Burnout, §3.5 Debt Cascade, …). Saving uses a seeded RNG so games can be saved and replayed. |
| AI students | `js/bots.js` | Four personalities, goal-driven planning (see above). Same engine calls as a human. |
| Together turns | `js/table.js` | Decides who acts next so everyone plays each phase together; draft and campus moves in seat order. |
| 3D tabletop | `js/stage3d.js` | three.js table: campus board, player mats, decks, flying cards, pawns, camera per phase. |
| 3D campus (fallback) | `js/board3d.js` | CSS 3D board used when WebGL or modules are unavailable. |
| Campus data | `packs/iitk/` | CSV + `meta.json`, built into `pack.js`. See `packs/README.md` for adding a campus. |
| Campus map | `packs/iitk/map.js` | The real campus from OpenStreetMap (© OpenStreetMap contributors, ODbL), built by `tools/osm-map.mjs`. |
| Visual FX | `js/fx.js` | Floating +/− numbers, particle bursts, confetti, screen shake, and an ambient layer for each turn (fog in Sem 2, fest sparks in Sem 7, rain at Placement, petals at the goodbye). |
| UI | `js/ui.js`, `style.css` | Covers the screens listed below. |

The UI's screens:
- Cinematic turn intros using your semester art.
- A 3D card flip for Friction.
- POR club ladders.
- A zoned campus board that shows progress towards meeting each friend.
- A paper report card with a grade stamp.
- An SPO portal for the Interlude.
- A placement drive with animated match bars and an offer letter.
- Convocation, comparing each player's manifesto with what they became.

## Rule decisions made while digitising (please review)

1. **Manifesto win (§1.1)** is the default. Each player writes a free-text vision and picks structured goals: CPI, career, POR, friends and wellbeing. At the end each goal is scored for closeness. A player at 75% or more "lived it", so everyone can win or no one can. The §8 "highest CTC" mode is a setup option.
2. **Friend upkeep** costs 1 Time Block per friend (§6.3 text), plus any Money/Stress listed in `social.csv`. A released friend returns to the pool, and their visit counter resets.
3. **"Once drafted it's theirs alone" (§8)** contradicts the optional scarcity rule, so it is a setup toggle (Scarcity). It is off by default, matching "the base rules do not limit".
4. **Placement ranking** uses the lower bound of the CTC range, so Tier 1 SDE (38 LPA) ranks above Top Product (26) and Top Consulting (23).
5. **Where the CSV and rulebook disagree, the CSV wins.** Examples: Care Package also gives +1 Money; fest Secretary rungs cost 2 Stress; Gymkhana President also gives +2 Product.
6. **Career locations now reward the resume.** Research Labs gives +1 Research, Startup Incubation Centre +1 Product and Placement Cell / CDC +1 Algo (interview prep) per visit. In the data, Appendix A had only "Exp*" flavour labels for them. This is changed in `packs/iitk/csv/locations.csv`; the printed rulebook's Appendix A still needs the same update.
7. Solo play is allowed for practice. The rulebook targets 2–4 players.
