#!/usr/bin/env python3
"""Build the soundscape for Pure Data (vanilla, no add-ons), played by the map.

  city-engine.pd   the whole sound: one subpatch per layer, the notes, the mix and the reverb.
                   web/build.mjs compiles it for the page with WebPd, so it only uses objects
                   WebPd knows.
  city.pd          the same engine in desktop Pd: OSC in on UDP port 9000 (from serve.py).

Everything enters the engine through [r city-in], as the OSC address split into words:
  layer surf 0.5 / drone tempo 80 / drone notes 48 55 64 71 / mix master 0.7 / axis urban 0.2
  map rail 0.1 / note melody 64 90 300 / note perc knock 0.8 / transport play 1 ...

    python3 make_city.py
"""
import os

from blocks import *  # noqa: F403

# ------------------------------------------------------------------ what comes in
SHAPES = "water trees fields town bare snow road flow edge circle place".split()     # one soft instrument per kind of thing on the map that plays notes

c = section("in", "everything from the map arrives here, e.g. layer surf 0.5 - and goes to the sounds by name")
groups = {"layer": LAYERS, "drone": DRONE + ["notes", "scale"], "mix": MIX + ["master", "reverb", "wobble"], "map": MAP, "axis": AXES,
          "note": ["melody", "bass", "arp", "perc", "step"] + [k + v for k in SHAPES for v in ("", "2")], "fx": FX, "transport": ["play"], "rhythm": ["source"], "notes": ["on"]}
top = c.o("route " + " ".join(groups), c.o("r city-in"))
for gi, (g, names) in enumerate(groups.items()):
    s = Canvas(g)
    rt = s.o("route " + " ".join(names), s.o("inlet"))
    for i, n in enumerate(names):
        s.o(f"s {g}-{n}", (rt, i))
    c.sub(s, (top, gi))

c = section("start", "a calm coast until the map sends its own values")
start = {f"layer {k}": v for k, v in dict(drone=0.5, surf=0.6, swells=0.5, droplets=0.4, leafwind=0.3, birds=0.3, sub=0.4).items()}
start.update({"drone brightness": 0.4, "drone reverb": 0.5, "drone air": 0.2, "drone detune": 0.2, "drone movement": 0.3, "drone richness": 0.4,
              "drone pulse": 0.2, "drone swells": 0.5, "drone foley": 0.4, "drone rhythm": 0.3, "drone sparkle": 0.3, "drone echo": 0.4, "drone grit": 0.15})
start.update({f"mix {k}": 1 for k in MIX + ["reverb"]})
start.update({f"fx {k}": 0 for k in FX})
start.update({"mix master": 0.7, "mix wobble": 0, "transport play": 1, "notes on": 1, "rhythm source": 0})
lb = c.o("loadbang")
to = c.o("s city-in")
items = [f"{k} {v}" for k, v in start.items()] + ["drone tempo 80", "drone notes 48 55 64 71", "drone scale 48 50 52 55 57 59 62"]
for i in range(0, len(items), 6):
    c.wire(c.m(", ".join(items[i:i + 6]), lb), to)

c = section("clock", "the one clock every rhythm follows: step, in 16ths", "the page's steps (note step) when they come, else its own metro at the tempo")
ps = c.o("t f b b", c.o("r note-step"))
own = c.o("metro 187", [c.m("1", [c.o("loadbang"), c.o("delay 700", (ps, 1))]), c.m("0", (ps, 2))], c.o("r sixteenth"))
n = c.o("float", own)
c.wire(c.o("% 3360", c.o("+ 1", n)), n, 1)
c.o("s step", [n, ps])

c = section("shared", "chord notes as frequencies (f0 to f3), the scale (s0 to s6), the length of a 16th, two pink noises")
u = c.o("unpack f f f f", c.o("r drone-notes"))
for i in range(4):
    c.o(f"s f{i}", c.o("mtof", (u, i)))
u = c.o("unpack f f f f f f f", c.o("r drone-scale"))
for i in range(7):
    c.o(f"s s{i}", c.o("mtof", (u, i)))
t = c.o("t b f", c.o("max 30", c.o("r drone-tempo")))
c.o("s sixteenth", c.o("/ 80", c.m("15000", t), (t, 1)))
for side in "ab":
    n = c.o("noise~")
    c.o(f"s~ pink-{side}", c.o("*~ 0.2", [c.o("rpole~ 0.99765", c.o("*~ 0.099", n)), c.o("rpole~ 0.963", c.o("*~ 0.2965", n)),
                                        c.o("rpole~ 0.57", c.o("*~ 1.0527", n)), c.o("*~ 0.1848", n)]))

# ------------------------------------------------------------------ the chord
c = section("drone", "four voices of paired saws, a little detuned left and right, through a moving low-pass", "in the city it pumps on every 8th")
wob = c.o("+~ 1", mul(c, c.o("osc~ 0.37"), level(c, "mix-wobble", 0.012)))
rich = level(c, "drone-richness")
det = c.o("r drone-detune")
left, right = [], []
for i in range(4):
    f = mul(c, glide(c, c.o(f"r f{i}"), 1200), wob)
    a = saw(c, f)
    b = saw(c, c.o("*~ 1", f, c.o("+ 1.001", c.o(f"* {0.012 if i % 2 == 0 else -0.009}", det))))
    if i >= 2:
        a, b = mul(c, a, rich), mul(c, b, rich)
    left.append(a)
    right.append(b)
bt = c.o("t f f", c.o("r drone-brightness"))
cut = glide(c, c.o("+ 140", c.o("* 3400", c.o("*", bt, (bt, 1)))))
sweep = mul(c, c.o("osc~ 0.1", ctl(c, "drone-movement", 0.35, 0.02)), level(c, "drone-movement", 0.5))
cut = mul(c, cut, c.o("+~ 1", sweep))
fl, fr = lowpass(c, left, cut, 1.6), lowpass(c, right, cut, 1.6)
eighth = beat(c, 2)
dip = c.o("+~ 1", c.o("*~ -1", env(c, eighth, (0.15, 5), (1, 220))))
pump = c.o("+~ 1", c.o("*~ -0.9", mul(c, dip, layer(c, "pump"))))
amp = mul(c, pump, layer(c, "drone"))
out(c, "drone", c.o(gain("drone"), mul(c, fl, amp)), c.o(gain("drone"), mul(c, fr, amp)), 0.3)
c.o("s~ drone-raw", [fl, fr])

c = section("swells", "the chord an octave up blooms and fades at random times")
t = every(c, "drone-swells", 9000, 14000)
e = env(c, t, (1, 6000), (0.6, 3000), (0, 8000))
s = c.o("+~", [tri(c, c.o("* 2", c.o(f"r f{i}"))) for i in (1, 2, 3)])
s = lowpass(c, s, c.o("+~ 300", c.o("*~ 2200", e)), 1.2)
out(c, "swells", *sway(c, voice(c, "swells", mul(c, s, e)), 0.07), 0.5)

# ------------------------------------------------------------------ water
c = section("surf", "two waves of noise, left and right, brighter and louder at the crest")
lv = layer(c, "surf")
w = []
for side, rate in (("a", 0.085), ("b", 0.061)):
    x = lfo(c, rate)
    crest = mul(c, x, x)
    s = lowpass(c, pink(c, side), c.o("+~ 250", c.o("*~ 2200", crest)), 1)
    w.append(c.o(gain("surf"), mul(c, mul(c, s, c.o("+~ 0.06", crest)), lv)))
out(c, "ambience", c.o("+~", w[0], c.o("*~ 0.35", w[1])), c.o("+~", w[1], c.o("*~ 0.35", w[0])), 0.15)

c = section("sub", "the root an octave down, breathing slowly")
s = mul(c, c.o("osc~", glide(c, c.o("* 0.5", c.o("r f0")), 1500)), c.o("+~ 0.3", gusts(c, 0.05, 0.031)))
out(c, "ambience", voice(c, "sub", s))

c = section("whales", "a long call gliding to a chord note, with vibrato, deep in the reverb")
t = every(c, "drone-foley", 5000, 9000, "layer-whales")
f = c.o("+~", glide(c, pick(c, t, 1), 2500), c.o("*~ 5", c.o("osc~ 4.5")))
s = c.o("lop~ 1200", mul(c, tri(c, f), env(c, t, (0.5, 1500), (0.4, 2500), (0, 3500))))
out(c, "events", *pan(c, t, voice(c, "whales", s)), 0.9)

c = section("droplets", "short falling sines")
t = every(c, "drone-foley", 900, 5000)
f = c.o("vline~", c.m("$1, 350 90", rand(c, t, 900, 1800)))
out(c, "events", *pan(c, t, voice(c, "droplets", mul(c, c.o("osc~", f), env(c, t, (0.6, 1), (0, 140))))), 0.6)

c = section("river", "a babbling stream: many quick rising blips, over a little moving water")
t = every(c, "map-rivers", 25, 120)
p = c.o("t f f", rand(c, t, 300, 700))
f = c.o("vline~", c.m("$1, $2 30", c.o("pack f f", p, c.o("* 1.6", (p, 1)))))
s = mul(c, c.o("osc~", f), env(c, t, (0.3, 1), (0, 35)))
bed = c.o("*~ 0.5", mul(c, c.o("bp~ 1100 1.2", pink(c, "b")), c.o("+~ 0.4", gusts(c, 1.3, 2.1))))
out(c, "ambience", *sway(c, voice(c, "river", c.o("+~", s, bed)), 0.1), 0.2)

# ------------------------------------------------------------------ forest and fields
c = section("leafwind", "wind in leaves: bright noise that gusts, its colour moving with the gust")
gu = gusts(c)
s = bandpass(c, c.o("noise~"), c.o("+~ 1300", c.o("*~ 2400", gu)), 1)
s = mul(c, mul(c, s, c.o("+~ 0.1", gu)), level(c, "drone-air", 0.6, 0.4))
out(c, "ambience", *sway(c, voice(c, "leafwind", s), 0.05), 0.2)

c = section("breeze", "a soft low breeze over fields")
s = mul(c, c.o("lop~ 600", c.o("lop~ 900", pink(c, "a"))), c.o("+~ 0.15", gusts(c, 0.09, 0.043)))
out(c, "ambience", *sway(c, voice(c, "breeze", s), 0.04), 0.15)

c = section("birds", "a call is three quick chirps, each a random sweep with a warble")
t = every(c, "drone-foley", 1200, 6000, "layer-birds")
b = c.o("t b b b", t)
ch = c.o("t b b b", [b, c.o("delay 110", (b, 1)), c.o("delay 230", (b, 2))])
f = c.o("vline~", c.m("$1, $2 70", c.o("pack f f", rand(c, (ch, 1), 2200, 2500), rand(c, (ch, 2), 2200, 2500))))
f = c.o("+~", f, c.o("*~ 180", c.o("osc~ 35")))
out(c, "events", *pan(c, t, voice(c, "birds", mul(c, c.o("osc~", f), env(c, ch, (0.35, 6), (0.25, 50), (0, 40))))), 0.5)

c = section("marimba", "a wooden bar on a chord note")
t = every(c, "drone-rhythm", 500, 2200, "layer-marimba")
f = pick(c, t, 2)
s = c.o("+~", mul(c, c.o("osc~", f), env(c, t, (0.7, 2), (0, 900))), mul(c, c.o("osc~", c.o("* 3.93", f)), env(c, t, (0.3, 1), (0, 120))))
out(c, "events", *pan(c, t, voice(c, "marimba", s)), 0.5)

c = section("crickets", "two high tones buzzing about 30 times a second, in groups")
lv = layer(c, "crickets")
w = []
for car, buzz, grp in ((4400, 29, 1.7), (4870, 33, 1.3)):
    gate = c.o("lop~ 40", c.o("clip~ 0 1", c.o("*~ 8", c.o("-~ 0.3", c.o(f"osc~ {grp}")))))
    w.append(c.o(gain("crickets"), mul(c, mul(c, mul(c, c.o(f"osc~ {car}"), lfo(c, buzz)), gate), lv)))
out(c, "ambience", c.o("+~", w[0], c.o("*~ 0.3", w[1])), c.o("+~", w[1], c.o("*~ 0.3", w[0])), 0.2)

c = section("cicadas", "a rasping high tone that swells and fades (warm forests)")
s = mul(c, mul(c, c.o("osc~ 5200"), c.o("phasor~ 190")), c.o("clip~ 0 1", c.o("*~ 1.5", c.o("osc~ 0.09"))))
out(c, "ambience", *sway(c, voice(c, "cicadas", s), 0.06), 0.3)

c = section("breath", "once every two bars the land breathes: noise around a chord note")
t = beat(c, 32)
s = bandpass(c, pink(c, "b"), glide(c, pick(c, t, 4), 20), 14)
out(c, "ambience", voice(c, "breath", mul(c, s, env(c, t, (0.8, 900), (0, 2200)))), None, 0.5)

# ------------------------------------------------------------------ desert, ice, mountains
c = section("howl", "wind through a narrow band that wanders up and down")
t = every(c, "drone-air", 1500, 3000)
f = glide(c, rand(c, t, 280, 600), 2500)
n = c.o("noise~")
s = c.o("+~", bandpass(c, n, f, 18), c.o("*~ 0.5", bandpass(c, n, c.o("*~ 1.51", f), 24)))
s = mul(c, mul(c, s, c.o("+~ 0.15", gusts(c, 0.11, 0.047))), level(c, "drone-air", 0.8, 0.3))
out(c, "ambience", *sway(c, voice(c, "howl", s), 0.04), 0.4)

c = section("sand", "tiny high grains of noise over a thin hiss")
t = every(c, "drone-air", 40, 260)
n = c.o("hip~ 5000", c.o("noise~"))
s = c.o("+~", mul(c, n, env(c, t, (0.4, 2), (0, 18))), c.o("*~ 0.05", mul(c, n, gusts(c, 0.17, 0.09))))
out(c, "ambience", *sway(c, voice(c, "sand", s), 0.13))

c = section("dune", "the singing dune: two low tones slowly beating")
f = c.o("r f0")
s = c.o("+~", [c.o("osc~", c.o("* 0.5", f)), c.o("osc~", c.o("+ 0.7", c.o("* 0.5", f)))], c.o("*~ 0.3", c.o("osc~", c.o("+ 0.4", f))))
out(c, "ambience", voice(c, "dune", mul(c, s, c.o("+~ 0.2", gusts(c, 0.03, 0.017)))), None, 0.4)

c = section("bells", "rare long bells on the chord")
t = every(c, "drone-pulse", 6000, 10000, "layer-bells")
f = pick(c, t, 2)
s = c.o("+~", [mul(c, c.o("osc~", f), env(c, t, (0.5, 4), (0, 6000))), mul(c, c.o("osc~", c.o("* 2.76", f)), env(c, t, (0.18, 2), (0, 2600)))],
        mul(c, c.o("osc~", c.o("* 5.4", f)), env(c, t, (0.07, 1), (0, 900))))
out(c, "events", *pan(c, t, voice(c, "bells", s)), 0.8)

c = section("glints", "high pings on the chord")
t = every(c, "drone-sparkle", 500, 3500)
out(c, "events", *pan(c, t, voice(c, "glints", mul(c, c.o("osc~", pick(c, t, 8)), env(c, t, (0.5, 3), (0, 700))))), 0.9)

c = section("aurora", "three high chord tones shimmering very slowly, far from the equator")
s = c.o("+~", [mul(c, c.o("osc~", c.o("* 4", c.o(f"r f{i}"))), gusts(c, r, round(r * 0.61, 4))) for i, r in ((1, 0.11), (2, 0.07), (3, 0.13))])
out(c, "ambience", *sway(c, voice(c, "aurora", s), 0.03), 0.9)

c = section("horn", "a low mountain horn with a canyon echo, more often with higher peaks in view")
t = chance(c, every(c, "map-elevation", 7000, 14000), "map-elevation", 220, 0)
f = glide(c, pick(c, t, 0.5), 400)
s = mul(c, c.o("lop~ 700", c.o("lop~ 500", saw(c, f))), env(c, t, (0.35, 1200), (0.3, 1800), (0, 2500)))
tap = c.o("delread~ canyon 720")
c.o("delwrite~ canyon 1000", [s, c.o("lop~ 1500", c.o("*~ 0.55", tap))])
out(c, "events", voice(c, "horn", c.o("+~", s, tap)), None, 0.6)

# ------------------------------------------------------------------ city
c = section("rumble", "low city rumble and mains hum")
s = c.o("+~", c.o("lop~ 90", c.o("lop~ 140", c.o("*~ 3", c.o("noise~")))), c.o("*~ 0.03", [c.o("osc~ 60"), c.o("osc~ 120"), c.o("osc~ 180")]))
out(c, "ambience", voice(c, "rumble", s))

c = section("cars", "a car passes: noise rising then falling, crossing from one side to the other")
t = every(c, "drone-foley", 900, 4000, "layer-cars")
s = bandpass(c, pink(c, "a"), env(c, t, (500, 0), (1500, 1300), (380, 1500)), 1.4)
s = voice(c, "cars", mul(c, s, env(c, t, (0.7, 1300), (0, 1500))))
way = c.o("sel 0 1", c.o("random 2", t))
p = c.o("vline~", [c.m("0, 1 2800", way), c.m("1, 0 2800", (way, 1))])
out(c, "events", mul(c, s, c.o("+~ 1", c.o("*~ -1", p))), mul(c, s, p), 0.2)

c = section("highway", "a low wash of far traffic")
s = mul(c, c.o("lop~ 420", c.o("lop~ 600", pink(c, "b"))), c.o("+~ 0.2", gusts(c, 0.21, 0.13)))
out(c, "ambience", *sway(c, voice(c, "highway", s), 0.06), 0.1)

c = section("trains", "two metal clacks, 140 ms apart")
t = every(c, "drone-rhythm", 1200, 3000, "layer-trains")
b = c.o("t b b", t)
s = c.o("bp~ 1300 12", mul(c, c.o("noise~"), env(c, [b, c.o("delay 140", (b, 1))], (1, 0), (0, 40))))
out(c, "events", *pan(c, t, voice(c, "trains", s)), 0.3)

c = section("crowd", "a murmur of voices: noise through three wandering vowel bands")
s = []
for f0, r in ((550, 3.1), (1250, 4.7), (2500, 2.3)):
    f = glide(c, rand(c, every(c, "map-points", 120, 300), int(f0 * 0.7), int(f0 * 0.6)), 90)
    s.append(mul(c, bandpass(c, pink(c, "a"), f, 7), gusts(c, r, round(r * 1.37, 3))))
out(c, "ambience", *sway(c, voice(c, "crowd", c.o("+~", s)), 0.05), 0.3)

c = section("towers", "noise ringing between tall buildings (a comb), taller rings higher")
tap = c.o("delread~ towers 8", ctl(c, "map-height", -6, 9))
c.o("delwrite~ towers 50", [c.o("lop~ 900", c.o("*~ 0.3", pink(c, "b"))), c.o("lop~ 6000", c.o("*~ 0.93", tap))])
out(c, "texture", *sway(c, voice(c, "towers", tap), 0.08), 0.4)

c = section("crackle", "rare clicks, more with grit")
cl = c.o("clip~ 0 1", c.o("*~ 2000", c.o("-~ 0.9992", c.o("noise~"), ctl(c, "drone-grit", -0.0016, 0.9998))))
out(c, "texture", voice(c, "crackle", c.o("lop~ 5000", mul(c, cl, c.o("noise~")))))

c = section("ringmod", "the drone ring-modulated by a wandering low tone")
t = every(c, "drone-grit", 3000, 6000)
s = mul(c, c.o("r~ drone-raw"), c.o("osc~", glide(c, rand(c, t, 40, 150), 1500)))
out(c, "texture", voice(c, "ringmod", mul(c, s, level(c, "drone-grit"))), None, 0.3)

c = section("glitch", "short crushed stutters of the drone, where the land changed since 2017")
t = chance(c, every(c, "map-change", 1500, 5000), "map-change", 180, 8)
h = c.o("samphold~", c.o("*~ 8", c.o("r~ drone-raw")), c.o("phasor~ 5200"))
s = c.o("-~", h, c.o("wrap~", h))
s = mul(c, s, env(c, t, (1, 1), (1, 68), (0, 1), (0, 40), (1, 1), (1, 50), (0, 2)))
out(c, "texture", *pan(c, t, voice(c, "glitch", s)), 0.2)

# ------------------------------------------------------------------ weather
c = section("rain", "drops (rare bright clicks) over a soft wash")
d = mul(c, c.o("clip~ 0 1", c.o("*~ 300", c.o("-~ 0.995", c.o("noise~")))), c.o("noise~"))
s = c.o("+~", c.o("hip~ 2500", d), c.o("*~ 0.35", c.o("lop~ 2600", c.o("hip~ 400", pink(c, "a")))))
out(c, "weather", *sway(c, voice(c, "rain", s), 0.02), 0.15)

c = section("thunder", "far thunder, only when it is quite cloudy")
t = chance(c, every(c, "map-cloudy", 9000, 22000, "map-cloudy"), "map-cloudy", 140, -50)
s = mul(c, c.o("lop~ 110", c.o("lop~ 160", c.o("*~ 4", c.o("noise~")))), env(c, t, (0.9, 250), (0.35, 900), (0.6, 500), (0, 5500)))
out(c, "weather", voice(c, "thunder", s), None, 0.6)

# ------------------------------------------------------------------ one-shots: the city's random rhythm, and the map's hits
HITS = "knock tick rustle tink glass clack drop".split()
c = section("rhythm", "random one-shots on a 16-step grid (when the page's rhythm source is random or both)")
st = c.o("% 16", c.o("spigot", c.o("r step"), c.o("r rhythm-source")))
for kind, steps, k, add, vel in (("knock", (0, 6, 10), 25, 75, 1), ("tick", tuple(range(0, 16, 2)), 50, 40, 0.9), ("rustle", tuple(range(16)), 55, 10, 0.7),
                                 ("tink", (3, 11), 50, 45, 0.7), ("glass", (14,), 40, 60, 0.7)):
    sl = c.o("sel " + " ".join(map(str, steps)), st)
    c.o(f"s shot-{kind}", c.m(str(vel), chance(c, c.o("t b", [(sl, i) for i in range(len(steps))]), "drone-rhythm", k, add)))


def strike(c, src, attack, decay):
    """number (velocity) -> a quick envelope"""
    return c.o("vline~", c.m(f"$1 {attack}, 0 {decay} {attack}" if attack else f"$1, 0 {decay}", src))


def one_shots(c, src):
    """the one-shot sounds; src: name -> where its velocity comes from"""
    b = [mul(c, c.o("osc~", c.o("vline~", c.m("760, 240 18", src["knock"]))), strike(c, src["knock"], 0, 90)),
         c.o("*~ 1.6", mul(c, c.o("bp~ 7200 3", c.o("noise~")), strike(c, src["tick"], 0, 12))),
         c.o("*~ 0.4", mul(c, c.o("hip~ 4500", c.o("noise~")), strike(c, src["rustle"], 4, 50))),
         c.o("*~ 0.2", mul(c, [c.o("osc~ 2300"), c.o("osc~ 3535")], strike(c, src["tink"], 0, 220))),
         c.o("*~ 0.2", mul(c, [c.o("osc~ 1760"), c.o("*~ 0.4", c.o("osc~ 4858"))], strike(c, src["glass"], 0, 450)))]
    if "clack" in src:
        b.append(c.o("*~ 3", c.o("bp~ 1300 12", mul(c, c.o("noise~"), strike(c, src["clack"], 0, 40)))))
        b.append(c.o("*~ 0.5", mul(c, c.o("osc~", c.o("vline~", c.m("1900, 420 90", src["drop"]))), strike(c, src["drop"], 1, 140))))
    return c.o("+~", b)


c = section("shots", "the one-shot sounds of the random rhythm")
s = voice(c, "rhythm", one_shots(c, {k: c.o(f"r shot-{k}") for k in HITS[:5]}))
out(c, "rhythm", *sway(c, s, 0.19), 0.12)
c.o("s~ shots-echo", s)

c = section("hits", "the same sounds, played by what the sweep crosses on the map:", "knock major road, tick road, rustle path, clack rail, drop river, glass boundary, tink airport or ferry")
rt = c.o("route " + " ".join(HITS), c.o("r note-perc"))
s = one_shots(c, {k: (rt, i) for i, k in enumerate(HITS)})
s = c.o(gain("hits"), mul(c, s, level(c, "notes-on", ms=200)))
out(c, "notes", *sway(c, s, 0.23), 0.2)
c.o("s~ hits-echo", s)

c = section("pingpong", "echo of the one-shots: dotted 8th left, dotted quarter right")
six = c.o("r sixteenth")
t1, t2 = c.o("delread~ pingpong 300", c.o("* 3", six)), c.o("delread~ pingpong 600", c.o("* 6", six))
c.o("delwrite~ pingpong 3100", [c.o("r~ shots-echo"), c.o("r~ hits-echo"), c.o("lop~ 3000", c.o("*~ 0.3", t2, ctl(c, "drone-echo", 0.5, 0.1)))])
out(c, "rhythm", c.o("*~ 0.4", t1), c.o("*~ 0.4", t2))


# ------------------------------------------------------------------ notes from the map
def note_in(c, name, attack, sustain, release):
    """pitch velocity length-ms -> (frequency number, envelope)"""
    u = c.o("unpack f f f", c.o(f"r note-{name}"))
    v = c.o("t f f", c.o("/ 127", (u, 1)))
    pk = c.o("pack f f f f", v, c.o(f"* {sustain}", (v, 1)), (u, 2), c.o(f"+ {attack}", (u, 2)))
    return c.o("mtof", u), c.o("vline~", c.m(f"$1 {attack}, $2 $3 {attack}, 0 {release} $4", pk))


def note_voice(c, name, sig):
    return c.o(gain(name), mul(c, sig, level(c, "notes-on", ms=200)))


c = section("melody", "the top edge of the land: a soft tone, a triangle in the city, a glass partial in the cold")
f, e = note_in(c, "melody", 40, 0.6, 700)
f = mul(c, glide(c, f, 60), c.o("+~ 1", c.o("*~ 0.004", c.o("osc~ 4.8"))))
city, cold = level(c, "axis-urban", ms=300), level(c, "axis-cold", ms=300)
s = c.o("+~", [mul(c, c.o("osc~", f), c.o("+~ 1", c.o("*~ -0.7", city))), mul(c, tri(c, f), c.o("*~ 0.6", city))],
        mul(c, c.o("osc~", c.o("*~ 4", f)), c.o("*~ 0.15", cold)))
out(c, "notes", *sway(c, note_voice(c, "melody", mul(c, c.o("lop~ 2400", s), e)), 0.11), 0.7)

c = section("bass", "the lowest edge of the land: a sine with a little saw")
f, e = note_in(c, "bass", 40, 0.6, 600)
f = glide(c, f, 70)
out(c, "notes", note_voice(c, "bass", mul(c, c.o("lop~ 420", [c.o("osc~", f), c.o("*~ 0.3", saw(c, f))]), e)), None, 0.05)

c = section("arp", "places and points entering the sweep: a small bell with a dotted-8th echo")
u = c.o("unpack f f f", c.o("r note-arp"))
f = c.o("mtof", u)
e = c.o("vline~", c.m("$1 4, 0 1800 4", c.o("/ 127", (u, 1))))
s = note_voice(c, "arp", mul(c, [c.o("osc~", f), c.o("*~ 0.3", c.o("osc~", c.o("* 2.76", f)))], e))
tap = c.o("delread~ arp 375", c.o("* 3", c.o("r sixteenth")))
c.o("delwrite~ arp 1600", [s, c.o("*~ 0.4", tap)])
out(c, "notes", *sway(c, c.o("+~", s, c.o("*~ 0.7", tap)), 0.17), 0.7)

for kind in SHAPES:
    for v in ("", "2"):
        c = section(kind + v, "a shape on the map, when the sweep reaches it: " + dict(water="a round drop of glass", trees="wood, struck softly",
                    fields="a muted pluck", town="dull metal", bare="breath through a pipe", snow="a high thin glass",
                    road="a soft bow, following the road", flow="a glassy breath, following the river", edge="a low breath, along the edge of snow, forest or desert", circle="a small wooden bowl: a round field, a crater", place="a small far bell: an airport, a stadium, a big roof")[kind])
        u = c.o("unpack f f f", c.o(f"r note-{kind}{v}"))
        f, pk = c.o("mtof", u), c.o("pack f f", c.o("/ 127", (u, 1)), (u, 2))
        ring = lambda up: c.o("vline~", c.m(f"$1 {up}, 0 $2 {up}", pk))
        tick = lambda ms: c.o("vline~", c.m(f"$1 2, 0 {ms} 2", pk))
        sine = lambda r: c.o("osc~", c.o(f"* {r}", f))
        if kind == "water":
            s = c.o("+~", mul(c, sine(1), ring(10)), c.o("*~ 0.2", mul(c, sine(2.01), tick(260))))
        elif kind == "trees":
            s = c.o("+~", mul(c, sine(1), tick(420)), c.o("*~ 0.25", mul(c, sine(3.9), tick(60))))
        elif kind == "fields":
            s = mul(c, c.o("lop~ 900", tri(c, c.o("sig~", f))), ring(6))
        elif kind == "town":
            s = mul(c, c.o("lop~ 1200", [sine(0.5), c.o("*~ 0.4", sine(1.19)), c.o("*~ 0.25", sine(2.37))]), tick(520))
        elif kind == "bare":
            s = mul(c, c.o("*~ 4", bandpass(c, c.o("noise~"), c.o("sig~", f), 28)), ring(140))
        elif kind == "road":
            s = mul(c, c.o("lop~ 900", [tri(c, c.o("sig~", c.o(f"* {r}", f))) for r in (0.9975, 1.0025)]), ring(130))
        elif kind == "flow":
            s = c.o("+~", mul(c, c.o("+~", sine(0.998), sine(1.003)), ring(180)), c.o("*~ 0.15", mul(c, sine(3.01), ring(60))))
        elif kind == "edge":
            s = c.o("+~", mul(c, sine(0.5), ring(220)), c.o("*~ 0.5", mul(c, sine(1.004), ring(260))))
        elif kind == "circle":
            s = c.o("+~", mul(c, sine(1), tick(1100)), c.o("*~ 0.2", mul(c, sine(2.7), tick(140))))
        elif kind == "place":
            s = c.o("+~", mul(c, sine(1), c.o("vline~", c.m("$1 4, 0 3200 4", pk))), c.o("*~ 0.22", mul(c, c.o("+~", sine(2.76), c.o("*~ 0.4", sine(5.4))), tick(900))))
        else:
            s = c.o("+~", mul(c, sine(2), ring(40)), c.o("*~ 0.12", mul(c, sine(5.4), tick(300))))
        out(c, "notes", *sway(c, c.o(gain(kind), mul(c, s, level(c, "notes-on", ms=200))), 0.13 if v else 0.09), 0.7 if kind in ("road", "flow", "edge", "circle", "place") else 0.55)

# ------------------------------------------------------------------ the second set of instruments
import instruments  # noqa: E402,F401  (adds its sections to the engine)

# ------------------------------------------------------------------ mix, space, out
c = section("mix", "each group of sounds has a bus (left, right, reverb send) and a level from the page")
for b in MIX:
    g = level(c, f"mix-{b}")
    for side, to in (("l", "out-l"), ("r", "out-r"), ("s", "space")):
        bus = c.o(f"catch~ {b}-{side}")
        if b in ("ambience", "weather"):
            bus = c.o("lop~ 2200", bus)           # wind, surf and rain without the hiss
        c.o(f"throw~ {to}", mul(c, bus, g))

c = section("space", "the reverb: two all-passes, then eight delay lines that feed each other, darker at each turn", "water, trees and mountains make it longer")
x = c.o("hip~ 60", [c.o("catch~ space"), c.o("r~ shimmer")])
for i, ms in enumerate((11.3, 17.9)):
    tap = c.o(f"delread~ ap{i} {ms}")
    w = c.o("+~", x, c.o("*~ 0.6", tap))
    c.o(f"delwrite~ ap{i} 40", w)
    x = c.o("+~", tap, c.o("*~ -0.6", w))
fb = glide(c, c.o("clip 0 0.95", c.o("+ 0.7", c.o("* 0.25", c.o("r drone-reverb")))))
times = (31.7, 37.9, 43.3, 53.1, 61.7, 71.9, 83.3, 97.1)
taps = [c.o("lop~ 4200", c.o(f"delread~ room{i} {ms}")) for i, ms in enumerate(times)]
others = c.o("*~ -0.25", taps)
for i, tp in enumerate(taps):
    c.o(f"delwrite~ room{i} 120", [x, mul(c, c.o("+~", tp, others), fb)])
c.o("s~ room", taps[:4])
wet = mul(c, level(c, "drone-reverb", 0.45, 0.1), level(c, "mix-reverb"))
c.o("throw~ out-l", mul(c, [taps[i] for i in (0, 2, 4, 6)], wet))
c.o("throw~ out-r", mul(c, [taps[i] for i in (1, 3, 5, 7)], wet))

c = section("shimmer", "the room an octave higher, fed back into the reverb: two reading heads that approach the writing one (fx shimmer)")
c.o("delwrite~ shim 120", c.o("*~ 0.5", c.o("r~ room")))
ph = c.o("phasor~ 11")
heads = []
for half in (0, 0.5):
    p = c.o("wrap~", c.o(f"+~ {half}", ph))
    win = c.o("+~ 0.5", c.o("*~ -0.5", c.o("cos~", p)))
    heads.append(mul(c, c.o("delread4~ shim", c.o("+~ 92", c.o("*~ -90.909", p))), win))
c.o("s~ shimmer", mul(c, c.o("clip~ -0.12 0.12", c.o("*~ 0.2", c.o("lop~ 5000", heads))), level(c, "fx-shimmer")))  # kept small: it feeds back

c = section("fx", "effects over everything (all off at 0): drift (tape), crush, radio, underwater, chop, echo")
gate = c.o("vline~", c.m("1 4, 0 60 $1", c.o("* 0.45", c.o("float", beat(c, 1), c.o("r sixteenth")))))
chop = level(c, "fx-chop")
chop = c.o("+~ 1", c.o("*~ -1", mul(c, chop, c.o("+~ 1", c.o("*~ -1", gate)))))
drift = level(c, "fx-drift")
wow = c.o("+~ 14", mul(c, c.o("+~", c.o("*~ 8", c.o("osc~ 0.31")), c.o("*~ 0.5", c.o("osc~ 5.3"))), drift))
wet = c.o("clip~ 0 1", c.o("*~ 5", drift))
crush, radio = level(c, "fx-crush"), level(c, "fx-radio")
hold = c.o("phasor~ 3600")
uw = c.o("t f f", c.o("+ 1", c.o("* -1", c.o("clip 0 1", c.o("r fx-underwater")))))
uw = c.o("+ 260", c.o("* 19000", c.o("*", uw, c.o("t f", c.o("*", (uw, 1), (uw, 1))))))
six = c.o("r sixteenth")
for side, n in (("l", 6), ("r", 8)):
    s = c.o("catch~ out-" + side)
    c.o(f"delwrite~ tape-{side} 60", s)
    d = c.o(f"delread4~ tape-{side}", wow)
    s = c.o("+~", s, mul(c, c.o("-~", d, s), wet))
    g = c.o("samphold~", c.o("*~ 24", s), hold)
    g = c.o("*~ 0.0417", c.o("-~", g, c.o("wrap~", g)))
    s = c.o("+~", s, mul(c, c.o("-~", g, s), crush))
    r = c.o("*~ 0.5", c.o("bp~ 1500 1.1", c.o("clip~ -0.5 0.5", c.o("*~ 5", s))))
    s = c.o("+~", s, mul(c, c.o("-~", r, s), radio))
    s = c.o("lop~ 19000", c.o("lop~ 19000", s, uw), uw)
    s = mul(c, s, chop)
    tap = c.o(f"delread~ big-{side} 600", c.o(f"* {n}", six))
    c.o(f"delwrite~ big-{side} 4100", c.o("+~", mul(c, s, level(c, "fx-echo", 0.7)), c.o("lop~ 2600", c.o("hip~ 150", c.o("*~ 0.55", tap)))))
    c.o(f"throw~ main-{side}", c.o("+~", s, tap))

c = section("out", "master level, play / stop fade, and a soft limit (x - x^3 / 3)")
ma = mul(c, level(c, "mix-master"), level(c, "transport-play", ms=400))
ends = []
for side in "lr":
    v = c.o("clip~ -1 1", mul(c, c.o("hip~ 18", c.o(f"catch~ main-{side}")), ma))
    cube = c.o("*~ -0.3333", mul(c, mul(c, v, v), v))
    ends.append(c.o("*~ 1.4", c.o("+~", v, cube)))
c.o("dac~", *ends)

# ------------------------------------------------------------------ files
ENGINE.notes = ["CITY SOUNDSCAPE ENGINE - one subpatch per sound (click one to look inside).", "The web page plays this patch (compiled by WebPd), and city.pd plays it in Pd."]
ENGINE.save(os.path.join(HERE, "city-engine.pd"))

m = Canvas("city")
m.notes = ["CITY SOUNDSCAPE in Pure Data, played by the map: run python3 serve.py, open the page, and tick Send OSC.",
           "The map's values arrive on UDP port 9000. Audio switches on by itself. The page can also play the sound without Pd."]
m.o("s city-in", m.o("list trim", m.o("oscparse", m.o("netreceive -u -b 9000"))))
m.o("s pd", m.m("dsp 1", m.o("delay 200", m.o("loadbang"))))
m.o("city-engine")
m.save(os.path.join(HERE, "city.pd"))


def count(cv):
    return sum(1 + (count(b.child) if b.child else 0) for b in cv.boxes)


print(f"city-engine.pd: {count(ENGINE)} boxes in {len(ENGINE.boxes)} sections; city.pd")
