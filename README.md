# myBaseball2

A 3D baseball game for one player against the computer. It runs in the browser with no install and no build step.

**Play it:** https://robertorenz.github.io/myBaseball2/

![Batting view](docs/batting.png)

| On the mound | Ball in play |
| --- | --- |
| ![Pitching view](docs/pitching.png) | ![Fielding view](docs/fielding.png) |

## The game

You run the **Harbor Herons** against the computer's **Canyon Coyotes**. You control the two jobs that decide a ballgame — the bat and the pitching arm. Your fielders and baserunners play on their own.

- Full rules: balls and strikes, walks, strikeouts, foul balls, force outs, tag outs, fly outs, tag-ups and sacrifice flies, double plays, home runs, extra innings and walk-off wins.
- Four pitches — fastball, curveball, slider, changeup — each with its own speed and movement.
- Batted balls are simulated: drag, gravity, bounces, rolling friction and caroms off the outfield wall.
- Fielders pick the ball they can reach first, cover the bags, and throw to the base where an out is available. Runners decide whether to take the extra base by comparing their time against the throw.
- Three difficulty levels and 3, 6 or 9 inning games. Play as the visitors (bat first) or the home team (pitch first).
- Three cameras: behind the plate when you hit, centre field when you pitch, and a press-box view that follows the ball in play.
- Live outfield scoreboard, score bug, pitch chart, synthesised crowd and bat sounds.

## Controls

### At the plate

| Input | Action |
| --- | --- |
| Mouse or arrow keys / WASD | Move the bat circle around the strike zone |
| Click or Space | Swing |

Timing decides direction: swing early and you pull the ball to left field, swing late and it goes to right. Swing far too early or too late and you foul it off or miss. Placement decides height: get the bat under the ball for a fly ball, on top of it for a grounder. Square it up — centred and on time — for the hardest contact.

### On the mound

| Input | Action |
| --- | --- |
| 1 – 4 | Choose fastball, curveball, slider or changeup |
| Mouse or arrow keys / WASD | Aim the pitch |
| Click or Space | Start the windup |
| Click or Space again | Lock in accuracy as the ring closes on the target |

The closer the ring is to the target when you click, the closer the pitch lands to where you aimed. Miss the timing, or do not click at all, and the pitch gets away from you.

### Any time

| Input | Action |
| --- | --- |
| P or Esc | Pause and show the controls |
| M | Mute or unmute |
| Space | Skip a home-run trot |

On a touch screen, drag to aim and use the round button to swing or throw.

## Running it locally

The game is plain ES modules, so it needs to be served over HTTP rather than opened from the file system.

```sh
npm start          # serves the folder at http://localhost:8080
```

Any static server works (`python -m http.server`, VS Code Live Server, and so on). There are no dependencies to install: three.js is vendored in `vendor/`.

## Tests

The rules engine has no rendering or DOM code, so it runs headless. The soak test plays full nine-inning games on every difficulty with a scripted player and checks that the game never stalls or reaches an impossible state (more than three outs, two runners on one base, a line score that does not add up).

```sh
npm test                           # 150 games per difficulty
node tests/sim.test.mjs 500 pro    # 500 games on one difficulty
```

It also prints run, hit and outcome rates, which is how the game balance was tuned.

## How it is built

```
index.html            page shell, HUD markup
css/style.css         HUD and modal styling
js/main.js            frame loop and input (mouse, touch, keyboard)
js/constants.js       field geometry, pitches, teams, difficulty tuning
js/ui.js              score bug, banners, pitch chart, modal dialogs
js/audio.js           Web Audio sound effects (synthesised, no audio files)
js/sim/game.js        rules: count, outs, innings, score, pitch and hitting models, AI
js/sim/play.js        one ball in play: fielders, throws, runners, outs
js/sim/ball.js        batted-ball physics and flight prediction
js/sim/rng.js         seedable random numbers
js/render/view.js     cameras, players, ball, aiming aids
js/render/field.js    ballpark: turf, walls, stands, scoreboard, sky
js/render/figures.js  jointed player models and poses
tests/sim.test.mjs    headless soak test
vendor/               three.js r170 (MIT)
```

The simulation and the picture are separate. `js/sim` knows nothing about three.js; `js/render` only reads the simulation state and draws it. Everything in the park — the mowing stripes, the crowd, the scoreboard, the players — is generated in code, so the repository holds no image, model or sound assets.

## Not in yet

This first version is one player against the computer. Planned next:

- Two-player games
- Manual baserunning and steals
- Manual fielding and throwing
- Bunts, pitch-outs and intentional walks
- Left-handed hitters and pitchers, per-player ratings, pitcher stamina
- Season play and saved statistics
