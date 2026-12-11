# Apex Lab: street dynamics prototype

A small browser prototype for learning how car physics and a tuning garage fit
together. You pick a car, tune it in the garage, take it to a daytime street
circuit through the real hills of **Ma'alot-Tarshiha**, and watch the telemetry
to see why it behaves the way it does.

The circuit follows real streets, with real elevation, real building
footprints and satellite colours, built from OpenStreetMap, SRTM and
Sentinel-2 data (credits below). The cars use the real dimensions and
performance of well-known models, without brand names or badges.

**Bansko 2027 trip page:** https://adamshmaynok.github.io/Bansko-2027/ (kept in `site/`)

**Play the game online:** https://adamshmaynok.github.io/Bansko-2027/game/
(a desktop browser with a keyboard or gamepad; there are no touch controls).

### Publishing updates

Every push to `main` runs the tests, builds the game and republishes the site
(`.github/workflows/deploy.yml`). If a test fails, the live site keeps the
previous version. See the **Actions** tab on GitHub for progress, usually
1–2 minutes.

```bash
git add -A && git commit -m "Describe the change" && git push
```

![Ma'alot-Tarshiha from above](docs/maalot-aerial.jpg)
![Driving through the town](docs/maalot-track.jpg)
![Hot hatch in the garage](docs/hothatch-garage.png)

## Modifications

In the garage, all of these work on the real Octavia model as well as on
the other cars.

**Paint & vinyl**
- **Finishes:** gloss, metallic, pearl (colour shift), satin, matte, chrome wrap.
- **Colours:** factory colour swatches plus a free colour picker.
- **Two-tone roof:** black, white or vinyl colour.
- **Window tint:** from factory light to limo black.
- **Vinyls:** twin stripes, side line, hockey stick, fade, chequered flag,
  paint splash and race number, in two colours. They are projected onto the
  body in the shader, from the side and from above, using each pixel's
  position in the car's own frame (`src/render/paintJob.ts`). That is why
  they work on any body, even a downloaded model without texture
  coordinates.

**Body kit**
- Front lip, splitter, or splitter with canards.
- Side skirts and a rear diffuser.
- Lip spoiler, ducktail, roof spoiler or GT wing.
- Underglow.

The parts are sized and placed from the body's own measured shape
(`src/render/bodyKit.ts`), so they fit every car. The aero parts change the
downforce and drag in the physics.

## Sound

The car's sound is synthesised live with the Web Audio API from the physics
(`src/audio/carAudio.ts`), so there are no recordings to license.

| Sound | How it's made |
| --- | --- |
| Engine | Oscillators at the firing frequency: rpm/60 × cylinders/2. A four-cylinder fires twice per revolution, a V6 three times. A soft-clipping shaper and a low-pass filter open up with throttle and load, and filtered noise adds the exhaust breath. |
| Turbo | A whistle that rises with boost, and a blow-off "psshh" when you lift off. |
| Tyres | Squeal that grows with how far past their peak slip the tyres are. |
| Other | Wind that grows with speed, a dip during gear changes, and a thump on wall hits. |

Each car has its own voice: number of cylinders, turbo or not, and rasp.
The sound starts when you press Drive (browsers need a click first). N mutes it.

## The cars

**Škoda Octavia RS (2020)** uses a real 3D model, with real specs: 2.0 TSI,
245 PS, 370 N·m, 7-speed DSG, front-wheel drive. It does 0–100 km/h in 6.9 s
in the game (6.7 s real). The model's body is scaled to the real wheelbase,
and its wheels are swapped for the game's physics wheels
(`src/render/carModels.ts`).

This work is based on "low-poly Škoda Octavia RS 2020"
(https://sketchfab.com/3d-models/low-poly-skoda-octavia-rs-2020-d567807ce57e415ba9a1ffdf07e0cf5b)
by D_U (https://sketchfab.com/DU1701), licensed under CC-BY-4.0
(http://creativecommons.org/licenses/by/4.0/). Škoda's name and design
belong to Škoda; this is a free, non-commercial fan project.


| Car in the game | Modelled on | Drive | Power | Mass | 0–100 km/h in the game (real) |
| --- | --- | --- | --- | --- | --- |
| Family liftback 1.4T | 2018 Škoda Octavia 1.4 TSI | front | 150 hp turbo four | 1,400 kg | 8.8 s (8.2 s) |
| Hot hatch 2.0T | 2018 Volkswagen Golf GTI | front, limited-slip | 230 hp turbo four | 1,430 kg | 7.0 s (6.4 s) |
| V6 coupe 3.5 | Nissan 350Z (late, 3.5 V6) | rear, viscous LSD | 306 hp V6 | 1,520 kg | 6.5 s (5.8 s) |
| KR-20 coupe | (original) | rear | 270 hp turbo four | 1,250 kg | 6.0 s |

- **What's real** comes from published specifications:
  - length, width, height, wheelbase and track;
  - weight and weight split;
  - torque curve and gear ratios;
  - stock wheel and tyre sizes.
- **Why the times are a bit slower** than the real cars: the game's
  launch-control-free automatic doesn't launch as well as a test driver.
  The tests check each car against its real figure.
- **Bodies** are lofted surfaces (`src/render/carBody.ts`). Each one follows
  its car's real proportions:
  - overhangs;
  - where the windscreen and roof start and end;
  - wheel-arch positions;
  - plan-view width.
- **No badges.** The body shapes are generic for each type: liftback,
  hatchback, coupe. The car names in the game are descriptive, because the
  makers' names, badges and exact designs are their trademarks.
- **Front-wheel drive is fully modelled.** The torque goes to the front
  wheels, which also steer. Traction control (on by default, **V** to toggle)
  trims the throttle when the driven tyres spin past their peak slip, as on
  the real cars.

## The circuit: Ma'alot-Tarshiha

The track is a 2.55 km loop on real streets:

> Shlomo Sarira › Sderot 43 HaMaapilim › Sderot Jerusalem › Marva › Sderot HaNasi Ben Zvi

- **Hills are real.** The road climbs 42 m, from about 504 m to 546 m above
  sea level, with grades up to about 9 %. The heights come from SRTM elevation,
  smoothed over about 50 m so the satellite data's noise doesn't make bumps.
  The surrounding hills are a terrain mesh from the same data.
- **Buildings and side streets are real** OpenStreetMap footprints. Where the
  map has no building height, the building gets 2–5 floors.
- **Some things are the game's, not the town's.** The 14 m road width, kerbs
  and barriers are there so the car has room to slide. The racing line rounds
  each junction corner to at least a ~20 m radius.

### How the track was built

The scripts in `scripts/` turn map data into `src/track/maalot.json`:

1. **Download the town** with one OpenStreetMap API request:
   `curl -A "street-racer-prototype" -o map.osm "https://api.openstreetmap.org/api/0.6/map?bbox=35.245,33.005,35.295,33.030"`
2. **Fetch elevation:** `python3 scripts/fetch_elevation.py <folder>` writes
   `<folder>/elevation.json`. It takes about 40 requests to the free
   OpenTopoData SRTM service.
3. **Build the track:**
   `python3 scripts/osm_to_track.py map.osm <folder>/elevation.json scripts/maalot_route.json src/track/maalot.json`

The route is stored as OpenStreetMap node IDs in `scripts/maalot_route.json`.
It was chosen by tracing the loops formed by the main roads around each
neighbourhood (the faces of the road graph), then rejecting any loop that
overlaps itself or is too long or short. The script then:

- smooths the corners;
- puts the start line on the straightest 160 m;
- samples heights along the road;
- keeps the buildings and streets near the route.

The original invented circuit, Harbour Loop, is still in `src/track/track.ts`
(`HARBOUR_LOOP`).

### What the town looks like, and why

It's set on a clear afternoon. Ma'alot is mostly pale stone and plaster
apartment blocks, so:

- **Buildings** are the real footprints. Small ones get red-tiled roofs; flat
  roofs carry the solar water heaters you see across Israel.
- **Facades** have aluminium windows with roller shutters and the occasional
  air conditioner.
- **Trees** are Aleppo pines, cypresses and olives, placed inside the map's
  real woods, parks and orchards, plus street trees.
- **Streets** have red-and-white painted kerbs, a raised pavement and
  railings. The pavement is a real 12 cm kerb step the tyres feel.
- **Signs** are blue trilingual street signs in Hebrew, Arabic and English,
  at the real street names along the route. The start gantry carries the
  town's name in all three languages.
- **The ground** is coloured by 10 m Sentinel-2 satellite imagery, downloaded
  with `python3 scripts/fetch_satellite.py src/track/maalot.json public/sat`.

The sun casts real-time shadows, and car paint and glass reflect the sky.

### Google's real 3D city (paused)

An experiment streamed Google Photorealistic 3D Tiles around the circuit
(`src/render/googleCity.ts`). It isn't wired into the game for now. Where the
street is cut into the hillside, the real terrain kept colliding with the
game's road, and it could crash. The code stays in the repository for a later
attempt; the build no longer includes a Google key.

### Free photo-scanned assets

To look more real, the town uses a few CC0 (public domain) assets from
[Poly Haven](https://polyhaven.com), listed in `public/assets/polyhaven/LICENSE.txt`:

| Asset | Used for |
| --- | --- |
| Kloofendal 48d Partly Cloudy (Pure Sky), 2K HDRI | The sky you see; the lighting and reflections on the cars; the sun's direction (found as the brightest point of the photo, so shadows match the sky); the haze colour |
| Asphalt 02 | Road surface: colour under the lane paint, plus normal and roughness maps |
| Pavement 02 | Paved pavements |
| Clay Roof Tiles 02 | Red-tiled roofs |
| Beige Wall 001, Sandstone Blocks 05 | Surface relief on plaster and stone facades |

They add about 15 MB and stream in after the game starts, so the page opens at
once and swaps them in as they arrive.

What I looked at but left out:
- **Poly Haven's photo-scanned trees.** They are 0.3–7.8 million triangles
  each, far too heavy for a browser game.
- **Their street lamp.** It's 30,000 triangles, which is too costly across
  76 lamps.
- **Free realistic car models.** Those are almost all of real branded cars,
  so the cars stay procedural.

**Credits.**
- Map data © OpenStreetMap contributors, available under the Open Database
  Licence (ODbL), <https://www.openstreetmap.org/copyright>.
- Elevation: NASA SRTM, via OpenTopoData.
- Imagery: Sentinel-2 cloudless 2016 by EOX IT Services GmbH,
  <https://s2maps.eu>, CC BY 4.0. Contains modified Copernicus Sentinel data.

- Sky, road, pavement, roof and wall textures: Poly Haven (CC0).

The game shows the map and imagery credits at the bottom of the screen.

## Run it

```bash
npm install
npm run dev        # http://localhost:5180
npm test           # physics checks, including a robot driver lapping every preset
npm run build      # static build in dist/
```

Node 18+ is fine. Uses Vite, TypeScript (strict) and three.js. No physics engine:
the vehicle, tyre, drivetrain and rigid body are all in `src/physics/` for you to read.

### Controls

| Key | Action |
| --- | --- |
| W / ↑ | Throttle |
| S / ↓ | Brake. Hold it at a standstill to engage reverse (automatic) |
| A D / ← → | Steer |
| Space | Handbrake (also dips the clutch) |
| E / Q | Shift up / down (manual mode) |
| M | Automatic / manual gearbox |
| H | Steering help on/off (see below) |
| V | Traction control on/off |
| N | Sound on/off |
| T | Telemetry overlay |
| C | Camera: chase, far chase, bonnet, wheel view |
| R | Put the car back on the road |
| G | Back to the garage |
| Esc / P | Pause menu |

A gamepad works too: right trigger throttle, left trigger brake, left stick steer,
A/B handbrake, RB/LB shift, Y camera, X telemetry, Back reset, Start pause.

## How the car works

One physics step (`Vehicle.step` in `src/physics/vehicle.ts`) does this, 240 times a second:

```
1. Suspension   4 rays down the struts → spring + damper + bump stop force
2. Anti-roll    left/right difference in strut length → extra force per corner
3. Tyres        contact-patch velocity → slip ratio & slip angle → tyre forces
4. Drivetrain   engine → clutch → gearbox → differential → brakes → wheel spin
5. Aero         drag, front/rear downforce, gravity
6. Integrate    rigid body (6 degrees of freedom), then wall collisions
```

### Fixed timestep

Physics runs at a fixed 240 Hz (`src/physics/constants.ts`), separate from the
frame rate. `main.ts` keeps an accumulator and runs as many steps as real time
needs, then draws the car interpolated between the last two states. The
simulation is deterministic: the same inputs always give the same result
(there is a test for it).

### Rigid body (`src/physics/rigidBody.ts`)

The body origin is the centre of gravity. Forces applied away from it create
torque (τ = r × F). Rotation is integrated in the body frame, where the inertia
tensor is diagonal (pitch, yaw, roll moments in `carSpec.ts`).

### Suspension (raycast)

Each corner casts a ray from the strut top along the body's down axis. The
distance to the road gives the strut length, and:

- **Spring:** `F = k · (free length − length)`. The free length is chosen so
  the car sits at the ride height you set.
- **Damper:** `F = −c · strut speed`, with separate bump and rebound rates.
- **Bump stop:** a stiff, progressive rubber stop once travel runs out. Lowering
  the car on the perch eats bump travel, so a slammed car rides on its bump stops.
- **Anti-roll bar:** `F = k_arb · (right length − left length)`, pushing the
  compressed side up and the other down.

Wheels are massless vertically (no unsprung mass), which is the usual
simplification for raycast vehicles.

### Weight transfer

There is no special code for weight transfer. The tyre forces act at the
contact patch, at road level, while the mass sits at the CG, above it. That
offset makes the body pitch and roll, which compresses some springs and extends
others, so the loads change. Lower the CG or widen the track and the transfer
shrinks, without any extra rule.

### Tyres (`src/physics/tyre.ts`)

1. **Slips.** The contact patch velocity is split into rolling (`vx`) and
   sideways (`vy`) parts in the wheel's own frame (steer and toe included).
   - slip ratio κ = (ω·R − vx) / |vx|
   - slip angle α = atan(vy / |vx|)
2. **Relaxation.** Slip doesn't appear instantly. It builds up over a
   relaxation length, solved with implicit Euler so it stays stable at a
   standstill. At very low speed the relaxed slip acts like a spring, which
   holds the car still on the brakes.
3. **Force curve.** A normalised Pacejka Magic Formula shape:
   `F = D·sin(C·atan(B·ρ))`, where ρ = slip / peak slip and B is chosen so the
   peak sits at ρ = 1. `C` sets how much grip remains when fully sliding (about 85 %).
4. **Combined slip.** Both slips are normalised by their peak and combined into
   one length, so the tyre works inside a friction ellipse. Wheelspin costs
   cornering grip, which is how a drift works.
5. **Load sensitivity.** μ falls as load rises (`loadedMu`). Two tyres sharing
   a load grip better than one tyre carrying it all, so weight transfer costs
   total grip.
6. **Camber.** The model measures the wheel's lean against the road, including
   body roll. Three effects:
   - Leaning slightly into the cornering force helps (about 2.5° is best).
   - Leaning far from that hurts lateral grip.
   - Any lean hurts braking and traction grip, because the tyre stands on its edge.
   - A leaning tyre also pushes towards its lean (camber thrust).

### Drivetrain (`src/physics/drivetrain.ts`)

- **Engine.** A torque curve, an idle controller, engine braking (friction) and
  a rev limiter (fuel cut).
- **Gearbox.** Six speeds plus reverse. In automatic, upshifts check road speed
  as well as rpm, so wheelspin doesn't trigger a shift.
- **One rule for every coupling: impulse with a cap.** Clutch, differential and
  brakes all work the same way. Each step, compute the angular impulse that
  would make the two sides spin at the same speed, then clamp it to what the
  part can carry:
  `J = clamp((ω_a − ω_b) / (1/I_a + 1/I_b), ±capacity·dt)`.
  Below its capacity the part behaves rigidly; above it, it slips.
  - **Clutch.** An automatic clutch slips on launch (it bites at higher rpm
    with more throttle) and locks once engine and gearbox speeds match.
  - **Differential.** Open (no lock), clutch LSD (lock = preload + on/off-power
    % × drive torque), or welded (always locked).
  - **Brakes.** Friction can slow a wheel to zero but never reverse it.

### Driver aids (`src/game/driverAids.ts`)

These shape your inputs only, never the physics:

- Keyboard pedals ramp in over about 0.15 s and the steering moves at a finite rate.
- **Steering help** (H to toggle):
  - With no input, the front wheels follow the direction the front axle is
    travelling. That's roughly what caster self-alignment does, and it lets
    you catch slides.
  - Full input asks for the tyres' peak slip angle rather than full lock.
  - Turn it off to steer the wheels directly.

## How tuning reaches the physics

`src/tuning/derive.ts` converts garage units into physics parameters. Every
stance setting changes a number the simulation uses:

| Garage setting | Physics effect |
| --- | --- |
| Ride height | Static strut length → CG height (less weight transfer), bump travel left before the stop, rake |
| Camber F/R | Wheel lean at the road → lateral grip factor, longitudinal grip factor, camber thrust |
| Wheel offset | Track width → load transfer per g, collision width, fitment (poke/tuck) |
| Rim diameter / width, tyre width / sidewall | Tyre radius (gearing and ride height), wheel inertia, μ and load capacity, peak slip angle, relaxation length, stretch penalty |
| Springs, dampers, anti-roll bars | Ride frequency, damping ratio, roll stiffness split → which axle saturates first |
| Toe | Wheel heading → tyres pre-loaded against each other (stability vs drag), turn-in |
| Differential | Open / LSD (preload, power, coast) / welded |
| Front lip, rear wing | Downforce at each axle and extra drag |
| Paint, wheels, livery | Looks only |

### The handling readout (`src/tuning/analysis.ts`)

The garage computes a steady-state estimate with the **same tyre functions**:

1. Load transfer is split between the axles by roll stiffness.
2. Body roll changes the camber at the road.
3. The model finds the lateral g at which the front or rear axle saturates first.
   Front first means understeer; rear first means oversteer.

It also shows CG height, roll per g, ride frequency, damping ratio, bump travel,
fitment and gearing. After every change, "Last change" lists exactly which
numbers moved.

### Does it actually change the driving?

`npm test` drives a simple robot around Ma'alot-Tarshiha with each preset,
pacing corners at 75 % of the garage estimate. If it gets wedged against a
barrier, it puts the car back on the road like a player pressing R.

| Preset | Garage max lat g | Robot best lap | Barrier hits | 0–100 km/h |
| --- | --- | --- | --- | --- |
| Street grip | 0.99 | 108.6 s | 0 | 6.1 s |
| Stock | 0.94 | 111.0 s | 0 | 6.5 s |
| Drift | 0.92 | 111.5 s | 0 | 6.5 s |
| Show stance | 0.68 | 193.6 s | 23 | 10.2 s |

The slammed Show stance car rides on its bump stops over the real crests and
dips, so it loses grip exactly where the hills load and unload the suspension.

Other checks in the tests:

- 100–0 km/h in about 44 m.
- A steady circle at about 0.9 g.
- The drift setup holds a 15–35° slide on part throttle after a handbrake flick.

## Where to tweak

| What | File |
| --- | --- |
| The cars: mass, weight split, inertia, engine curve, gears, brakes, tyres, stock setup | `src/tuning/carSpec.ts` |
| Car body shapes (side profile, width, cabin, lights) | `src/render/carBody.ts` |
| The town by day: sun, sky, buildings, trees, signs | `src/render/dayTown.ts` |
| Garage units → physics, tyre size/stretch rules, wheel inertia, aero values | `src/tuning/derive.ts` |
| Presets and stock tune | `src/tuning/tune.ts` |
| Garage control ranges and hints | `src/tuning/controls.ts` |
| Tyre curve, combined slip, load sensitivity, camber | `src/physics/tyre.ts` |
| Suspension, tyre forces, aero, walls | `src/physics/vehicle.ts` |
| Engine, clutch, gearbox, differential | `src/physics/drivetrain.ts` |
| Physics rate | `src/physics/constants.ts` (`PHYSICS_HZ`) |
| Steering help, traction control, pedal ramps | `src/game/driverAids.ts` |
| Track surface: bumps, kerbs, walls, widths | `src/track/track.ts` |
| Ma'alot route, corner smoothing, height smoothing | `scripts/maalot_route.json`, `scripts/osm_to_track.py` |
| Hills around the circuit (blend near the road) | `src/track/terrain.ts` |

In dev builds the app is exposed as `window.apex`. For example, run
`apex.vehicle.wheels[2]` in the browser console to inspect the rear-left wheel live.

## Project layout

```
src/
  physics/   rigid body, tyre, drivetrain, vehicle, ground interface (no DOM, no three.js scene)
  tuning/    car spec, tune + presets, derive (tune → physics), analysis (handling readout)
  track/     circuits (Ma'alot-Tarshiha data, Harbour Loop), (s, lateral) queries, hills, terrain
  render/    daytime town, garage, car bodies and wheels, camera (night Harbour Loop kept)
  game/      input, driver aids, lap timer + ghost
  ui/        garage panels, HUD, telemetry canvas
tests/       physics, track, lap and drift checks
scripts/     OpenStreetMap + elevation → track file
```

## Known simplifications

- Wheels have no vertical mass, and the tyre has no vertical stiffness.
- No suspension geometry beyond a camber-gain coefficient: no roll centres,
  bump steer or caster.
- Brakes have no ABS, and the engine has no turbo lag.
- Walls are the only collisions, and the road surface is a height field. The
  road is level across its width; the real streets' camber and cross-slope
  aren't modelled.
- The garage readout is steady-state only. Toe, the diff and damping show up
  only when you drive.
- No AI opponents. The ghost of your best lap is the opponent, and it
  remembers which setup drove it.
