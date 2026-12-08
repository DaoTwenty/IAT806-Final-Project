"""The building blocks of the soundscape patch: controls, envelopes, timers, filters, buses."""
import os

from pdwriter import Canvas

HERE = os.path.dirname(os.path.abspath(__file__))

NATURE = """drone swells surf sub whales droplets river leafwind breeze birds marimba crickets cicadas
breath howl sand dune bells glints aurora horn rumble cars highway trains crowd towers rhythm pump
crackle ringmod glitch rain thunder""".split()
# the second set (instruments.py): ritual, voice, signal, machine, wild, harbour
MORE = """strings bowls gongs gamelan temple kalimba chimes bamboo musicbox udu waterphone
throat choir organ harp glasspad hurdy shepard
sonar morse whistlers bleeps pulsar dust
acid dub thud poly steam neon tape works
ice mud lava frogs wolves gulls bees roarer
halyard foghorn buoy""".split()
LAYERS = NATURE + MORE
FX = "underwater radio crush drift chop echo shimmer".split()
DRONE = "brightness reverb air detune movement richness pulse swells foley rhythm sparkle echo grit tempo".split()
MIX = "drone swells ambience events rhythm texture weather notes".split()
MAP = "cloudy elevation rivers points height change rail".split()
AXES = "urban cold".split()

# each layer's loudness, set by measuring it alone at full level (web/measure.mjs writes the file)
GAIN = {}
GAIN_FILE = os.path.join(HERE, "gains.txt")
if os.path.exists(GAIN_FILE):
    for line in open(GAIN_FILE):
        if line.strip() and not line.startswith("#"):
            k, v = line.split()[:2]
            GAIN[k] = float(v)


def gain(name):
    return f"*~ {GAIN.get(name, 0.2):.4g}"


ENGINE = Canvas("city-engine")


# ------------------------------------------------------------------ building blocks
def section(name, *notes):
    c = Canvas(name)
    for n in notes:
        c.note(n)
    ENGINE.sub(c)
    return c


def mul(c, a, b):
    return c.o("*~", a, b)


def ctl(c, name, k=1.0, add=0.0):
    """a control value × k + add (numbers)"""
    b = c.o(f"r {name}")
    if k != 1.0:
        b = c.o(f"* {k}", b)
    return c.o(f"+ {add}", b) if add else b


def glide(c, src, ms=80):
    """number -> smooth signal"""
    return c.o("line~", c.o(f"pack f {ms}", src))


def level(c, name, k=1.0, add=0.0, ms=80):
    return glide(c, ctl(c, name, k, add), ms)


def layer(c, name):
    return level(c, f"layer-{name}", ms=150)


def env(c, trig, *segs):
    """bang -> envelope: (target, ms) one after the other"""
    parts, t = [], 0
    for v, ms in segs:
        parts.append(f"{v} {ms} {t}" if t else f"{v} {ms}" if ms else f"{v}")
        t += ms
    return c.o("vline~", c.m(", ".join(parts), trig))


def lfo(c, rate):
    """a slow sine, 0 to 1"""
    return c.o("+~ 0.5", c.o("*~ 0.5", c.o(f"osc~ {rate}")))


def gusts(c, a=0.13, b=0.071):
    """a slowly wandering 0 to 1, from two slow sines"""
    return c.o("+~ 0.5", c.o("*~ 0.25", [c.o(f"osc~ {a}"), c.o(f"osc~ {b}")]))


def tri(c, freq):
    """a triangle wave (soft, hollow)"""
    return c.o("-~ 1", c.o("*~ 4", c.o("abs~", c.o("-~ 0.5", c.o("phasor~", freq)))))


def saw(c, freq):
    return c.o("-~ 0.5", c.o("phasor~", freq))


def pink(c, side="a"):
    return c.o(f"r~ pink-{side}")


def lowpass(c, sig, freq, q=1):
    """resonant low-pass; freq is a signal"""
    return (c.o(f"vcf~ {q}", sig, freq), 1)


def bandpass(c, sig, freq, q=1):
    return (c.o(f"vcf~ {q}", sig, freq), 0)


def every(c, rate, base, spread, weight=None):
    """bangs at random times: (base to base + spread) ms × (1.6 − rate), sooner when the layer is strong;
    and once about a second after the layer comes up, so a rare sound is heard on arrival"""
    s = Canvas("every")
    s.note(f"bang every {base} to {base + spread} ms, sooner when {rate} is high")
    go = s.o("t b", s.o("loadbang"))
    r = s.o(f"random {spread}", go)
    t = s.o("* 1", s.o(f"+ {base}", r), ctl(s, rate, -1, 1.6))
    if weight:
        t = s.o("* 1", t, ctl(s, weight, -0.8, 1.2))
    bangs = [s.o("delay 1000", t)]
    if c.name in LAYERS:
        up = s.o("sel 1", s.o("change", s.o("> 0.15", s.o(f"r layer-{c.name}"))))
        bangs.append(s.o("delay 900", s.o("+ 600", s.o("random 600", up))))
    tt = s.o("t b b", bangs)
    s.wire((tt, 1), go)
    s.o("outlet", tt)
    return c.sub(s)


def chance(c, trig, rate, k, add):
    """bang -> the bang passes with probability rate × k + add (percent)"""
    s = Canvas("chance")
    r = s.o("random 100", s.o("inlet"))
    s.o("outlet", s.o("sel 1", s.o("< 50", r, ctl(s, rate, k, add))))
    return c.sub(s, trig)


def pick(c, trig, k):
    """bang -> one of the four chord notes at random, as a frequency × k"""
    s = Canvas("pick-note")
    s.note(f"a random chord note, frequency x {k}")
    sl = s.o("sel 0 1 2 3", s.o("random 4", s.o("inlet")))
    s.o("outlet", s.o(f"* {k}", [s.o("float", (sl, i), s.o(f"r f{i}")) for i in range(4)]))
    return c.sub(s, trig)


def pick_scale(c, trig, k):
    """bang -> one of the seven scale notes at random, as a frequency × k"""
    s = Canvas("pick-scale")
    s.note(f"a random scale note, frequency x {k}")
    sl = s.o("sel 0 1 2 3 4 5 6", s.o("random 7", s.o("inlet")))
    s.o("outlet", s.o(f"* {k}", [s.o("float", (sl, i), s.o(f"r s{i}")) for i in range(7)]))
    return c.sub(s, trig)


def struck(c, trig, f, *partials):
    """a struck thing: one sine per partial (ratio, loudness, attack ms, decay ms); f is a number"""
    return c.o("+~", [c.o("*~", c.o("osc~", c.o(f"* {r}", f)), env(c, trig, (a, up), (0, down))) for r, a, up, down in partials])


def fm(c, f, ratio, index):
    """two-sine FM: f a signal, index a signal"""
    return c.o("osc~", c.o("+~", f, mul(c, mul(c, c.o("osc~", c.o(f"*~ {ratio}", f)), f), index)))


def beat(c, sixteenths, *also):
    """bangs every so many 16ths, on the shared clock"""
    return c.o("sel 0", c.o(f"% {sixteenths}", c.o("r step")))


def echo(c, name, sig, ms, feedback, tone=2500):
    """a repeating echo; ms a number or a box giving one"""
    tap = c.o(f"delread~ {name} {ms}") if isinstance(ms, (int, float)) else c.o(f"delread~ {name} 400", ms)
    c.o(f"delwrite~ {name} 3200", [sig, c.o(f"lop~ {tone}", c.o(f"*~ {feedback}", tap))])
    return c.o("+~", sig, tap)


def rand(c, trig, lo, span):
    return c.o(f"+ {lo}", c.o(f"random {span}", trig))


def pan(c, trig, sig):
    """a random place left to right at each event"""
    t = c.o("t f f", c.o("/ 100", c.o("random 100", trig)))
    inv = c.o("+ 1", c.o("* -1", (t, 1)))
    return c.o("*~ 0.5", sig, inv), c.o("*~ 0.5", sig, t)


def sway(c, sig, rate):
    """slowly moving left to right"""
    p = lfo(c, rate)
    return mul(c, sig, c.o("+~ 1", c.o("*~ -1", p))), mul(c, sig, p)


def out(c, bus, left, right=None, send=0.0):
    """into a mix bus, and some of it into the reverb"""
    mono = right is None
    right = left if mono else right
    c.o(f"throw~ {bus}-l", left)
    c.o(f"throw~ {bus}-r", right)
    if send:
        c.o(f"throw~ {bus}-s", c.o(f"*~ {send}", left if mono else [left, right]))


def voice(c, name, sig):
    """× the layer's level from the page × its measured gain"""
    return c.o(gain(name), mul(c, sig, layer(c, name)))
