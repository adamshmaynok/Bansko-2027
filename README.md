# Apex Lab: street dynamics prototype

A small browser prototype for learning how car physics and a tuning garage fit
together. You tune an invented JDM-style coupe in the garage, take it to a night
circuit, and watch the telemetry to see why it behaves the way it does.

Everything here is original: the KR-20 coupe, the Harbour Loop circuit, the
city and the UI. The visuals are deliberately simple low-poly; the effort went
into the vehicle model and the link from tuning to handling.

**Play it online:** https://adamshmaynok.github.io/street-racer-prototype/
(a desktop browser with a keyboard or gamepad; there are no touch controls).

### Publishing updates

Every push to `main` runs the tests, builds the game and republishes the site
(`.github/workflows/deploy.yml`). If a test fails, the live site keeps the
previous version. See the **Actions** tab on GitHub for progress, usually
1–2 minutes.

```bash
git add -A && git commit -m "Describe the change" && git push
```

![Garage](docs/garage.jpg)
![Track with telemetry](docs/track-telemetry.jpg)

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

`npm test` drives a simple robot around Harbour Loop with each preset, pacing
corners at 85 % of the garage estimate:

| Preset | Garage max lat g | Robot best lap | 0–100 km/h |
| --- | --- | --- | --- |
| Stock | 0.94 | 54.1 s | 6.5 s |
| Street grip | 0.99 | 52.7 s | 6.1 s |
| Drift | 0.92 | 54.4 s | 6.5 s |
| Show stance | 0.68 | 65.5 s | 10.2 s |

Other checks in the tests:

- 100–0 km/h in about 44 m.
- A steady circle at about 0.9 g.
- The drift setup holds a 15–35° slide on part throttle after a handbrake flick.

## Where to tweak

| What | File |
| --- | --- |
| Base car: mass, weight split, inertia, engine curve, gears, brakes, tyre compound | `src/tuning/carSpec.ts` |
| Garage units → physics, tyre size/stretch rules, wheel inertia, aero values | `src/tuning/derive.ts` |
| Presets and stock tune | `src/tuning/tune.ts` |
| Garage control ranges and hints | `src/tuning/controls.ts` |
| Tyre curve, combined slip, load sensitivity, camber | `src/physics/tyre.ts` |
| Suspension, tyre forces, aero, walls | `src/physics/vehicle.ts` |
| Engine, clutch, gearbox, differential | `src/physics/drivetrain.ts` |
| Physics rate | `src/physics/constants.ts` (`PHYSICS_HZ`) |
| Steering help, pedal ramps | `src/game/driverAids.ts` |
| Track layout (spline points), bumps, kerbs, walls | `src/track/track.ts` |

In dev builds the app is exposed as `window.apex`. For example, run
`apex.vehicle.wheels[2]` in the browser console to inspect the rear-left wheel live.

## Project layout

```
src/
  physics/   rigid body, tyre, drivetrain, vehicle, ground interface (no DOM, no three.js scene)
  tuning/    car spec, tune + presets, derive (tune → physics), analysis (handling readout)
  track/     Harbour Loop spline, (s, lateral) queries, surface and walls
  render/    night city, garage, car and wheel models, camera
  game/      input, driver aids, lap timer + ghost
  ui/        garage panels, HUD, telemetry canvas
tests/       physics, track, lap and drift checks
```

## Known simplifications

- Wheels have no vertical mass, and the tyre has no vertical stiffness.
- No suspension geometry beyond a camber-gain coefficient: no roll centres,
  bump steer or caster.
- Brakes have no ABS, and the engine has no turbo lag.
- Walls are the only collisions, and the road surface is a height field.
- The garage readout is steady-state only. Toe, the diff and damping show up
  only when you drive.
- One car, one track, no AI opponents. The ghost of your best lap is the
  opponent, and it remembers which setup drove it.
