"""The second set of sounds: ritual metal and strings, voices, signals, machines, wild things, a harbour.
Each is a section of the engine with its own level (/layer/<name>), like the first set."""
from blocks import *  # noqa: F403


def ratio(c, num, f):
    """num / f (numbers)"""
    t = c.o("t b f", f)
    return c.o("/ 1", c.m(str(num), t), (t, 1))


def curve(c, src):
    """a ramp in natural-log units -> a frequency (so glides are even to the ear)"""
    return c.o("exp~", src)


# ================================================================== ritual: metal, wood, strings
c = section("strings", "three plucked strings (a burst of noise going round a short delay), like a koto")
v = []
for i, k in enumerate((1, 2, 1)):
    t = every(c, "drone-foley", 500 + 250 * i, 2600, "layer-strings")
    f = c.o("clip 60 520", pick_scale(c, t, k))
    burst = c.o("lop~ 3800", mul(c, c.o("noise~"), env(c, t, (0.9, 1), (0.9, 5), (0, 2))))
    tap = c.o(f"delread4~ string{i} 5", ratio(c, 1000, f))
    c.o(f"delwrite~ string{i} 30", [burst, c.o("*~ 0.993", c.o("lop~ 5200", tap))])
    v.append(tap)
g = layer(c, "strings")
L = c.o(gain("strings"), mul(c, c.o("+~", v[0], c.o("*~ 0.6", v[1])), g))
R = c.o(gain("strings"), mul(c, c.o("+~", v[2], c.o("*~ 0.6", v[1])), g))
out(c, "events", L, R, 0.35)

c = section("bowls", "singing bowls: long partials that beat against each other")
t = every(c, "drone-pulse", 3500, 7000, "layer-bowls")
s = struck(c, t, pick_scale(c, t, 2), (1, 0.4, 30, 9000), (1.004, 0.35, 60, 9000), (2.71, 0.2, 15, 5200), (2.725, 0.15, 15, 5000), (5.2, 0.07, 5, 2200))
out(c, "events", *pan(c, t, voice(c, "bowls", s)), 0.5)

c = section("gongs", "a wide low gong that blooms after it is struck")
t = every(c, "drone-pulse", 6000, 9000, "layer-gongs")
f = pick(c, t, 0.5)
s = struck(c, t, f, (1, 0.5, 20, 9000), (1.009, 0.4, 200, 9000), (1.52, 0.3, 350, 6500), (2.03, 0.25, 500, 5500), (2.66, 0.22, 700, 4500), (3.47, 0.18, 900, 3600), (4.9, 0.12, 1100, 2600))
out(c, "events", voice(c, "gongs", s), None, 0.6)

c = section("gamelan", "small bronze keys, two players interlocking, each pair tuned a little apart so it shimmers")
both = []
for who, (n, k, p) in enumerate(((2, 4, 62), (3, 4, 48))):
    t = chance(c, beat(c, n), "drone-rhythm", 30, p)
    both.append(struck(c, t, pick_scale(c, t, k), (1, 0.4, 1, 1100), (1.012, 0.35, 1, 1100), (2.77, 0.15, 1, 300), (5.42, 0.06, 1, 90)))
g = layer(c, "gamelan")
out(c, "events", *(c.o(gain("gamelan"), mul(c, b, g)) for b in both), 0.35)

c = section("temple", "one huge bronze bell, very rarely")
t = every(c, "drone-pulse", 11000, 9000, "layer-temple")
f = c.o("* 0.5", c.o("r f0"))
s = struck(c, t, f, (1, 0.5, 8, 15000), (1.006, 0.45, 30, 14000), (2.0, 0.3, 6, 9000), (2.42, 0.35, 4, 7000), (3.01, 0.2, 3, 5000), (4.23, 0.15, 2, 3000), (6.8, 0.08, 1, 900))
out(c, "events", voice(c, "temple", c.o("+~", s, mul(c, c.o("lop~ 300", c.o("noise~")), env(c, t, (0.9, 1), (0, 90))))), None, 0.6)

c = section("kalimba", "a thumb piano: a soft tine with a buzzing attack")
v = []
for i, n in enumerate((2, 3)):
    t = chance(c, beat(c, n), "drone-rhythm", 30, 38 + 8 * i)
    f = c.o("sig~", pick_scale(c, t, 2 * (i + 1)))
    v.append(mul(c, fm(c, f, 5.43, env(c, t, (2.2, 0), (0, 70))), env(c, t, (0.6, 2), (0, 750))))
g = layer(c, "kalimba")
out(c, "events", *(c.o(gain("kalimba"), mul(c, x, g)) for x in v), 0.3)

c = section("chimes", "metal wind chimes: more wind, more notes")
t = every(c, "drone-air", 130, 1500)
s = struck(c, t, pick_scale(c, t, 8), (1, 0.4, 1, 1900), (2.76, 0.15, 1, 700))
out(c, "events", *pan(c, t, voice(c, "chimes", s)), 0.6)

c = section("bamboo", "hollow bamboo tubes knocking in the wind")
v = []
for i, (lo, span) in enumerate(((380, 260), (620, 420))):
    t = every(c, "drone-air", 160, 1400)
    b = mul(c, c.o("noise~"), env(c, t, (1, 0), (0, 14)))
    v.append(c.o("*~ 6", bandpass(c, b, c.o("sig~", rand(c, t, lo, span)), 28)))
g = layer(c, "bamboo")
out(c, "events", *(c.o(gain("bamboo"), mul(c, x, g)) for x in v), 0.3)

c = section("musicbox", "a music box, a little unsure")
t = chance(c, beat(c, 2), "drone-rhythm", 20, 55)
s = struck(c, t, pick_scale(c, t, 8), (1, 0.4, 1, 1300), (3.02, 0.12, 1, 450), (6.1, 0.06, 1, 120))
out(c, "events", *pan(c, t, voice(c, "musicbox", s)), 0.4)

c = section("udu", "a clay pot drum: low falling tones and a slap")
t = chance(c, beat(c, 1), "drone-rhythm", 35, 18)
p = c.o("t f f", rand(c, t, 95, 150))
f = c.o("vline~", c.m("$1, $2 130", c.o("pack f f", c.o("* 1.5", p), (p, 1))))
s = c.o("+~", mul(c, c.o("osc~", f), env(c, t, (0.9, 2), (0, 260))), mul(c, c.o("bp~ 900 3", c.o("noise~")), env(c, t, (0.5, 0), (0, 18))))
out(c, "rhythm", *pan(c, t, voice(c, "udu", s)), 0.3)

c = section("waterphone", "a bowed metal rod standing in water: uneasy tones that bend")
v = []
for i in range(2):
    t = every(c, "drone-foley", 2200, 4800, "layer-waterphone")
    f = glide(c, rand(c, t, 320 + 180 * i, 700), 1800)
    f = c.o("+~", f, c.o("*~ 14", c.o(f"osc~ {3.1 + i}")))
    e = env(c, t, (0.5, 700), (0, 2600))
    v.append(mul(c, c.o("+~", [c.o("osc~", f), c.o("*~ 0.6", c.o("osc~", c.o("*~ 1.47", f)))], c.o("*~ 0.4", c.o("osc~", c.o("*~ 2.09", f)))), e))
g = layer(c, "waterphone")
out(c, "events", *(c.o(gain("waterphone"), mul(c, x, g)) for x in v), 0.8)

# ================================================================== voices and air
c = section("throat", "overtone singing: one low voice, and a whistle that steps through its harmonics")
f0 = c.o("r f0")
f = mul(c, glide(c, f0, 400), c.o("+~ 1", c.o("*~ 0.006", c.o("osc~ 5.1"))))
src = saw(c, f)
t = every(c, "drone-movement", 260, 900)
n = c.o("* 1", rand(c, t, 5, 8), f0)
s = c.o("+~", [c.o("*~ 0.35", lowpass(c, src, c.o("sig~ 420"), 2)), c.o("*~ 5", bandpass(c, src, glide(c, n, 70), 55))], c.o("*~ 0.3", bandpass(c, src, c.o("sig~ 2600"), 9)))
out(c, "ambience", voice(c, "throat", mul(c, s, c.o("+~ 0.35", gusts(c, 0.09, 0.057)))), None, 0.5)

c = section("choir", "a far choir on the chord, its vowel drifting between oo and ah")
vib = c.o("+~ 1", c.o("*~ 0.005", c.o("osc~ 4.6")))
v = []
for i in range(4):
    f = mul(c, glide(c, c.o("* 2", c.o(f"r f{i}")), 900), vib)
    v += [saw(c, f), saw(c, c.o(f"*~ {1.004 + 0.0015 * i}", f))]
src = c.o("+~", v)
vow = gusts(c, 0.061, 0.037)
s = [c.o(f"*~ {a}", bandpass(c, src, c.o(f"+~ {lo}", c.o(f"*~ {span}", vow)), q)) for lo, span, q, a in ((320, 420, 5, 1), (760, 440, 7, 0.7), (2400, 300, 10, 0.3))]
out(c, "ambience", *sway(c, voice(c, "choir", mul(c, c.o("+~", s), c.o("+~ 0.4", gusts(c, 0.083, 0.049)))), 0.05), 0.8)

c = section("organ", "a pipe organ with a little breath")
v = []
for i in range(4):
    f = c.o(f"r f{i}")
    v += [c.o("osc~", f), c.o("*~ 0.5", c.o("osc~", c.o("* 2.001", f))), c.o("*~ 0.25", c.o("osc~", c.o("* 3", f)))]
s = c.o("+~", v, c.o("*~ 0.6", c.o("bp~ 1800 1", pink(c, "a"))))
out(c, "ambience", voice(c, "organ", mul(c, s, c.o("+~ 0.5", gusts(c, 0.07, 0.041)))), None, 0.6)

c = section("harp", "the wind plays one long string: natural harmonics of the root bloom and fade")
v = []
for i in range(3):
    t = every(c, "drone-air", 700, 2200)
    f = c.o("* 1", rand(c, t, 2, 13), c.o("r f0"))
    v.append(mul(c, c.o("osc~", f), env(c, t, (0.4, 500), (0, 1100 + 300 * i))))
g = layer(c, "harp")
out(c, "ambience", c.o(gain("harp"), mul(c, c.o("+~", v[0], c.o("*~ 0.5", v[1])), g)), c.o(gain("harp"), mul(c, c.o("+~", v[2], c.o("*~ 0.5", v[1])), g)), 0.6)

c = section("glasspad", "a glassy pad whose brightness breathes")
idx = c.o("*~ 1.6", gusts(c, 0.067, 0.11))
v = [fm(c, glide(c, c.o(f"* {k}", c.o(f"r f{i}")), 700), r, idx) for i, k, r in ((0, 2, 2.003), (1, 2, 3.01), (2, 2, 1.002), (3, 4, 2.005))]
g = c.o("*~ 1", layer(c, "glasspad"))
out(c, "ambience", c.o(gain("glasspad"), mul(c, c.o("+~", v[0], v[2]), g)), c.o(gain("glasspad"), mul(c, c.o("+~", v[1], v[3]), g)), 0.5)

c = section("hurdy", "a hurdy-gurdy drone with its buzzing bridge")
a, b = saw(c, glide(c, c.o("* 2", c.o("r f0")), 200)), saw(c, glide(c, c.o("* 2.004", c.o("r f1")), 200))
t = chance(c, beat(c, 2), "drone-rhythm", 30, 40)
buzz = mul(c, c.o("bp~ 2300 3", c.o("clip~ 0.2 0.5", a)), env(c, t, (1.6, 15), (0, 170)))
s = c.o("+~", c.o("bp~ 800 0.8", c.o("+~", a, b)), buzz)
out(c, "ambience", voice(c, "hurdy", s), None, 0.25)

c = section("shepard", "a tone that rises forever: seven octaves climbing together, fading in below and out above")
ph = c.o("phasor~ 0.021")
v = []
for i in range(7):
    p = c.o("wrap~", c.o(f"+~ {i / 7:.5f}", ph))
    v.append(mul(c, c.o("osc~", curve(c, c.o("+~ 3.4", c.o("*~ 4.852", p)))), c.o("+~ 0.5", c.o("*~ -0.5", c.o("cos~", p)))))
out(c, "ambience", *sway(c, voice(c, "shepard", c.o("+~", v)), 0.07), 0.4)

# ================================================================== signals
c = section("sonar", "a ping, and its answers from the dark")
t = every(c, "drone-pulse", 4200, 3000)
s = struck(c, t, c.o("* 8", c.o("r f1")), (1, 0.5, 6, 650), (1.003, 0.3, 6, 900))
out(c, "events", *sway(c, voice(c, "sonar", echo(c, "sonar", s, 870, 0.6, 1600)), 0.09), 0.6)

c = section("morse", "a distant station keying through shortwave static")
t = c.o("metro 92", c.m("1", c.o("loadbang")))
on = c.o("< 56", c.o("random 100", t))
tone = mul(c, c.o("osc~ 782"), glide(c, on, 5))
het = c.o("osc~", glide(c, rand(c, every(c, "drone-air", 1500, 3000), 300, 2200), 2400))
hiss = mul(c, c.o("bp~ 1300 1.5", c.o("noise~")), c.o("+~ 0.2", gusts(c, 0.31, 0.17)))
s = c.o("+~", [mul(c, tone, c.o("+~ 0.2", gusts(c, 0.13, 0.07))), c.o("*~ 0.12", het)], c.o("*~ 0.8", hiss))
out(c, "texture", voice(c, "morse", s), None, 0.1)

c = section("whistlers", "lightning heard by radio from the far side of the planet: long falling whistles and clicks")
v = []
for i in range(2):
    t = every(c, "drone-sparkle", 1300, 4200)
    f = curve(c, c.o("vline~", c.m(f"8.8, {6.1 + 0.3 * i} {1500 + 500 * i}", t)))
    v.append(mul(c, c.o("+~", c.o("osc~", f), c.o("*~ 0.6", bandpass(c, c.o("noise~"), f, 25))), env(c, t, (0.3, 60), (0.2, 900), (0, 700 + 400 * i))))
clicks = mul(c, c.o("clip~ 0 1", c.o("*~ 2000", c.o("-~ 0.9993", c.o("noise~")))), c.o("noise~"))
g = layer(c, "whistlers")
out(c, "events", *(c.o(gain("whistlers"), mul(c, c.o("+~", x, clicks), g)) for x in v), 0.4)

c = section("bleeps", "telemetry: quick runs of tones, then silence")
t = every(c, "drone-rhythm", 45, 90)
f = c.o("* 220", rand(c, t, 2, 12))
on = c.o("clip~ 0 1", c.o("*~ 20", c.o("-~ 0.25", c.o("+~", c.o("osc~ 0.19"), c.o("*~ 0.6", c.o("osc~ 0.43"))))))
s = mul(c, mul(c, c.o("osc~", f), env(c, t, (0.4, 2), (0.4, 24), (0, 10))), on)
out(c, "texture", *sway(c, voice(c, "bleeps", s), 0.21), 0.35)

c = section("pulsar", "a dead star turning: a steady knock of radio, slowly changing strength")
t = c.o("metro 89", c.m("1", c.o("loadbang")))
b = mul(c, c.o("noise~"), env(c, t, (1, 0), (0, 5)))
s = c.o("+~", c.o("*~ 2", c.o("bp~ 420 9", b)), c.o("bp~ 1700 6", b))
out(c, "texture", *sway(c, voice(c, "pulsar", mul(c, s, c.o("+~ 0.15", gusts(c, 0.17, 0.07)))), 0.04), 0.35)

c = section("dust", "a cloud of tiny grains on the scale")
v = []
for i, k in enumerate((4, 8, 4)):
    t = every(c, "drone-sparkle", 25, 130)
    v.append(mul(c, c.o("osc~", pick_scale(c, t, k)), env(c, t, (0.3, 4), (0, 22 + 8 * i))))
g = layer(c, "dust")
out(c, "texture", c.o(gain("dust"), mul(c, c.o("+~", v[0], c.o("*~ 0.5", v[1])), g)), c.o(gain("dust"), mul(c, c.o("+~", v[2], c.o("*~ 0.5", v[1])), g)), 0.6)

# ================================================================== machines
c = section("acid", "a rubbery bass line that keeps changing its mind")
t = chance(c, beat(c, 1), "drone-rhythm", 30, 50)
f = glide(c, pick_scale(c, t, 1), 35)
cut = c.o("+~ 160", mul(c, env(c, t, (1, 3), (0, 190)), c.o("+~ 500", c.o("*~ 2300", lfo(c, 0.043)))))
s = mul(c, lowpass(c, saw(c, f), cut, 7), env(c, t, (0.8, 3), (0.5, 90), (0, 90)))
out(c, "rhythm", voice(c, "acid", s), None, 0.12)

c = section("works", "the city as material, without any pitch: metal dragged somewhere far off, and a few muffled knocks, with long gaps")
t = every(c, "drone-rhythm", 5000, 9000)
rough = c.o("clip~ 0 1", c.o("*~ 9", c.o("lop~ 14", c.o("noise~"))))             # the drag catches and slips
src = mul(c, c.o("noise~"), rough)
drag = c.o("+~", [bandpass(c, src, glide(c, rand(c, t, lo, span), 2600), q) for lo, span, q in ((260, 500, 7), (900, 1300, 11), (2300, 1900, 14))])
out(c, "rhythm", *pan(c, t, voice(c, "works", c.o("*~ 1.5", mul(c, drag, env(c, t, (0.8, 700), (0.3, 900), (0, 1600)))))), 0.7)
k = chance(c, beat(c, 2), "drone-rhythm", 8, 5)
knock = mul(c, bandpass(c, c.o("noise~"), c.o("sig~", rand(c, k, 110, 420)), 4), env(c, k, (1, 2), (0, 130)))
out(c, "rhythm", *pan(c, k, voice(c, "works", c.o("*~ 2", knock))), 0.6)

c = section("dub", "a chord stab dissolving into its own echoes")
t = chance(c, beat(c, 8), "drone-rhythm", 20, 70)
src = c.o("+~", [saw(c, c.o("* 2", c.o(f"r f{i}"))) for i in (0, 1, 2, 3)])
s = mul(c, lowpass(c, src, c.o("+~ 250", mul(c, env(c, t, (1, 4), (0, 260)), c.o("+~ 500", c.o("*~ 1500", lfo(c, 0.031))))), 2.5), env(c, t, (0.8, 4), (0, 280)))
s = c.o("hip~ 160", echo(c, "dub", s, c.o("* 3", c.o("r sixteenth")), 0.68, 1900))
out(c, "rhythm", *sway(c, voice(c, "dub", s), 0.13), 0.45)

c = section("thud", "a deep soft heartbeat")
t = beat(c, 4)
f = c.o("vline~", c.m("120, 46 70", t))
out(c, "rhythm", voice(c, "thud", c.o("lop~ 220", mul(c, c.o("osc~", f), env(c, t, (1, 3), (0, 300))))), None, 0.05)

c = section("poly", "four clocks that never agree: wood blocks every 3, 4, 5 and 7 sixteenths, one per chord note")
v = []
for i, n in enumerate((3, 4, 5, 7)):
    t = beat(c, n)
    v.append(struck(c, t, c.o(f"r f{i}"), (4, 0.4, 1, 120), (10.9, 0.15, 0, 30)))
g = layer(c, "poly")
out(c, "rhythm", c.o(gain("poly"), mul(c, c.o("+~", v[0], v[2]), g)), c.o(gain("poly"), mul(c, c.o("+~", v[1], v[3]), g)), 0.35)

c = section("steam", "valves letting go in rhythm")
t = chance(c, beat(c, 2), "drone-rhythm", 40, 35)
e = c.o("vline~", c.m("1 3, 0 $1 3", rand(c, t, 30, 260)))
out(c, "rhythm", *pan(c, t, voice(c, "steam", mul(c, c.o("hip~ 2600", c.o("noise~")), e))), 0.2)

c = section("neon", "a failing neon sign")
on = glide(c, c.o("< 74", c.o("random 100", every(c, "drone-grit", 40, 420))), 3)
b = c.o("clip~ -0.2 0.2", c.o("*~ 3", [c.o("osc~ 120"), c.o("osc~ 240.3")]))
s = c.o("+~", c.o("bp~ 2900 4", b), c.o("*~ 0.15", b))
out(c, "texture", voice(c, "neon", mul(c, s, on)), None, 0.15)

c = section("tape", "the chord played backwards: it swells out of nothing, and is cut")
t = every(c, "drone-swells", 3800, 5200)
src = c.o("+~", [tri(c, c.o("* 2", c.o(f"r f{i}"))) for i in range(4)], c.o("*~ 1.5", pink(c, "b")))
e = env(c, t, (0.08, 1100), (0.3, 900), (1, 700), (0, 18))
s = mul(c, lowpass(c, src, c.o("+~ 300", c.o("*~ 2800", e)), 1.5), e)
out(c, "swells", *sway(c, voice(c, "tape", s), 0.11), 0.6)

# ================================================================== wild
c = section("ice", "a frozen lake singing: cracks that arrive as falling laser chirps, high sounds first")
v = []
for i in range(2):
    t = every(c, "drone-sparkle", 350, 4200, "layer-ice")
    f = curve(c, c.o("vline~", c.m(f"$1, 5.1 {60 + 70 * i}", c.o("/ 100", rand(c, t, 800, 90)))))
    v.append(mul(c, c.o("osc~", f), env(c, t, (0.7, 0), (0.25, 40), (0, 190 + 160 * i))))
g = layer(c, "ice")
out(c, "events", *(c.o(gain("ice"), mul(c, x, g)) for x in v), 0.8)

c = section("mud", "hot mud: slow fat bubbles")
v = []
for i in range(2):
    t = every(c, "drone-foley", 110, 620)
    p = c.o("t f f", rand(c, t, 85, 190))
    f = c.o("vline~", c.m("$1, $2 75", c.o("pack f f", p, c.o("* 2.3", (p, 1)))))
    v.append(mul(c, c.o("osc~", f), env(c, t, (0.6, 12), (0, 75))))
g = layer(c, "mud")
out(c, "ambience", *(c.o(gain("mud"), mul(c, x, g)) for x in v), 0.15)

c = section("lava", "magma moving under the ground: a deep growl, crust breaking on top")
f = c.o("+~ 41", c.o("*~ 13", c.o("lop~ 5", c.o("*~ 12", c.o("noise~")))))
growl = c.o("lop~ 240", c.o("clip~ -0.6 0.6", c.o("*~ 2", c.o("osc~", f))))
crust = c.o("lop~ 1400", mul(c, c.o("clip~ 0 1", c.o("*~ 900", c.o("-~ 0.9985", c.o("noise~")))), c.o("*~ 4", c.o("noise~"))))
s = c.o("+~", mul(c, growl, c.o("+~ 0.3", gusts(c, 0.19, 0.083))), crust)
out(c, "ambience", voice(c, "lava", s), None, 0.1)

c = section("frogs", "a pond at night, two frogs and their neighbours")
v = []
for i, (hz, rate, ln) in enumerate(((520, 41, 320), (860, 27, 520), (1450, 62, 160))):
    t = every(c, "drone-foley", 500 + 300 * i, 1900, "layer-frogs")
    p = c.o("+~ 1", c.o("*~ -1", c.o(f"phasor~ {rate}")))
    v.append(mul(c, mul(c, [c.o(f"osc~ {hz}"), c.o("*~ 0.5", c.o(f"osc~ {hz * 2.02:.0f}"))], mul(c, p, p)), env(c, t, (0.5, 60), (0.5, ln), (0, 60))))
g = layer(c, "frogs")
out(c, "events", c.o(gain("frogs"), mul(c, c.o("+~", v[0], c.o("*~ 0.4", v[2])), g)), c.o(gain("frogs"), mul(c, c.o("+~", v[1], c.o("*~ 0.4", v[2])), g)), 0.3)

c = section("wolves", "one wolf, then the others answer")
t = every(c, "drone-foley", 9000, 11000, "layer-wolves")
v = []
for i, (wait, k) in enumerate(((0, 1), (900, 1.19), (2100, 0.84))):
    w = c.o(f"delay {wait}", t) if wait else t
    f = c.o("vline~", c.m(f"{300 * k:.0f}, {590 * k:.0f} 750, {610 * k:.0f} 1500 750, {340 * k:.0f} 1100 2250", w))
    f = c.o("+~", f, c.o("*~ 7", c.o(f"osc~ {4.3 + i * 0.7:.1f}")))
    v.append(mul(c, c.o("+~", c.o("osc~", f), c.o("*~ 0.35", tri(c, c.o("*~ 2", f)))), env(c, w, (0.5, 400), (0.4, 1900), (0, 1100))))
g = layer(c, "wolves")
out(c, "events", c.o(gain("wolves"), mul(c, c.o("+~", v[0], c.o("*~ 0.4", v[1])), g)), c.o(gain("wolves"), mul(c, c.o("+~", v[2], c.o("*~ 0.4", v[1])), g)), 0.9)

c = section("gulls", "gulls arguing over the harbour")
t = every(c, "drone-foley", 1600, 5200, "layer-gulls")
tt = c.o("t b b b b", t)
cry = c.o("t b", [tt] + [c.o(f"delay {230 * i + 20}", (tt, i)) for i in (1, 2, 3)])
f = c.o("vline~", c.m("1250, 2150 60, 1900 70 60, 1050 110 130", cry))
s = mul(c, mul(c, c.o("+~", tri(c, f), c.o("*~ 0.5", c.o("osc~", c.o("*~ 2", f)))), c.o("+~ 0.65", c.o("*~ 0.35", c.o("osc~ 88")))), env(c, cry, (0.5, 25), (0.4, 120), (0, 80)))
out(c, "events", *pan(c, t, voice(c, "gulls", s)), 0.5)

c = section("bees", "a hive, very close")
v = []
for i, hz in enumerate((212, 219, 236, 251)):
    f = c.o(f"+~ {hz}", c.o("*~ 9", c.o("+~", c.o(f"osc~ {0.7 + 0.31 * i:.2f}"), c.o(f"osc~ {2.3 + 0.6 * i:.1f}"))))
    v.append(mul(c, saw(c, f), gusts(c, round(0.23 + 0.07 * i, 2), round(0.41 + 0.09 * i, 2))))
g = layer(c, "bees")
out(c, "ambience", *(c.o(gain("bees"), mul(c, c.o("bp~ 750 1", c.o("+~", v[i], v[i + 2])), g)) for i in (0, 1)), 0.1)

c = section("roarer", "a bullroarer: a blade of wood whirled on a cord")
turn = c.o("osc~ 0.9")
f = c.o("+~ 74", c.o("*~ 17", c.o("+~", turn, c.o("*~ 1.2", c.o("osc~ 0.11")))))
s = mul(c, c.o("lop~ 900", mul(c, saw(c, f), c.o("+~ 0.6", c.o("*~ 0.4", c.o("osc~", c.o("*~ 0.31", f)))))), c.o("+~ 0.55", c.o("*~ 0.45", turn)))
out(c, "ambience", *sway(c, voice(c, "roarer", s), 0.9), 0.3)

# ================================================================== harbour
c = section("halyard", "ropes slapping against masts")
t = every(c, "drone-air", 90, 800)
s = struck(c, t, rand(c, t, 1500, 900), (1, 0.4, 0, 130), (1.83, 0.25, 0, 90), (2.9, 0.15, 0, 45))
out(c, "events", *pan(c, t, voice(c, "halyard", s)), 0.35)

c = section("foghorn", "a foghorn, and the coast answering")
t = every(c, "drone-pulse", 9000, 9000, "layer-foghorn")
e = env(c, t, (0.8, 180), (0.8, 1900), (0, 350))
src = c.o("+~", saw(c, c.o("sig~ 87.3")), c.o("*~ 0.8", saw(c, c.o("sig~ 130.6"))))
s = mul(c, lowpass(c, src, c.o("+~ 150", c.o("*~ 420", e)), 1.5), e)
out(c, "events", voice(c, "foghorn", echo(c, "coast", s, 1350, 0.4, 500)), None, 0.5)

c = section("buoy", "a bell buoy in a lazy swell")
t = every(c, "drone-foley", 1100, 2600)
s = struck(c, t, c.o("+ 0", rand(c, t, 612, 14)), (1, 0.4, 1, 2400), (1.19, 0.25, 1, 1900), (2.38, 0.22, 1, 1100), (3.9, 0.1, 0, 420))
out(c, "events", *pan(c, t, voice(c, "buoy", s)), 0.35)
