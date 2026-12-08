#!/usr/bin/env python3
"""Build city_drone.maxpat: a soundscape for Max 8, played by the map's global values.

Five scenes, crossfaded by the land in view (/scene/<name>, weights that add up to 1):
  ocean   surf waves, a deep sub, gliding whale-like calls, droplets
  forest  leaf wind in gusts, bird calls, woody marimba notes, a breath each bar
  meadow  a cricket chorus, a soft breeze
  desert  a howling resonant wind, sand hiss, a beating "singing dune" hum, rare long bells, glints
  city    low rumble and mains hum, passing cars, rhythmic one-shots (knock, tick, rustle, tink,
          glass) with a ping-pong echo, a pumping drone, crackle, ring modulation, train clacks
Under them a chord drone (four voices of paired detuned saws) and chord swells; one reverb.

OSC on UDP port 9000 (from serve.py):
  /scene/ocean /scene/forest /scene/meadow /scene/desert /scene/city    0-1
  /drone/notes  4 MIDI notes        /drone/tempo  BPM (paces the rhythm and the pump)
  /drone/brightness /reverb /air /detune /movement /richness /pulse /swells /foley /rhythm
         /sparkle /echo /grit       0-1 (see js/global.js for how each is made from the map)
  /map/rail                         0-1 (train clacks)

    python3 make_drone.py      # needs maxpylang (pip install maxpylang)
"""
import json
import os

# the sound layers, each with its own level from the page (soundscape.js LAYERS → /layer/<name>)
LAYER_KEYS = ['drone', 'swells', 'surf', 'sub', 'whales', 'droplets', 'river', 'leafwind', 'breeze', 'birds', 'marimba', 'crickets', 'cicadas', 'breath', 'howl', 'sand', 'dune', 'bells', 'glints', 'aurora', 'horn', 'rumble', 'cars', 'highway', 'trains', 'crowd', 'towers', 'rhythm', 'pump', 'crackle', 'ringmod', 'glitch', 'rain', 'thunder']

from maxpylang import MaxPatch

HERE = os.path.dirname(os.path.abspath(__file__))
P = MaxPatch()


def o(text, x, y):
    return P.place(text, starting_pos=[x, y])[0]


def c(a, ai, b, bi):
    P.connect((a.outs[ai], b.ins[bi]))


def note(text, x, y):
    return o("comment " + " ".join(text.split()), x, y)   # single spaces: maxpylang splits on them


note("CITY SOUNDSCAPE - the map's global values arrive as OSC on port 9000 (run python3 serve.py and open the map)", 20, 10)
note("Turn audio on with the speaker at the bottom left (under OUT). Five scenes crossfade with the land in view: ocean / forest / meadow / desert / city.", 20, 30)

# ---------------------------------------------------------------- receive
udp = o("udpreceive 9000", 20, 60)
NAMES = ["/drone/notes", "/drone/brightness", "/drone/reverb", "/drone/air", "/drone/detune", "/drone/movement",
         "/drone/richness", "/drone/pulse", "/drone/tempo", "/drone/swells", "/drone/foley", "/drone/rhythm",
         "/drone/sparkle", "/drone/echo", "/drone/grit",
         "/scene/ocean", "/scene/forest", "/scene/meadow", "/scene/desert", "/scene/city", "/map/rail",
         "/mix/master", "/mix/drone", "/mix/swells", "/mix/ambience", "/mix/events", "/mix/rhythm", "/mix/texture",
         "/mix/weather", "/mix/reverb", "/mix/wobble",
         "/map/cloudy", "/map/elevation", "/map/polar", "/map/rivers", "/map/points", "/map/height", "/map/change",
         "/map/majorRoads", "/transport/play"] + [f"/layer/{k}" for k in LAYER_KEYS] + [
         "/note/melody", "/note/bass", "/note/arp", "/note/perc", "/rhythm/source", "/notes/on", "/mix/notes",
         "/axis/urban", "/axis/green", "/axis/cold", "/midi/max"]
rt = o("route " + " ".join(NAMES), 20, 95)
c(udp, 0, rt, 0)
(NOTES, BRIGHT, REVERB, AIR, DETUNE, MOVE, RICH, PULSE, TEMPO, SWELLS, FOLEY, RHYTHM, SPARKLE, ECHO, GRIT,
 OCEAN, FOREST, MEADOW, DESERT, CITY, RAIL) = range(21)
ix = NAMES.index
CLOUDY, ELEV, POLAR, RIVERS, POINTS, HEIGHT, CHANGE, MAJOR = (ix(f"/map/{k}") for k in
    ("cloudy", "elevation", "polar", "rivers", "points", "height", "change", "majorRoads"))

for i, name in enumerate(NAMES[1:39]):
    x, y = 20 + (i % 19) * 80, 125 + 40 * (i // 19)        # two rows of number boxes (layers: see below)
    fl = o("flonum", x, y)
    c(rt, i + 1, fl, 0)
    note(name[1:].replace("/", " "), x, y + 18)

# defaults when the patch opens (until the map sends its own): a calm coast
lb = o("loadbang", 1550, 12)
dsp_d = o("delay 400", 1460, 12)
dsp_on = o("message ; dsp start", 1460, 37)     # switch Max's audio on when the patch opens
c(lb, 0, dsp_d, 0); c(dsp_d, 0, dsp_on, 0)
DEFAULTS = {NOTES: "48 55 64 71", BRIGHT: "0.4", REVERB: "0.5", AIR: "0.2", DETUNE: "0.2", MOVE: "0.3", RICH: "0.4",
            PULSE: "0.2", TEMPO: "80", SWELLS: "0.5", FOLEY: "0.4", RHYTHM: "0.3", SPARKLE: "0.3", ECHO: "0.4",
            GRIT: "0.15", OCEAN: "0.5", FOREST: "0.3", MEADOW: "0.", DESERT: "0.", CITY: "0.2", RAIL: "0."}
for name in NAMES[21:]:
    DEFAULTS[ix(name)] = ("0.7" if name == "/mix/master" else "1" if name == "/transport/play"
                          else "0." if name in ("/mix/wobble",) or name.startswith(("/map", "/layer", "/axis")) else "1.")
for name in ("/note/melody", "/note/bass", "/note/arp", "/note/perc"):
    DEFAULTS.pop(ix(name))           # notes have no default: they only come from the page
DEFAULTS[ix("/rhythm/source")] = "0"
DEFAULTS[ix("/notes/on")] = "1"
DEFAULTS[ix("/midi/max")] = "0"            # MIDI out from Max only when asked (else macOS's GM synth plays piano)
# a calm coast until the map sends its own levels
for k, v in {"drone": 0.5, "surf": 0.6, "swells": 0.5, "droplets": 0.4, "leafwind": 0.3, "birds": 0.3, "sub": 0.4}.items():
    DEFAULTS[ix(f"/layer/{k}")] = str(v)
defaults = {}
for i, (k, v) in enumerate(DEFAULTS.items()):
    m = o(f"message {v}", 1550 + (i % 10) * 60, 40 + (i // 10) * 25)
    c(lb, 0, m, 0)
    defaults[k] = m


# ---------------------------------------------------------------- helpers
def feed(k, target, inlet=0):
    """route outlet k (and its default) -> target"""
    c(rt, k, target, inlet)
    c(defaults[k], 0, target, inlet)


def scale(k, mul_, add, x, y):
    """control k × mul (+ add), with plain * and + boxes; returns the last box"""
    m = o(f"* {mul_}", x, y)
    feed(k, m)
    if add is None:
        return m
    a = o(f"+ {add}", x, y + 25)
    c(m, 0, a, 0)
    return a


def glide(src, x, y, ms=80):
    """float -> smooth signal (short: the page already smooths and streams ~30 times a second)"""
    pk = o(f"pack f {ms}", x, y)
    ln = o("line~", x, y + 25)
    c(src, 0, pk, 0)
    c(pk, 0, ln, 0)
    return ln


def level(k, mul_, x, y):
    """control k × mul, as a smooth signal"""
    return glide(scale(k, mul_, None, x, y), x, y + 25)


def mul(a, b, x, y):
    """signal a × signal b"""
    m = o("*~", x, y)
    c(a, 0, m, 0)
    c(b, 0, m, 1)
    return m


def env(src, msg, x, y):
    """bang -> envelope (line~ target-time pairs)"""
    m = o(f"message {msg}", x, y)
    c(src[0], src[1], m, 0)
    ln = o("line~", x, y + 25)
    c(m, 0, ln, 0)
    return ln


def timer(k, base, spread, x, y, weight=None):
    """bangs at random times, every (base + random spread) ms; more often when control k is high
    (and, given a scene, when that scene is strong)"""
    r = o(f"random {spread}", x, y)
    a = o(f"+ {base}", x, y + 25)
    m = o("* 1.", x, y + 50)
    dens = scale(k, -1.0, 1.6, x + 80, y)          # × (1.6 − control)
    c(r, 0, a, 0); c(a, 0, m, 0); c(dens, 0, m, 1)
    last = m
    if weight is not None:
        m2 = o("* 1.", x, y + 75)
        wd = scale(weight, -0.8, 1.2, x + 160, y)   # × (1.2 − 0.8 × scene)
        c(m, 0, m2, 0); c(wd, 0, m2, 1)
        last = m2
    d = o("delay 1000", x, y + 100)
    t = o("t b b", x, y + 125)
    st = o("message 1500", x + 80, y + 75)
    c(last, 0, d, 0); c(d, 0, t, 0); c(t, 1, r, 0)  # schedule the next one
    c(lb, 0, st, 0); c(st, 0, d, 0)
    return (t, 0)


def pick_note(src, x, y, mult):
    """bang -> one of the four chord notes at random, as a frequency × mult"""
    r = o("random 4", x, y)
    s = o("sel 0 1 2 3", x, y + 25)
    mt = o("mtof", x, y + 75)
    c(src[0], src[1], r, 0); c(r, 0, s, 0)
    for i in range(4):
        fl = o("float", x + i * 45, y + 50)
        c(unp, i, fl, 1)
        c(s, i, fl, 0)
        c(fl, 0, mt, 0)
    m = o(f"* {mult}", x, y + 100)
    c(mt, 0, m, 0)
    return m


def pan(src, sig, x, y):
    """a random place in the stereo field at each event; returns (L, R)"""
    r = o("random 100", x, y)
    dv = o("/ 100.", x, y + 25)
    tt = o("t f f", x, y + 50)
    inv = o("!- 1.", x, y + 75)
    L = o("*~ 0.5", x, y + 100)
    R = o("*~ 0.5", x + 60, y + 100)
    c(src[0], src[1], r, 0); c(r, 0, dv, 0); c(dv, 0, tt, 0); c(tt, 1, inv, 0)
    c(sig, 0, L, 0); c(sig, 0, R, 0); c(inv, 0, L, 1); c(tt, 0, R, 1)
    return L, R


def lfo_pan(sig, rate, x, y):
    """slowly moving left-right; returns (L, R)"""
    lf = o(f"cycle~ {rate}", x, y)
    h = o("*~ 0.5", x, y + 25)
    p_ = o("+~ 0.5", x, y + 50)
    n = o("*~ -1.", x + 70, y + 50)
    q = o("+~ 1.", x + 70, y + 75)
    c(lf, 0, h, 0); c(h, 0, p_, 0); c(p_, 0, n, 0); c(n, 0, q, 0)
    return mul(sig, q, x, y + 105), mul(sig, p_, x + 70, y + 105)


def gusts(x, y, rates=(0.13, 0.071)):
    """a slowly wandering 0-1 signal, from two slow sines"""
    a = o(f"cycle~ {rates[0]}", x, y)
    b = o(f"cycle~ {rates[1]}", x + 80, y)
    s = o("+~", x, y + 25)
    h = o("*~ 0.3", x, y + 50)
    p_ = o("+~ 0.5", x, y + 75)
    c(a, 0, s, 0); c(b, 0, s, 1); c(s, 0, h, 0); c(h, 0, p_, 0)
    return p_


# the output buses come first, so every section can plug into them
# (signals connected to one inlet add up)
out_l = o("+~", 20, 1960)
out_r = o("+~", 160, 1960)
rev_in = o("+~", 700, 1960)      # into the reverb


BUS = {}
note("MIX - each group of sounds has a bus: left, right and reverb send, times its level (/mix/<bus> from the page's Sound panel)", 1000, 1880)
for i, name in enumerate(["drone", "swells", "ambience", "events", "rhythm", "texture", "weather", "notes"]):
    x = 1000 + i * 200
    gain = glide(scale(ix(f"/mix/{name}"), 1.0, None, x, 1900), x, 1925)
    bl, br, bs = o("+~", x, 1980), o("+~", x + 60, 1980), o("+~", x + 120, 1980)
    c(mul(bl, gain, x, 2005), 0, out_l, 1)
    c(mul(br, gain, x + 60, 2005), 0, out_r, 1)
    c(mul(bs, gain, x + 120, 2005), 0, rev_in, 0)
    note(name, x + 60, 1900)
    BUS[name] = (bl, br, bs)


def to_out(L, R=None, send=0.0, bus="events"):
    """into a mix bus (left, right) and some of it into that bus's reverb send"""
    R = R or L
    bl, br, bs = BUS[bus]
    c(L, 0, bl, 0); c(R, 0, br, 0)
    if send:
        px, py = L._dict["box"]["patching_rect"][:2]
        sv = o(f"*~ {send}", px + 70, py + 28)
        c(L, 0, sv, 0)
        if R is not L:                 # a mono sound is one signal: connect it once
            c(R, 0, sv, 0)
        c(sv, 0, bs, 0)


# ---------------------------------------------------------------- scene weights, as signals
note("LAYERS - each sound layer's level, made on the page from 13 axes of the map (soundscape.js): no fixed biomes, a continuous blend", 2000, 35)
L = {}
for i, k in enumerate(LAYER_KEYS):
    x, y = 2000 + (i % 6) * 110, 60 + (i // 6) * 70
    fl = o("flonum", x, y)
    c(rt, ix(f"/layer/{k}"), fl, 0)
    note(k, x + 50, y)
    L[k] = glide(scale(ix(f"/layer/{k}"), 1.0, None, x, y + 22), x, y + 22, 150)
LIX = lambda k: ix(f"/layer/{k}")
nature = L["swells"]

# ---------------------------------------------------------------- the chord drone
X, Y = 20, 330
note("DRONE - the chord: four voices of paired detuned saws (upper two follow richness); quieter in ocean and desert; pumps with the tempo in the city", X, Y)
unp = o("unpack f f f f", X, Y + 20)
feed(NOTES, unp)
det_up = scale(DETUNE, 0.012, 1.0, 700, Y + 20)
det_dn = scale(DETUNE, -0.009, 1.0, 790, Y + 20)
rich = glide(scale(RICH, 0.09, None, 880, Y + 20), 880, Y + 45)
voices = o("+~", X, Y + 250)
# tape wobble: every voice's pitch × (1 + a slow sine × wobble)
wb_l = o("cycle~ 0.37", 1250, Y + 20)
wb_d = level(ix("/mix/wobble"), 0.012, 1330, Y + 20)
wb_m = mul(wb_l, wb_d, 1250, Y + 70)
wob = o("+~ 1.", 1250, Y + 95)
c(wb_m, 0, wob, 0)
for i in range(4):
    x = X + i * 165
    mt = o("mtof", x, Y + 55)
    ln = glide(mt, x, Y + 80, 1200)              # a slow portamento when the chord changes
    sa = o("saw~", x, Y + 140)
    m1 = o("*~ 1.", x + 70, Y + 115)
    sb = o("saw~", x + 70, Y + 140)
    sm = o("+~", x, Y + 170)
    g = o("*~ 0.09", x, Y + 200) if i < 2 else o("*~ 0.", x, Y + 200)
    fw = mul(ln, wob, x + 120, Y + 90)
    c(unp, i, mt, 0); c(fw, 0, sa, 0); c(fw, 0, m1, 0)
    c(det_up if i % 2 == 0 else det_dn, 0, m1, 1)
    c(m1, 0, sb, 0); c(sa, 0, sm, 0); c(sb, 0, sm, 1); c(sm, 0, g, 0)
    if i >= 2:
        c(rich, 0, g, 1)
    c(g, 0, voices, 0)
# filter: cutoff from brightness² (+ an LFO from movement)
sq_t = o("t f f", 700, Y + 110)
feed(BRIGHT, sq_t)
sq = o("*", 700, Y + 135)
c(sq_t, 1, sq, 1); c(sq_t, 0, sq, 0)
cm = o("* 3800.", 700, Y + 160)
cut = o("+ 120.", 700, Y + 185)
c(sq, 0, cm, 0); c(cm, 0, cut, 0)
cut_sig = glide(cut, 700, Y + 210)
lfo_rate = scale(MOVE, 0.35, 0.02, 900, Y + 110)
lfo_depth = scale(MOVE, 0.6, None, 1000, Y + 110)
lfo = o("cycle~ 0.1", 900, Y + 165)
lfo_amt = o("*~ 0.2", 900, Y + 190)
lfo_one = o("+~ 1.", 900, Y + 215)
c(lfo_rate, 0, lfo, 0); c(lfo, 0, lfo_amt, 0); c(lfo_depth, 0, lfo_amt, 1); c(lfo_amt, 0, lfo_one, 0)
cut_mod = mul(cut_sig, lfo_one, 700, Y + 265)
lp = o("lores~ 600 0.35", X, Y + 280)
c(voices, 0, lp, 0); c(cut_mod, 0, lp, 1)
# city pump: gain = 1 − city × (1 − envelope); the envelope dips on every 8th
eighth = o("!/ 30000.", 1100, Y + 20)
feed(TEMPO, eighth)
pm = o("metro 375", 1100, Y + 45)
c(eighth, 0, pm, 1)
pm_go = o("message 1", 1180, Y + 20)
c(lb, 0, pm_go, 0); c(pm_go, 0, pm, 0)
pm_env = env((pm, 0), "0.15 5 1 220", 1100, Y + 70)
pm_dip = o("*~ -1.", 1100, Y + 125)
pm_dip1 = o("+~ 1.", 1100, Y + 150)
c(pm_env, 0, pm_dip, 0); c(pm_dip, 0, pm_dip1, 0)
pm_city = mul(pm_dip1, L["pump"], 1100, Y + 175)
pm_neg = o("*~ -1.", 1100, Y + 200)
pm_gain = o("+~ 1.", 1100, Y + 225)
c(pm_city, 0, pm_neg, 0); c(pm_neg, 0, pm_gain, 0)
drone = mul(lp, pm_gain, X, Y + 310)
# level: 0.45 + 0.55 × (forest + meadow + city) — sparse in ocean and desert
dr_lv = L["drone"]
drone_out = mul(drone, dr_lv, X, Y + 340)
to_out(drone_out, drone_out, 0.6, bus='drone')

# ---------------------------------------------------------------- swells (nature scenes)
X, Y = 20, 720
note("SWELLS - the chord an octave up blooms and fades at random times (ocean / forest / meadow)", X, Y)
sw_t = timer(SWELLS, 9000, 14000, X, Y + 20)
sw_env = env(sw_t, "1 6000 0.6 3000 0 8000", X + 250, Y + 20)
sw_mix = o("*~ 0.15", X + 250, Y + 200)
for i in (1, 2, 3):
    mt = o("mtof", X + 340 + (i - 1) * 60, Y + 80)
    x2 = o("* 2.", X + 340 + (i - 1) * 60, Y + 105)
    tr = o("tri~", X + 340 + (i - 1) * 60, Y + 130)
    c(unp, i, mt, 0); c(mt, 0, x2, 0); c(x2, 0, tr, 0); c(tr, 0, sw_mix, 0)
sw_cut = o("*~ 2500.", X + 250, Y + 80)
sw_cut2 = o("+~ 300.", X + 250, Y + 105)
c(sw_env, 0, sw_cut, 0); c(sw_cut, 0, sw_cut2, 0)
sw_f = o("svf~ 800 0.3", X + 250, Y + 230)
c(sw_mix, 0, sw_f, 0); c(sw_cut2, 0, sw_f, 1)
sw_amp = mul(sw_f, sw_env, X + 250, Y + 260)
sw_lv = level(SWELLS, 0.7, X + 560, Y + 200)
sw_n = mul(sw_amp, sw_lv, X + 250, Y + 290)
sw_out = mul(sw_n, nature, X + 250, Y + 320)
sw_l, sw_r = lfo_pan(sw_out, 0.07, X + 20, Y + 230)
to_out(sw_l, sw_r, 0.5, bus='swells')

# ---------------------------------------------------------------- OCEAN
X, Y = 20, 1100
note("OCEAN - surf (noise swells, darker in the troughs) / a deep sub / gliding whale-like calls / droplets (also some in the forest)", X, Y)
waves = []
for i, rate in enumerate((0.085, 0.061)):
    x = X + i * 230
    nz = o("pink~", x, Y + 20)
    wv = o(f"cycle~ {rate}", x + 80, Y + 20)
    wh = o("*~ 0.5", x + 80, Y + 45)
    wp = o("+~ 0.5", x + 80, Y + 70)
    c(wv, 0, wh, 0); c(wh, 0, wp, 0)
    crest = mul(wp, wp, x + 80, Y + 95)
    co = o("*~ 1800.", x + 80, Y + 120)
    co2 = o("+~ 200.", x + 80, Y + 145)
    c(crest, 0, co, 0); c(co, 0, co2, 0)
    f = o("lores~ 500 0.1", x, Y + 175)
    c(nz, 0, f, 0); c(co2, 0, f, 1)
    waves.append(mul(f, crest, x, Y + 205))
surf_l = mul(waves[0], L["surf"], X, Y + 235)
surf_r = mul(waves[1], L["surf"], X + 230, Y + 235)
sl = o("*~ 0.9", X, Y + 265)
sr = o("*~ 0.9", X + 230, Y + 265)
c(surf_l, 0, sl, 0); c(surf_r, 0, sr, 0)
to_out(sl, sr, 0.3, bus='ambience')
# sub: the root an octave down, breathing slowly
sb_m = o("mtof", X + 470, Y + 20)
sb_h = o("* 0.5", X + 470, Y + 45)
c(unp, 0, sb_m, 0); c(sb_m, 0, sb_h, 0)
sb_g = glide(sb_h, X + 470, Y + 70, 1500)
sb_o = o("cycle~", X + 470, Y + 120)
c(sb_g, 0, sb_o, 0)
sb_t = gusts(X + 560, Y + 120, (0.05, 0.031))
sb_a = mul(sb_o, sb_t, X + 470, Y + 220)
sb_w = mul(sb_a, L["sub"], X + 470, Y + 250)
sb_out = o("*~ 0.22", X + 470, Y + 280)
c(sb_w, 0, sb_out, 0)
to_out(sb_out, bus='ambience')
# whale calls: glide to a chord note with vibrato, long and soft, lots of reverb
wl_t = timer(FOLEY, 5000, 9000, X + 700, Y + 20, LIX("whales"))
wl_f = pick_note(wl_t, X + 950, Y + 20, 1.)
wl_m = o("message $1 2500", X + 950, Y + 150)
wl_g = o("line~", X + 950, Y + 175)
c(wl_f, 0, wl_m, 0); c(wl_m, 0, wl_g, 0)
wl_v = o("cycle~ 4.5", X + 1040, Y + 175)
wl_vd = o("*~ 6.", X + 1040, Y + 200)
wl_fr = o("+~", X + 950, Y + 225)
c(wl_v, 0, wl_vd, 0); c(wl_g, 0, wl_fr, 0); c(wl_vd, 0, wl_fr, 1)
wl_o = o("tri~", X + 950, Y + 250)
c(wl_fr, 0, wl_o, 0)
wl_env = env(wl_t, "0.5 1500 0.4 2500 0 3500", X + 1100, Y + 20)
wl_a = mul(wl_o, wl_env, X + 950, Y + 280)
wl_lp = o("lores~ 1200 0.2", X + 950, Y + 310)
c(wl_a, 0, wl_lp, 0)
wl_w = mul(wl_lp, L["whales"], X + 950, Y + 340)
wl_out = o("*~ 0.12", X + 950, Y + 370)
c(wl_w, 0, wl_out, 0)
wl_l, wl_r = pan(wl_t, wl_out, X + 1100, Y + 250)
to_out(wl_l, wl_r, 0.9, bus='events')
# droplets: falling sines (ocean, and half as many in the forest)
drw = L["droplets"]
dp_t = timer(FOLEY, 900, 5000, X + 1250, Y + 20)
dp_r = o("random 1800", X + 1420, Y + 20)
dp_a = o("+ 900", X + 1420, Y + 45)
dp_m = o("message $1 0 350 90", X + 1420, Y + 70)
dp_fr = o("line~", X + 1420, Y + 95)
c(dp_t[0], 0, dp_r, 0); c(dp_r, 0, dp_a, 0); c(dp_a, 0, dp_m, 0); c(dp_m, 0, dp_fr, 0)
dp_o = o("cycle~", X + 1420, Y + 120)
c(dp_fr, 0, dp_o, 0)
dp_env = env(dp_t, "0.6 1 0 140", X + 1520, Y + 20)
dp_a2 = mul(dp_o, dp_env, X + 1420, Y + 150)
dp_lv = level(FOLEY, 0.35, X + 1520, Y + 100)
dp_b = mul(dp_a2, dp_lv, X + 1420, Y + 180)
dp_out = mul(dp_b, drw, X + 1420, Y + 370)
dp_l, dp_r2 = pan(dp_t, dp_out, X + 1420, Y + 400)
to_out(dp_l, dp_r2, 0.6, bus='events')

# ---------------------------------------------------------------- FOREST and MEADOW
X, Y = 20, 1500
note("FOREST - leaf wind in gusts / bird calls (three-chirp trills) / woody marimba notes.  MEADOW - crickets / soft breeze.  Both - a breath each bar", X, Y)
# leaf wind: band-passed noise, gusting
lw_n = o("noise~", X, Y + 20)
lw_f = o("svf~ 2600 0.45", X, Y + 45)
c(lw_n, 0, lw_f, 0)
lw_g = gusts(X + 80, Y + 20)
lw_a = mul(lw_f, lw_g, X, Y + 125)
lw_air = level(AIR, 0.6, X + 180, Y + 100)
lw_ab = o("+~ 0.25", X + 180, Y + 150)
c(lw_air, 0, lw_ab, 0)
lw_b = mul(lw_a, lw_ab, X, Y + 155)
lw_w = mul(lw_b, L["leafwind"], X, Y + 185)
lw_out = o("*~ 0.35", X, Y + 215)
c(lw_w, 0, lw_out, 0)
lw_l, lw_r = lfo_pan(lw_out, 0.05, X, Y + 245)
to_out(lw_l, lw_r, 0.2, bus='ambience')
# meadow breeze: low-passed pink noise
bz_n = o("pink~", X + 260, Y + 20)
bz_f = o("lores~ 700 0.1", X + 260, Y + 45)
c(bz_n, 0, bz_f, 0)
bz_g = gusts(X + 340, Y + 20, (0.09, 0.043))
bz_a = mul(bz_f, bz_g, X + 260, Y + 125)
bz_w = mul(bz_a, L["breeze"], X + 260, Y + 155)
bz_out = o("*~ 0.4", X + 260, Y + 185)
c(bz_w, 0, bz_out, 0)
to_out(bz_out, bz_out, 0.2, bus='ambience')
# birds: a call = three quick chirps, each a random up or down sweep with a warble
bd_t = timer(FOLEY, 1200, 6000, X + 480, Y + 20, LIX("birds"))
bd_tt = o("t b b b", X + 480, Y + 150)
c(bd_t[0], 0, bd_tt, 0)
bd_d1 = o("delay 110", X + 560, Y + 175)
bd_d2 = o("delay 230", X + 640, Y + 175)
c(bd_tt, 1, bd_d1, 0); c(bd_tt, 2, bd_d2, 0)
chirp = o("t b", X + 480, Y + 200)
c(bd_tt, 0, chirp, 0); c(bd_d1, 0, chirp, 0); c(bd_d2, 0, chirp, 0)
bd_tb = o("t b b", X + 480, Y + 225)
c(chirp, 0, bd_tb, 0)
bd_r1 = o("random 2500", X + 480, Y + 250)
bd_a1 = o("+ 2200", X + 480, Y + 275)
bd_r2 = o("random 2500", X + 580, Y + 250)
bd_a2 = o("+ 2200", X + 580, Y + 275)
bd_pk = o("pack f f", X + 480, Y + 300)
c(bd_tb, 1, bd_r2, 0); c(bd_tb, 0, bd_r1, 0)
c(bd_r1, 0, bd_a1, 0); c(bd_r2, 0, bd_a2, 0); c(bd_a2, 0, bd_pk, 1); c(bd_a1, 0, bd_pk, 0)
bd_m = o("message $1 0 $2 70", X + 480, Y + 325)
bd_fr = o("line~", X + 480, Y + 350)
c(bd_pk, 0, bd_m, 0); c(bd_m, 0, bd_fr, 0)
bd_wb = o("cycle~ 35", X + 580, Y + 350)
bd_wd = o("*~ 180.", X + 580, Y + 375)
bd_fsum = o("+~", X + 480, Y + 400)
c(bd_wb, 0, bd_wd, 0); c(bd_fr, 0, bd_fsum, 0); c(bd_wd, 0, bd_fsum, 1)
bd_o = o("cycle~", X + 480, Y + 425)
c(bd_fsum, 0, bd_o, 0)
bd_env = env((chirp, 0), "0.35 6 0.25 50 0 40", X + 680, Y + 225)
bd_a = mul(bd_o, bd_env, X + 480, Y + 455)
bd_w = mul(bd_a, L["birds"], X + 480, Y + 485)
bd_out = o("*~ 0.5", X + 480, Y + 515)
c(bd_w, 0, bd_out, 0)
bd_l, bd_r = pan(bd_t, bd_out, X + 640, Y + 455)
to_out(bd_l, bd_r, 0.4, bus='events')
# marimba: a chord note ×2 with a 3.93× partial, soft mallet
mb_t = timer(RHYTHM, 500, 2200, X + 820, Y + 20, LIX("marimba"))
mb_f = pick_note(mb_t, X + 1000, Y + 20, 2.)
mb_f2 = o("* 3.93", X + 1080, Y + 145)
c(mb_f, 0, mb_f2, 0)
mb_o1 = o("cycle~", X + 1000, Y + 170)
mb_o2 = o("cycle~", X + 1080, Y + 170)
c(mb_f, 0, mb_o1, 0); c(mb_f2, 0, mb_o2, 0)
mb_e1 = env(mb_t, "0.7 2 0 900", X + 1180, Y + 20)
mb_e2 = env(mb_t, "0.3 1 0 120", X + 1180, Y + 75)
mb_a1 = mul(mb_o1, mb_e1, X + 1000, Y + 200)
mb_a2 = mul(mb_o2, mb_e2, X + 1080, Y + 200)
mb_s = o("+~", X + 1000, Y + 230)
c(mb_a1, 0, mb_s, 0); c(mb_a2, 0, mb_s, 1)
mb_w = mul(mb_s, L["marimba"], X + 1000, Y + 260)
mb_out = o("*~ 0.22", X + 1000, Y + 290)
c(mb_w, 0, mb_out, 0)
mb_l, mb_r = pan(mb_t, mb_out, X + 1000, Y + 320)
to_out(mb_l, mb_r, 0.5, bus='events')
# crickets: high sines buzzing at ~30 Hz in pulsing groups (meadow, some forest)
cr_w = L["crickets"]
crs = []
for i, (cf, am, grp) in enumerate(((4400, 29, 1.7), (4870, 33, 1.3))):
    x = X + 1300 + i * 170
    car = o(f"cycle~ {cf}", x, Y + 20)
    buzz = o(f"cycle~ {am}", x + 80, Y + 20)
    bh = o("*~ 0.5", x + 80, Y + 45)
    bp = o("+~ 0.5", x + 80, Y + 70)
    c(buzz, 0, bh, 0); c(bh, 0, bp, 0)
    gr = o(f"cycle~ {grp}", x, Y + 95)
    gt = o(">~ 0.3", x, Y + 120)
    c(gr, 0, gt, 0)
    a1 = mul(car, bp, x, Y + 150)
    a2 = mul(a1, gt, x, Y + 180)
    a3 = mul(a2, cr_w, x, Y + 330)
    g = o("*~ 0.05", x, Y + 360)
    c(a3, 0, g, 0)
    crs.append(g)
to_out(crs[0], crs[1], 0.3, bus='ambience')

# ---------------------------------------------------------------- DESERT and ICE
X, Y = 20, 2080
note("DESERT AND ICE - a howling resonant wind / sand hiss / a beating 'singing dune' hum / rare long bells / glints (a few everywhere)", X, Y)
# howl: noise through a narrow band whose centre wanders
hw_n = o("noise~", X, Y + 20)
hw_t = timer(AIR, 1500, 3000, X + 80, Y + 20)
hw_r = o("random 600", X + 80, Y + 175)
hw_a = o("+ 280", X + 80, Y + 200)
c(hw_t[0], 0, hw_r, 0); c(hw_r, 0, hw_a, 0)
hw_g = glide(hw_a, X + 80, Y + 225, 2500)
hw_f = o("svf~ 500 0.93", X, Y + 280)
c(hw_n, 0, hw_f, 0); c(hw_g, 0, hw_f, 1)
hw_gu = gusts(X + 250, Y + 20, (0.11, 0.047))
hw_a2 = mul(hw_f, hw_gu, X, Y + 310)
hw_lv = level(AIR, 0.8, X + 250, Y + 120)
hw_lv2 = o("+~ 0.3", X + 250, Y + 175)
c(hw_lv, 0, hw_lv2, 0)
hw_b = mul(hw_a2, hw_lv2, X, Y + 340)
hw_w = mul(hw_b, L["howl"], X, Y + 370)
hw_out = o("*~ 0.8", X, Y + 400)
c(hw_w, 0, hw_out, 0)
hw_l, hw_r2 = lfo_pan(hw_out, 0.04, X, Y + 430)
to_out(hw_l, hw_r2, 0.4, bus='ambience')
# sand hiss: tiny high grains
sh_t = timer(AIR, 40, 260, X + 400, Y + 20)
sh_n = o("noise~", X + 400, Y + 175)
sh_f = o("svf~ 6500 0.3", X + 400, Y + 200)
c(sh_n, 0, sh_f, 0)
sh_env = env(sh_t, "0.4 2 0 18", X + 480, Y + 175)
sh_a = mul(sh_f, sh_env, X + 400, Y + 250)
sh_w = mul(sh_a, L["sand"], X + 400, Y + 280)
sh_out = o("*~ 0.35", X + 400, Y + 310)
c(sh_w, 0, sh_out, 0)
sh_l, sh_r = pan(sh_t, sh_out, X + 400, Y + 340)
to_out(sh_l, sh_r, bus='ambience')
# singing dune: the root an octave down, two sines 0.7 Hz apart (slow beating)
du_m = o("mtof", X + 650, Y + 20)
c(unp, 0, du_m, 0)
du_h = o("* 0.5", X + 650, Y + 45)
du_h2 = o("+ 0.7", X + 730, Y + 70)
c(du_m, 0, du_h, 0); c(du_h, 0, du_h2, 0)
du_o1 = o("cycle~", X + 650, Y + 95)
du_o2 = o("cycle~", X + 730, Y + 95)
c(du_h, 0, du_o1, 0); c(du_h2, 0, du_o2, 0)
du_s = o("+~", X + 650, Y + 125)
c(du_o1, 0, du_s, 0); c(du_o2, 0, du_s, 1)
du_sw = gusts(X + 820, Y + 95, (0.03, 0.017))
du_a = mul(du_s, du_sw, X + 650, Y + 200)
du_w = mul(du_a, L["dune"], X + 650, Y + 230)
du_out = o("*~ 0.12", X + 650, Y + 260)
c(du_w, 0, du_out, 0)
to_out(du_out, du_out, 0.5, bus='ambience')
# rare long bells
bl_t = timer(PULSE, 6000, 10000, X + 950, Y + 20, LIX("bells"))
bl_f = pick_note(bl_t, X + 1130, Y + 20, 2.)
bl_f2 = o("* 2.76", X + 1210, Y + 145)
c(bl_f, 0, bl_f2, 0)
bl_o1 = o("cycle~", X + 1130, Y + 170)
bl_o2 = o("cycle~", X + 1210, Y + 170)
c(bl_f, 0, bl_o1, 0); c(bl_f2, 0, bl_o2, 0)
bl_g2 = o("*~ 0.35", X + 1210, Y + 195)
c(bl_o2, 0, bl_g2, 0)
bl_s = o("+~", X + 1130, Y + 225)
c(bl_o1, 0, bl_s, 0); c(bl_g2, 0, bl_s, 1)
bl_env = env(bl_t, "0.5 4 0 6000", X + 1300, Y + 20)
bl_a = mul(bl_s, bl_env, X + 1130, Y + 255)
bl_w = mul(bl_a, L["bells"], X + 1130, Y + 285)
bl_out = o("*~ 0.2", X + 1130, Y + 315)
c(bl_w, 0, bl_out, 0)
bl_l, bl_r = pan(bl_t, bl_out, X + 1300, Y + 285)
to_out(bl_l, bl_r, 0.8, bus='events')
# glints: high pings on the chord (desert and ice, and a few everywhere)
gl_t = timer(SPARKLE, 500, 3500, X + 1500, Y + 20)
gl_f = pick_note(gl_t, X + 1680, Y + 20, 8.)
gl_o = o("cycle~", X + 1680, Y + 150)
c(gl_f, 0, gl_o, 0)
gl_env = env(gl_t, "0.5 2 0 700", X + 1860, Y + 20)
gl_a = mul(gl_o, gl_env, X + 1680, Y + 180)
gl_lv = level(SPARKLE, 0.1, X + 1860, Y + 100)
gl_b = mul(gl_a, gl_lv, X + 1680, Y + 210)
gl_wd = L["glints"]
gl_out = mul(gl_b, gl_wd, X + 1680, Y + 270)
gl_l, gl_r = pan(gl_t, gl_out, X + 1680, Y + 300)
to_out(gl_l, gl_r, 0.8, bus='events')

# ---------------------------------------------------------------- CITY
X, Y = 20, 2600
note("CITY - rumble and mains hum / passing cars / train clacks (railways) / crackle / ring modulation of the drone", X, Y)
rb_n = o("noise~", X, Y + 20)
rb_f = o("lores~ 90 0.3", X, Y + 45)
c(rb_n, 0, rb_f, 0)
hm1 = o("cycle~ 60", X + 80, Y + 20)
hm2 = o("cycle~ 120", X + 150, Y + 20)
hm3 = o("cycle~ 180", X + 220, Y + 20)
hm = o("*~ 0.04", X + 80, Y + 45)
c(hm1, 0, hm, 0); c(hm2, 0, hm, 0); c(hm3, 0, hm, 0)
rb_s = o("+~", X, Y + 75)
c(rb_f, 0, rb_s, 0); c(hm, 0, rb_s, 1)
rb_w = mul(rb_s, L["rumble"], X, Y + 105)
rb_out = o("*~ 0.5", X, Y + 135)
c(rb_w, 0, rb_out, 0)
to_out(rb_out, bus='ambience')
# passing cars: band-passed noise rising then falling (Doppler-like), crossing the stereo field
car_t = timer(FOLEY, 900, 4000, X + 320, Y + 20, LIX("cars"))
car_n = o("pink~", X + 320, Y + 175)
car_cut = env(car_t, "500 0 1600 1300 380 1500", X + 400, Y + 175)
car_f = o("svf~ 800 0.55", X + 320, Y + 230)
c(car_n, 0, car_f, 0); c(car_cut, 0, car_f, 1)
car_env = env(car_t, "0.7 1300 0 1500", X + 520, Y + 175)
car_a = o("*~", X + 320, Y + 260)
c(car_f, 2, car_a, 0); c(car_env, 0, car_a, 1)
car_w = mul(car_a, L["cars"], X + 320, Y + 290)
car_dir = o("random 2", X + 520, Y + 230)
c(car_t[0], 0, car_dir, 0)
car_sel = o("sel 0 1", X + 520, Y + 255)
c(car_dir, 0, car_sel, 0)
car_m0 = o("message 0 0 1 2800", X + 520, Y + 280)
car_m1 = o("message 1 0 0 2800", X + 640, Y + 280)
c(car_sel, 0, car_m0, 0); c(car_sel, 1, car_m1, 0)
car_p = o("line~", X + 520, Y + 305)
c(car_m0, 0, car_p, 0); c(car_m1, 0, car_p, 0)
car_pn = o("*~ -1.", X + 600, Y + 330)
car_pq = o("+~ 1.", X + 600, Y + 355)
c(car_p, 0, car_pn, 0); c(car_pn, 0, car_pq, 0)
car_l = mul(car_w, car_pq, X + 320, Y + 385)
car_r = mul(car_w, car_p, X + 420, Y + 385)
car_gl = o("*~ 0.9", X + 320, Y + 415)
car_gr = o("*~ 0.9", X + 420, Y + 415)
c(car_l, 0, car_gl, 0); c(car_r, 0, car_gr, 0)
to_out(car_gl, car_gr, 0.3, bus='events')
# train clacks: two metallic knocks 140 ms apart, more and louder with railways
tr_t = timer(RHYTHM, 1200, 3000, X + 760, Y + 20, LIX("trains"))
tr_tt = o("t b b", X + 760, Y + 175)
c(tr_t[0], 0, tr_tt, 0)
tr_d = o("delay 140", X + 840, Y + 200)
c(tr_tt, 1, tr_d, 0)
clack = o("t b", X + 760, Y + 225)
c(tr_tt, 0, clack, 0); c(tr_d, 0, clack, 0)
tr_n = o("noise~", X + 760, Y + 250)
tr_env = env((clack, 0), "1 0 0 40", X + 860, Y + 250)
tr_b = mul(tr_n, tr_env, X + 760, Y + 275)
tr_res = o("reson~ 1 1300 12", X + 760, Y + 305)
c(tr_b, 0, tr_res, 0)
tr_lv = level(RAIL, 3.0, X + 960, Y + 250)
tr_a = mul(tr_res, tr_lv, X + 760, Y + 335)
tr_w = mul(tr_a, L["trains"], X + 760, Y + 365)
tr_out = o("*~ 0.8", X + 760, Y + 395)
c(tr_w, 0, tr_out, 0)
to_out(tr_out, tr_out, 0.3, bus='events')
# crackle: rare clicks out of noise, more with grit
ck_nz = o("noise~", X + 1100, Y + 20)
ck_gt = o(">~ 0.999", X + 1100, Y + 45)
ck_thr = scale(GRIT, -0.004, 0.9995, X + 1200, Y + 20)
c(ck_nz, 0, ck_gt, 0); c(ck_thr, 0, ck_gt, 1)
ck_nz2 = o("noise~", X + 1200, Y + 75)
ck_click = mul(ck_gt, ck_nz2, X + 1100, Y + 100)
ck_lp = o("onepole~ 5000", X + 1100, Y + 125)
c(ck_click, 0, ck_lp, 0)
ck_lv = level(GRIT, 0.35, X + 1200, Y + 125)
ck_a = mul(ck_lp, ck_lv, X + 1100, Y + 180)
ck_w = mul(ck_a, L["crackle"], X + 1100, Y + 210)
to_out(ck_w, bus='texture')
# ring modulation of the drone, at a slowly wandering low frequency
rm_t = timer(GRIT, 3000, 6000, X + 1350, Y + 20)
rm_r = o("random 150", X + 1350, Y + 175)
rm_a = o("+ 40", X + 1350, Y + 200)
c(rm_t[0], 0, rm_r, 0); c(rm_r, 0, rm_a, 0)
rm_g = glide(rm_a, X + 1350, Y + 225, 1500)
rm_o = o("cycle~", X + 1350, Y + 275)
c(rm_g, 0, rm_o, 0)
rm_m = mul(lp, rm_o, X + 1350, Y + 305)
rm_lv = level(GRIT, 0.6, X + 1450, Y + 275)
rm_a2 = mul(rm_m, rm_lv, X + 1350, Y + 335)
rm_w = mul(rm_a2, L["ringmod"], X + 1350, Y + 365)
to_out(rm_w, rm_w, 0.3, bus='texture')

# ---------------------------------------------------------------- CITY RHYTHM
X, Y = 20, 3100
note("CITY RHYTHM - one-shot transients on a 16-step grid at the tempo: knock (0 6 10) / tick (8ths) / rustle (any) / tink (3 11) / glass (14) -> ping-pong echo.  Also the breath (forest and meadow)", X, Y)
six = o("!/ 15000.", X, Y + 20)
feed(TEMPO, six)
clk = o("metro 180", X, Y + 45)
c(six, 0, clk, 1)
# the random patterns run only when the page's rhythm source is "random" or "both"
rs = o("sel 0 1 2", X + 160, Y + 20)
feed(ix("/rhythm/source"), rs)
rs_off = o("message 0", X + 160, Y + 45)
rs_on = o("message 1", X + 230, Y + 45)
c(rs, 0, rs_off, 0); c(rs, 1, rs_on, 0); c(rs, 2, rs_on, 0)
c(rs_off, 0, clk, 0); c(rs_on, 0, clk, 0)
cnt = o("counter 0 15", X, Y + 70)
c(clk, 0, cnt, 0)
rh = o("+~", X, Y + 720)
shot_lv = level(RHYTHM, 0.7, X + 1150, Y + 20)
shot_b = o("+~ 0.3", X + 1150, Y + 75)
c(shot_lv, 0, shot_b, 0)
shot_floor = mul(shot_b, L["rhythm"], X + 1150, Y + 100)   # the one-shots: as loud as the rhythm layer


def chance(src, k, mul_, add, x, y):
    """bang -> bang with probability (control k × mul + add) %"""
    r = o("random 100", x, y)
    lt = o("< 50", x, y + 25)
    pr = scale(k, mul_, add, x + 75, y)
    yes = o("sel 1", x, y + 50)
    c(src[0], src[1], r, 0); c(r, 0, lt, 0); c(pr, 0, lt, 1); c(lt, 0, yes, 0)
    return (yes, 0)


def on_steps(steps, x, y):
    """the counter -> one bang on any of these steps"""
    sl = o("sel " + " ".join(str(v) for v in steps), x, y)
    tb = o("t b", x, y + 25)
    c(cnt, 0, sl, 0)
    for i in range(len(steps)):
        c(sl, i, tb, 0)
    return (tb, 0)


def shot(trig, sig, gain, x, y, send=0.0):
    """a one-shot's signal -> gain × city level -> random pan -> outputs and the echo"""
    g = o(f"*~ {gain}", x, y)
    c(sig, 0, g, 0)
    gl = mul(g, shot_floor, x, y + 25)
    L, R = pan(trig, gl, x, y + 55)
    c(L, 0, rh, 0); c(R, 0, rh, 0)
    to_out(L, R, send, bus='rhythm')


kx = X
kn_yes = chance(on_steps([0, 6, 10], kx, Y + 100), RHYTHM, 25., 75., kx, Y + 155)
kn_extra = chance((clk, 0), RHYTHM, 8., 0., kx + 150, Y + 100)
kn = o("t b", kx, Y + 235)
c(kn_yes[0], 0, kn, 0); c(kn_extra[0], 0, kn, 0)
kn_r = o("random 300", kx, Y + 260)
kn_a = o("+ 650", kx, Y + 285)
kn_fm = o("message $1 0 240 18", kx, Y + 310)
kn_f = o("line~", kx, Y + 335)
kn_o = o("cycle~", kx, Y + 360)
c(kn, 0, kn_r, 0); c(kn_r, 0, kn_a, 0); c(kn_a, 0, kn_fm, 0); c(kn_fm, 0, kn_f, 0); c(kn_f, 0, kn_o, 0)
kn_env = env((kn, 0), "1 0 0 90", kx + 90, Y + 260)
kn_amp = mul(kn_o, kn_env, kx, Y + 390)
kn_nz = o("noise~", kx + 90, Y + 325)
kn_cenv = env((kn, 0), "1 0 0 5", kx + 160, Y + 260)
kn_click = mul(kn_nz, kn_cenv, kx + 90, Y + 390)
kn_sum = o("+~", kx, Y + 420)
c(kn_amp, 0, kn_sum, 0); c(kn_click, 0, kn_sum, 1)
shot((kn, 0), kn_sum, 0.55, kx, Y + 450, 0.15)

tx = X + 250
tk = chance(on_steps([0, 2, 4, 6, 8, 10, 12, 14], tx, Y + 100), RHYTHM, 50., 40., tx, Y + 155)
tk_nz = o("noise~", tx, Y + 235)
tk_r = o("random 3000", tx + 80, Y + 235)
tk_a = o("+ 5500", tx + 80, Y + 260)
c(tk[0], 0, tk_r, 0); c(tk_r, 0, tk_a, 0)
tk_f = o("svf~ 7000 0.8", tx, Y + 295)
c(tk_nz, 0, tk_f, 0); c(tk_a, 0, tk_f, 1)
tk_env = env(tk, "1 0 0 9", tx + 80, Y + 295)
tk_amp = o("*~", tx, Y + 350)
c(tk_f, 2, tk_amp, 0); c(tk_env, 0, tk_amp, 1)
shot(tk, tk_amp, 0.9, tx, Y + 450)

ux = X + 430
ru = chance((clk, 0), RHYTHM, 55., 10., ux, Y + 100)
ru_nz = o("noise~", ux, Y + 235)
ru_f = o("svf~ 4500 0.3", ux, Y + 260)
c(ru_nz, 0, ru_f, 0)
ru_env = env(ru, "0.7 4 0 50", ux + 80, Y + 235)
ru_amp = o("*~", ux, Y + 295)
c(ru_f, 1, ru_amp, 0); c(ru_env, 0, ru_amp, 1)
shot(ru, ru_amp, 0.35, ux, Y + 450)

mx = X + 600
mt_ = chance(on_steps([3, 11], mx, Y + 100), RHYTHM, 50., 45., mx, Y + 155)
mt_r = o("random 500", mx, Y + 235)
mt_a = o("+ 2000", mx, Y + 260)
mt_b = o("* 1.537", mx + 70, Y + 285)
c(mt_[0], 0, mt_r, 0); c(mt_r, 0, mt_a, 0); c(mt_a, 0, mt_b, 0)
mt_o1 = o("cycle~", mx, Y + 310)
mt_o2 = o("cycle~", mx + 70, Y + 310)
c(mt_a, 0, mt_o1, 0); c(mt_b, 0, mt_o2, 0)
mt_sum = o("+~", mx, Y + 340)
c(mt_o1, 0, mt_sum, 0); c(mt_o2, 0, mt_sum, 1)
mt_env = env(mt_, "1 0 0 220", mx + 140, Y + 235)
mt_amp = mul(mt_sum, mt_env, mx, Y + 370)
shot(mt_, mt_amp, 0.22, mx, Y + 450, 0.3)

gx = X + 800
gs = chance(on_steps([14], gx, Y + 100), RHYTHM, 40., 60., gx, Y + 155)
gs_f = pick_note(gs, gx, Y + 235, 4.)
gs_f2 = o("* 2.76", gx + 80, Y + 340)
c(gs_f, 0, gs_f2, 0)
gs_o1 = o("cycle~", gx, Y + 365)
gs_o2 = o("cycle~", gx + 80, Y + 365)
gs_g2 = o("*~ 0.4", gx + 80, Y + 390)
c(gs_f, 0, gs_o1, 0); c(gs_f2, 0, gs_o2, 0); c(gs_o2, 0, gs_g2, 0)
gs_sum = o("+~", gx, Y + 415)
c(gs_o1, 0, gs_sum, 0); c(gs_g2, 0, gs_sum, 1)
gs_env = env(gs, "1 0 0 450", gx + 160, Y + 235)
gs_amp = mul(gs_sum, gs_env, gx, Y + 440)
shot(gs, gs_amp, 0.25, gx, Y + 470, 0.4)

# the breath, once a bar (forest and meadow: the land breathing)
s0 = on_steps([0], X + 1000, Y + 100)
br_env = env(s0, "0.8 500 0 1400", X + 1000, Y + 155)
br_nz = o("pink~", X + 1000, Y + 210)
br_f = pick_note(s0, X + 1080, Y + 155, 4.)
br_svf = o("svf~ 800 0.9", X + 1000, Y + 285)
c(br_nz, 0, br_svf, 0); c(br_f, 0, br_svf, 1)
br_amp = o("*~", X + 1000, Y + 315)
c(br_svf, 2, br_amp, 0); c(br_env, 0, br_amp, 1)
br_wt = L["breath"]
br_out = mul(br_amp, br_wt, X + 1000, Y + 375)
br_g = o("*~ 0.4", X + 1000, Y + 405)
c(br_out, 0, br_g, 0)
to_out(br_g, br_g, 0.4, bus='rhythm')

# ping-pong echo of the city rhythm (dotted 8th left, dotted quarter right)
e_in = o("+~", X, Y + 750)
e_tin = o("tapin~ 4000", X, Y + 780)
e_t1 = o("tapout~ 300", X, Y + 810)
e_t2 = o("tapout~ 600", X + 100, Y + 810)
c(rh, 0, e_in, 0); c(e_in, 0, e_tin, 0); c(e_tin, 0, e_t1, 0); c(e_tin, 0, e_t2, 0)
d1 = o("* 3.", X + 200, Y + 750)
d2 = o("* 6.", X + 260, Y + 750)
c(six, 0, d1, 0); c(six, 0, d2, 0); c(d1, 0, e_t1, 0); c(d2, 0, e_t2, 0)
e_fb = o("*~ 0.3", X + 100, Y + 840)
e_damp = o("onepole~ 3000", X + 100, Y + 870)
c(e_t2, 0, e_fb, 0); c(e_fb, 0, e_damp, 0); c(e_damp, 0, e_in, 1)
e_amt = scale(ECHO, 0.5, 0.1, X + 200, Y + 840)
c(e_amt, 0, e_fb, 1)
e_l = o("*~ 0.5", X, Y + 900)
e_r = o("*~ 0.5", X + 100, Y + 900)
c(e_t1, 0, e_l, 0); c(e_t2, 0, e_r, 0)
to_out(e_l, e_r, bus='rhythm')

# ================================================================ MORE OF THE WORLD
# layers driven straight by map values (/map/*), on top of the scenes
X, Y = 20, 4100
note("WEATHER - rain and distant thunder from the real cloudiness in view (ESA's share of cloudy satellite looks)", X, Y)
cl_v = scale(CLOUDY, 1.8, -0.45, X, Y + 20)          # rain starts above ~25 % cloudy
cl_c = o("clip 0. 1.", X, Y + 70)
c(cl_v, 0, cl_c, 0)
rain = glide(cl_c, X, Y + 95, 2000)
rn_n = o("noise~", X + 120, Y + 20)
rn_gt = o(">~ 0.996", X + 120, Y + 45)
c(rn_n, 0, rn_gt, 0)
rn_n2 = o("noise~", X + 200, Y + 45)
rn_d = mul(rn_gt, rn_n2, X + 120, Y + 75)
rn_hp = o("svf~ 3500 0.2", X + 120, Y + 100)
c(rn_d, 0, rn_hp, 0)
rn_body = o("pink~", X + 260, Y + 20)
rn_lp = o("lores~ 2200 0.1", X + 260, Y + 45)
c(rn_body, 0, rn_lp, 0)
rn_bg = o("*~ 0.25", X + 260, Y + 75)
c(rn_lp, 0, rn_bg, 0)
rn_mix = o("+~", X + 120, Y + 160)
c(rn_hp, 1, rn_mix, 0); c(rn_bg, 0, rn_mix, 1)
rn_a = mul(rn_mix, L["rain"], X + 120, Y + 190)
rn_out = o("*~ 0.5", X + 120, Y + 220)
c(rn_a, 0, rn_out, 0)
rn_l, rn_r = lfo_pan(rn_out, 0.02, X + 120, Y + 250)
to_out(rn_l, rn_r, 0.3, bus="weather")
th_t = timer(CLOUDY, 9000, 22000, X + 400, Y + 20, CLOUDY)
th_ch = o("random 100", X + 400, Y + 175)
th_lt = o("< 0", X + 400, Y + 200)
th_pr = scale(CLOUDY, 140., -60., X + 480, Y + 175)   # thunder only when quite cloudy
th_yes = o("sel 1", X + 400, Y + 225)
c(th_t[0], 0, th_ch, 0); c(th_ch, 0, th_lt, 0); c(th_pr, 0, th_lt, 1); c(th_lt, 0, th_yes, 0)
th_n = o("noise~", X + 400, Y + 250)
th_lp = o("lores~ 110 0.4", X + 400, Y + 275)
c(th_n, 0, th_lp, 0)
th_env = env((th_yes, 0), "0.9 300 0.5 1800 0 6000", X + 520, Y + 250)
th_a0 = mul(th_lp, th_env, X + 400, Y + 305)
th_a = mul(th_a0, L["thunder"], X + 480, Y + 305)
th_out = o("*~ 1.6", X + 400, Y + 335)
c(th_a, 0, th_out, 0)
to_out(th_out, th_out, 0.8, bus="weather")

X, Y = 700, 4100
note("MOUNTAINS - a low horn call with a long canyon echo, more often with higher peaks in view", X, Y)
hn_t = timer(ELEV, 7000, 14000, X, Y + 20)
hn_ch = o("random 100", X, Y + 175)
hn_lt = o("< 0", X, Y + 200)
hn_pr = scale(ELEV, 220., 0., X + 80, Y + 175)
hn_yes = o("sel 1", X, Y + 225)
c(hn_t[0], 0, hn_ch, 0); c(hn_ch, 0, hn_lt, 0); c(hn_pr, 0, hn_lt, 1); c(hn_lt, 0, hn_yes, 0)
hn_f = pick_note((hn_yes, 0), X + 160, Y + 175, 0.5)
hn_g = glide(hn_f, X + 160, Y + 280, 400)
hn_o = o("saw~", X + 160, Y + 330)
c(hn_g, 0, hn_o, 0)
hn_lp = o("lores~ 500 0.3", X + 160, Y + 355)
c(hn_o, 0, hn_lp, 0)
hn_env = env((hn_yes, 0), "0.35 1200 0.3 1800 0 2500", X + 300, Y + 175)
hn_a = mul(hn_lp, hn_env, X + 160, Y + 385)
hn_in = o("+~", X + 160, Y + 415)
c(hn_a, 0, hn_in, 0)
hn_tin = o("tapin~ 3000", X + 160, Y + 440)
hn_tap = o("tapout~ 720", X + 160, Y + 465)
c(hn_in, 0, hn_tin, 0); c(hn_tin, 0, hn_tap, 0)
hn_fb = o("*~ 0.55", X + 260, Y + 465)
hn_dm = o("onepole~ 1500", X + 260, Y + 490)
c(hn_tap, 0, hn_fb, 0); c(hn_fb, 0, hn_dm, 0); c(hn_dm, 0, hn_in, 1)
hn_out = o("+~", X + 160, Y + 520)
c(hn_a, 0, hn_out, 0); c(hn_tap, 0, hn_out, 1)
hn_w = mul(hn_out, L["horn"], X + 160, Y + 545)
hn_lv = o("*~ 0.35", X + 160, Y + 570)
c(hn_w, 0, hn_lv, 0)
to_out(hn_lv, hn_lv, 0.6, bus="events")

X, Y = 1150, 4100
note("POLES - an aurora shimmer (three slow beating high tones) far from the equator. TROPICS - cicadas near the equator in forest", X, Y)
po_v = scale(POLAR, 2.5, -1.4, X, Y + 20)            # from ~56° of latitude
po_c = o("clip 0. 1.", X, Y + 70)
c(po_v, 0, po_c, 0)
polar = glide(po_c, X, Y + 95, 1500)
au = o("+~", X, Y + 300)
for i, (n_i, beat) in enumerate(((1, 0.11), (2, 0.07), (3, 0.13))):
    x = X + 100 + i * 120
    mt = o("mtof", x, Y + 20)
    m4 = o("* 4.", x, Y + 45)
    c(unp, n_i, mt, 0); c(mt, 0, m4, 0)
    osc = o("cycle~", x, Y + 70)
    c(m4, 0, osc, 0)
    am = gusts(x, Y + 100, (beat, beat * 0.61))
    a = mul(osc, am, x, Y + 200)
    c(a, 0, au, 0)
au_a = mul(au, L["aurora"], X, Y + 330)
au_out = o("*~ 0.04", X, Y + 360)
c(au_a, 0, au_out, 0)
au_l, au_r = lfo_pan(au_out, 0.03, X, Y + 390)
to_out(au_l, au_r, 0.9, bus="ambience")
tp_v = scale(POLAR, -3.0, 1.0, X + 500, Y + 20)      # within ~30° of the equator
tp_c = o("clip 0. 1.", X + 500, Y + 70)
c(tp_v, 0, tp_c, 0)
tropic = glide(tp_c, X + 500, Y + 95, 1500)
tf = L["cicadas"]
ci_c = o("cycle~ 5200", X + 600, Y + 20)
ci_p = o("phasor~ 190", X + 700, Y + 20)
ci_b = mul(ci_c, ci_p, X + 600, Y + 50)
ci_sw = o("cycle~ 0.09", X + 700, Y + 75)
ci_g = o(">~ 0.", X + 700, Y + 100)
c(ci_sw, 0, ci_g, 0)
ci_a = mul(ci_b, ci_g, X + 600, Y + 125)
ci_w = mul(ci_a, tf, X + 600, Y + 175)
ci_out = o("*~ 0.05", X + 600, Y + 205)
c(ci_w, 0, ci_out, 0)
ci_l, ci_r = lfo_pan(ci_out, 0.06, X + 600, Y + 235)
to_out(ci_l, ci_r, 0.3, bus="ambience")

X, Y = 20, 4700
note("RIVERS - a babbling stream (fast random water blips) when rivers cross the view", X, Y)
rv_t = timer(RIVERS, 25, 120, X, Y + 20)
rv_r = o("random 700", X + 170, Y + 20)
rv_a = o("+ 300", X + 170, Y + 45)
rv_m = o("message $1 0 $1 30", X + 170, Y + 70)
c(rv_t[0], 0, rv_r, 0); c(rv_r, 0, rv_a, 0); c(rv_a, 0, rv_m, 0)
rv_up = o("* 1.6", X + 260, Y + 70)
c(rv_a, 0, rv_up, 0)
rv_pk = o("pack f f", X + 170, Y + 95)
c(rv_up, 0, rv_pk, 1); c(rv_a, 0, rv_pk, 0)
rv_m2 = o("message $1 0 $2 30", X + 170, Y + 120)
rv_fr = o("line~", X + 170, Y + 145)
c(rv_pk, 0, rv_m2, 0); c(rv_m2, 0, rv_fr, 0)
rv_o = o("cycle~", X + 170, Y + 170)
c(rv_fr, 0, rv_o, 0)
rv_env = env(rv_t, "0.3 1 0 35", X + 300, Y + 120)
rv_b = mul(rv_o, rv_env, X + 170, Y + 200)
rv_lv = level(RIVERS, 4.0, X + 300, Y + 175)
rv_lc = o("clip~ 0. 1.", X + 300, Y + 225)
c(rv_lv, 0, rv_lc, 0)
rv_w = mul(rv_b, L["river"], X + 170, Y + 255)
rv_out = o("*~ 0.25", X + 170, Y + 285)
c(rv_w, 0, rv_out, 0)
rv_l, rv_r2 = pan(rv_t, rv_out, X + 170, Y + 315)
to_out(rv_l, rv_r2, 0.4, bus="ambience")

X, Y = 600, 4700
note("CROWD - a murmur of voices (noise through wandering vowel formants) where there are many places of interest. HIGHWAY - a low wash from major roads", X, Y)
cw_n = o("pink~", X, Y + 20)
cw = o("+~", X, Y + 250)
for i, (f0, rate) in enumerate(((550, 3.1), (1250, 4.7), (2500, 2.3))):
    x = X + 90 + i * 150
    ft = timer(POINTS, 120, 300, x, Y + 20)
    fr_ = o(f"random {int(f0 * 0.6)}", x, Y + 175)
    fa = o(f"+ {int(f0 * 0.7)}", x, Y + 200)
    c(ft[0], 0, fr_, 0); c(fr_, 0, fa, 0)
    fg = glide(fa, x, Y + 225, 90)
    fsv = o("svf~ 800 0.85", x, Y + 275)
    c(cw_n, 0, fsv, 0); c(fg, 0, fsv, 1)
    am = gusts(x + 60, Y + 275, (rate, rate * 1.37))
    fa2 = mul(fsv, am, x, Y + 375)
    c(fa2, 2 * 0, cw, 0)
cw_pt = level(POINTS, 3.0, X, Y + 300)
cw_pc = o("clip~ 0. 1.", X, Y + 350)
c(cw_pt, 0, cw_pc, 0)
cw_w = mul(cw, L["crowd"], X, Y + 440)
cw_out = o("*~ 0.3", X, Y + 470)
c(cw_w, 0, cw_out, 0)
cw_l, cw_r = lfo_pan(cw_out, 0.05, X, Y + 500)
to_out(cw_l, cw_r, 0.3, bus="ambience")
hy_n = o("pink~", X + 600, Y + 20)
hy_lp = o("lores~ 380 0.2", X + 600, Y + 45)
c(hy_n, 0, hy_lp, 0)
hy_sw = gusts(X + 680, Y + 45, (0.21, 0.13))
hy_a = mul(hy_lp, hy_sw, X + 600, Y + 145)
hy_lv = level(MAJOR, 3.0, X + 760, Y + 20)
hy_lc = o("clip~ 0. 1.", X + 760, Y + 70)
c(hy_lv, 0, hy_lc, 0)
hy_w = mul(hy_a, L["highway"], X + 600, Y + 205)
hy_out = o("*~ 0.6", X + 600, Y + 235)
c(hy_w, 0, hy_out, 0)
to_out(hy_out, hy_out, 0.1, bus="ambience")

X, Y = 1500, 4700
note("TOWERS - tall buildings ring the city rumble through a comb filter. GLITCH - short bit-crushed stutters of the drone where the land changed 2017-2025", X, Y)
tw_n = o("pink~", X, Y + 20)
tw_lp = o("lores~ 900 0.1", X, Y + 45)
c(tw_n, 0, tw_lp, 0)
tw_d = scale(HEIGHT, -9.0, 11.0, X + 100, Y + 20)    # taller -> shorter delay -> higher ring
tw_comb = o("comb~ 50 8 0.3 0 0.9", X, Y + 80)
c(tw_lp, 0, tw_comb, 0); c(tw_d, 0, tw_comb, 1)
tw_lv = level(HEIGHT, 2.5, X + 100, Y + 80)
tw_lc = o("clip~ 0. 1.", X + 100, Y + 130)
c(tw_lv, 0, tw_lc, 0)
tw_w = mul(tw_comb, L["towers"], X, Y + 190)
tw_out = o("*~ 0.15", X, Y + 220)
c(tw_w, 0, tw_out, 0)
to_out(tw_out, tw_out, 0.4, bus="texture")
gt_t = timer(CHANGE, 1500, 5000, X + 300, Y + 20)
gt_ch = o("random 100", X + 300, Y + 175)
gt_lt = o("< 0", X + 300, Y + 200)
gt_pr = scale(CHANGE, 180., 5., X + 380, Y + 175)
gt_yes = o("sel 1", X + 300, Y + 225)
c(gt_t[0], 0, gt_ch, 0); c(gt_ch, 0, gt_lt, 0); c(gt_pr, 0, gt_lt, 1); c(gt_lt, 0, gt_yes, 0)
gt_dg = o("degrade~ 0.15 5", X + 300, Y + 250)
c(drone_out, 0, gt_dg, 0)
gt_env = env((gt_yes, 0), "1 0 1 70 0 0 0 40 1 0 1 50 0 0", X + 420, Y + 250)
gt_a = mul(gt_dg, gt_env, X + 300, Y + 300)
gt_out = o("*~ 1.2", X + 300, Y + 330)
c(mul(gt_a, L["glitch"], X + 380, Y + 300), 0, gt_out, 0)
gt_l, gt_r = pan((gt_yes, 0), gt_out, X + 300, Y + 360)
to_out(gt_l, gt_r, 0.2, bus="texture")


# ================================================================ NOTES FROM THE MAP
# The page's sweep reads the map into notes (js/notes.js) and sends each 16th-step's notes here.
# melody / bass / arp: pitch, velocity, length in ms. perc: which one-shot, velocity 0-1.
X, Y = 20, 5400
note("NOTES FROM THE MAP - melody (top land boundary), bass (lowest boundary), arp (places and points), hits (roads, rails, rivers crossed) -> the notes bus; pitched notes also go to noteout (MIDI) for a DAW", X, Y)
nt_on = glide(scale(ix("/notes/on"), 1.0, None, X + 900, Y + 20), X + 900, Y + 45, 200)
urban = glide(scale(ix("/axis/urban"), 1.0, None, X + 1000, Y + 20), X + 1000, Y + 45, 300)
cold = glide(scale(ix("/axis/cold"), 1.0, None, X + 1100, Y + 20), X + 1100, Y + 45, 300)


def note_env(x, y, k, attack, sustain, release):
    """/note/<stream> pitch vel dur -> (pitch float outlet, amplitude envelope signal)"""
    up = o("unpack f f f", x, y)
    c(rt, k, up, 0)
    vn = o("/ 127.", x + 70, y + 25)
    vt = o("t f f", x + 70, y + 50)
    vs = o(f"* {sustain}", x + 140, y + 75)
    pk = o("pack f f f", x + 70, y + 100)
    c(up, 1, vn, 0); c(vn, 0, vt, 0); c(vt, 1, vs, 0); c(vs, 0, pk, 1); c(up, 2, pk, 2); c(vt, 0, pk, 0)
    m = o(f"message $1 {attack} $2 $3 0 {release}", x + 70, y + 125)
    ln = o("line~", x + 70, y + 150)
    c(pk, 0, m, 0); c(m, 0, ln, 0)
    return up, ln


# melody: a soft sine in nature, a brighter saw in the city, a glass partial in the cold
mel_up, mel_env = note_env(X, Y + 30, ix("/note/melody"), 70, 0.75, 1400)
mel_mt = o("mtof", X, Y + 60)
c(mel_up, 0, mel_mt, 0)
mel_f0 = glide(mel_mt, X, Y + 85, 60)
mel_vib = o("cycle~ 4.8", X + 90, Y + 110)
mel_vd = o("*~ 0.004", X + 90, Y + 135)
mel_v1 = o("+~ 1.", X + 90, Y + 160)
c(mel_vib, 0, mel_vd, 0); c(mel_vd, 0, mel_v1, 0)
mel_f = mul(mel_f0, mel_v1, X, Y + 160)
mel_sin = o("cycle~", X, Y + 210)
mel_saw = o("tri~", X + 70, Y + 210)
mel_x4 = o("*~ 4.", X + 140, Y + 185)
mel_gl = o("cycle~", X + 140, Y + 210)
c(mel_f, 0, mel_sin, 0); c(mel_f, 0, mel_saw, 0); c(mel_f, 0, mel_x4, 0); c(mel_x4, 0, mel_gl, 0)
mel_un = o("*~ -1.", X + 220, Y + 185)
mel_un1 = o("+~ 1.", X + 220, Y + 210)
c(urban, 0, mel_un, 0); c(mel_un, 0, mel_un1, 0)
mel_a = mul(mel_sin, mel_un1, X, Y + 240)
mel_b0 = mul(mel_saw, urban, X + 70, Y + 240)
mel_b = o("*~ 0.35", X + 70, Y + 265)
c(mel_b0, 0, mel_b, 0)
mel_c0 = mul(mel_gl, cold, X + 140, Y + 240)
mel_c = o("*~ 0.15", X + 140, Y + 265)
c(mel_c0, 0, mel_c, 0)
mel_sum = o("+~", X, Y + 295)
c(mel_a, 0, mel_sum, 0); c(mel_b, 0, mel_sum, 0); c(mel_c, 0, mel_sum, 0)
mel_lp = o("lores~ 1600 0.2", X, Y + 325)
c(mel_sum, 0, mel_lp, 0)
mel_am = mul(mel_lp, mel_env, X, Y + 355)
mel_on = mul(mel_am, nt_on, X, Y + 385)
mel_out = o("*~ 0.13", X, Y + 415)
c(mel_on, 0, mel_out, 0)
mel_l, mel_r = lfo_pan(mel_out, 0.11, X, Y + 445)
to_out(mel_l, mel_r, 0.9, bus="notes")

# bass: sine + a little saw, low-passed, with a slow portamento
X2 = X + 350
bs_up, bs_env = note_env(X2, Y + 30, ix("/note/bass"), 60, 0.8, 1500)
bs_mt = o("mtof", X2, Y + 60)
c(bs_up, 0, bs_mt, 0)
bs_f = glide(bs_mt, X2, Y + 85, 70)
bs_s = o("cycle~", X2, Y + 210)
bs_w = o("saw~", X2 + 70, Y + 210)
bs_wg = o("*~ 0.12", X2 + 70, Y + 235)
c(bs_f, 0, bs_s, 0); c(bs_f, 0, bs_w, 0); c(bs_w, 0, bs_wg, 0)
bs_sum = o("+~", X2, Y + 265)
c(bs_s, 0, bs_sum, 0); c(bs_wg, 0, bs_sum, 1)
bs_lp = o("lores~ 260 0.1", X2, Y + 295)
c(bs_sum, 0, bs_lp, 0)
bs_am = mul(bs_lp, bs_env, X2, Y + 325)
bs_on = mul(bs_am, nt_on, X2, Y + 355)
bs_out = o("*~ 0.22", X2, Y + 385)
c(bs_on, 0, bs_out, 0)
to_out(bs_out, bs_out, 0.1, bus="notes")

# arp: a small bell (sine + inharmonic partial) with a dotted-8th echo
X3 = X + 650
ar_up = o("unpack f f f", X3, Y + 30)
c(rt, ix("/note/arp"), ar_up, 0)
ar_mt = o("mtof", X3, Y + 60)
ar_x = o("* 2.76", X3 + 70, Y + 85)
c(ar_up, 0, ar_mt, 0); c(ar_mt, 0, ar_x, 0)
ar_o1 = o("cycle~", X3, Y + 110)
ar_o2 = o("cycle~", X3 + 70, Y + 110)
c(ar_mt, 0, ar_o1, 0); c(ar_x, 0, ar_o2, 0)
ar_g2 = o("*~ 0.35", X3 + 70, Y + 135)
c(ar_o2, 0, ar_g2, 0)
ar_s = o("+~", X3, Y + 165)
c(ar_o1, 0, ar_s, 0); c(ar_g2, 0, ar_s, 1)
ar_vn = o("/ 127.", X3 + 140, Y + 60)
c(ar_up, 1, ar_vn, 0)
ar_m = o("message $1 4 0 1800", X3 + 140, Y + 85)
ar_env = o("line~", X3 + 140, Y + 110)
c(ar_vn, 0, ar_m, 0); c(ar_m, 0, ar_env, 0)
ar_am = mul(ar_s, ar_env, X3, Y + 195)
ar_on = mul(ar_am, nt_on, X3, Y + 225)
ar_in = o("+~", X3, Y + 255)
c(ar_on, 0, ar_in, 0)
ar_tin = o("tapin~ 2000", X3, Y + 285)
ar_tap = o("tapout~ 375", X3, Y + 310)
c(ar_in, 0, ar_tin, 0); c(ar_tin, 0, ar_tap, 0)
ar_dt = o("* 3.", X3 + 100, Y + 285)
c(six, 0, ar_dt, 0); c(ar_dt, 0, ar_tap, 0)
ar_fb = o("*~ 0.4", X3 + 100, Y + 310)
c(ar_tap, 0, ar_fb, 0); c(ar_fb, 0, ar_in, 1)
ar_mix = o("+~", X3, Y + 340)
c(ar_on, 0, ar_mix, 0); c(ar_tap, 0, ar_mix, 1)
ar_out = o("*~ 0.07", X3, Y + 370)
c(ar_mix, 0, ar_out, 0)
ar_l, ar_r = lfo_pan(ar_out, 0.17, X3, Y + 400)
to_out(ar_l, ar_r, 0.9, bus="notes")

# hits: the one-shot crossed by the playhead (knock, tick, rustle, tink, glass, clack, drop)
X4 = X + 1000
note("HITS - one per kind of line crossed: knock (major road) tick (road) rustle (path) clack (rail) drop (river) glass (boundary) tink (airport, ferry)", X4, Y + 5)
pr = o("route knock tick rustle tink glass clack drop", X4, Y + 30)
c(rt, ix("/note/perc"), pr, 0)
hits = o("+~", X4, Y + 420)


def hit_env(i, msg, x):
    m = o(f"message {msg}", x, Y + 60)
    c(pr, i, m, 0)
    ln = o("line~", x, Y + 85)
    c(m, 0, ln, 0)
    return ln


# knock: a falling sine
k_f = o("message 760 0 240 18", X4, Y + 115)
c(pr, 0, k_f, 0)
k_fl = o("line~", X4, Y + 140)
c(k_f, 0, k_fl, 0)
k_o = o("cycle~", X4, Y + 165)
c(k_fl, 0, k_o, 0)
c(mul(k_o, hit_env(0, "$1 0 0 90", X4), X4, Y + 195), 0, hits, 0)
# tick: very short high band of noise
t_n = o("noise~", X4 + 90, Y + 115)
t_f = o("svf~ 7200 0.8", X4 + 90, Y + 140)
c(t_n, 0, t_f, 0)
t_a = o("*~", X4 + 90, Y + 195)
c(t_f, 2, t_a, 0); c(hit_env(1, "$1 0 0 9", X4 + 90), 0, t_a, 1)
t_g = o("*~ 0.8", X4 + 90, Y + 220)
c(t_a, 0, t_g, 0); c(t_g, 0, hits, 0)
# rustle: high noise
r_n = o("noise~", X4 + 180, Y + 115)
r_f = o("svf~ 4500 0.3", X4 + 180, Y + 140)
c(r_n, 0, r_f, 0)
r_a = o("*~", X4 + 180, Y + 195)
c(r_f, 1, r_a, 0); c(hit_env(2, "$1 4 0 50", X4 + 180), 0, r_a, 1)
r_g = o("*~ 0.3", X4 + 180, Y + 220)
c(r_a, 0, r_g, 0); c(r_g, 0, hits, 0)
# tink: two inharmonic sines
m_o1 = o("cycle~ 2300", X4 + 270, Y + 115)
m_o2 = o("cycle~ 3535", X4 + 340, Y + 115)
m_s = o("+~", X4 + 270, Y + 140)
c(m_o1, 0, m_s, 0); c(m_o2, 0, m_s, 1)
m_a = mul(m_s, hit_env(3, "$1 0 0 220", X4 + 270), X4 + 270, Y + 195)
m_g = o("*~ 0.18", X4 + 270, Y + 220)
c(m_a, 0, m_g, 0); c(m_g, 0, hits, 0)
# glass: a high ring
g_o1 = o("cycle~ 1760", X4 + 400, Y + 115)
g_o2 = o("cycle~ 4858", X4 + 470, Y + 115)
g_g2 = o("*~ 0.4", X4 + 470, Y + 140)
c(g_o2, 0, g_g2, 0)
g_s = o("+~", X4 + 400, Y + 140)
c(g_o1, 0, g_s, 0); c(g_g2, 0, g_s, 1)
g_a = mul(g_s, hit_env(4, "$1 0 0 450", X4 + 400), X4 + 400, Y + 195)
g_g = o("*~ 0.18", X4 + 400, Y + 220)
c(g_a, 0, g_g, 0); c(g_g, 0, hits, 0)
# clack: a metallic knock
cl_n = o("noise~", X4 + 530, Y + 115)
cl_b = mul(cl_n, hit_env(5, "$1 0 0 40", X4 + 530), X4 + 530, Y + 140)
cl_r = o("reson~ 1 1300 12", X4 + 530, Y + 195)
c(cl_b, 0, cl_r, 0)
cl_g = o("*~ 2.5", X4 + 530, Y + 220)
c(cl_r, 0, cl_g, 0); c(cl_g, 0, hits, 0)
# drop: a falling water drop
d_f = o("message 1900 0 420 90", X4 + 640, Y + 115)
c(pr, 6, d_f, 0)
d_fl = o("line~", X4 + 640, Y + 140)
c(d_f, 0, d_fl, 0)
d_o = o("cycle~", X4 + 640, Y + 165)
c(d_fl, 0, d_o, 0)
d_a = mul(d_o, hit_env(6, "$1 1 0 140", X4 + 640), X4 + 640, Y + 195)
d_g = o("*~ 0.5", X4 + 640, Y + 220)
c(d_a, 0, d_g, 0); c(d_g, 0, hits, 0)
hits_on = mul(hits, nt_on, X4, Y + 450)
hits_out = o("*~ 0.3", X4, Y + 480)
c(hits_on, 0, hits_out, 0)
hits_l, hits_r = lfo_pan(hits_out, 0.23, X4, Y + 510)
to_out(hits_l, hits_r, 0.2, bus="notes")
c(hits_l, 0, rh, 0); c(hits_r, 0, rh, 0)      # also through the rhythm's ping-pong echo

# MIDI out: the pitched notes also go to makenote -> noteout (added to the file below; double-click
# noteout in Max to choose the port, e.g. the IAC bus, so a DAW can play them)
MIDI_OUT = []
for i, (name, ch) in enumerate((("/note/melody", 1), ("/note/bass", 2), ("/note/arp", 3))):
    x = X + i * 350
    gt = o("gate 1", x, Y + 570)                 # closed unless /midi/max is 1
    feed(ix("/midi/max"), gt, 0)
    c(rt, ix(name), gt, 1)
    up = o("unpack f f f", x, Y + 595)
    mk = o("makenote 100 250", x, Y + 620)
    c(gt, 0, up, 0)
    c(up, 0, mk, 0); c(up, 1, mk, 1); c(up, 2, mk, 2)
    MIDI_OUT.append((mk, ch))
note("MIDI OUT (off unless 'Also MIDI from Max' is ticked on the page) - noteout boxes below: melody ch 1, bass ch 2, arp ch 3. Double-click one to choose the port (e.g. the IAC bus), not the built-in synth", X, Y + 545)

# ---------------------------------------------------------------- space: reverb
X, Y = 700, 1990
note("SPACE - feedback-delay reverb (water and trees make it bigger)", X, Y - 50)
rv_fb_in = o("+~", X, Y + 20)
c(rev_in, 0, rv_fb_in, 0)
rv_tin = o("tapin~ 5000", X, Y + 50)
c(rv_fb_in, 0, rv_tin, 0)
taps = []
for i, ms in enumerate([113, 271, 467, 809]):
    t = o(f"tapout~ {ms}", X + i * 80, Y + 80)
    c(rv_tin, 0, t, 0)
    taps.append(t)
wl_ = o("+~", X, Y + 120)
wr_ = o("+~", X + 120, Y + 120)
c(taps[0], 0, wl_, 0); c(taps[2], 0, wl_, 1)
c(taps[1], 0, wr_, 0); c(taps[3], 0, wr_, 1)
wall = o("+~", X + 330, Y + 120)
c(wl_, 0, wall, 0); c(wr_, 0, wall, 1)
damp = o("onepole~ 2500", X + 330, Y + 150)
fb = o("*~ 0.", X + 330, Y + 180)
c(wall, 0, damp, 0); c(damp, 0, fb, 0); c(fb, 0, rv_fb_in, 1)
fb_amt = scale(REVERB, 0.12, 0.1, X + 500, Y + 120)
c(fb_amt, 0, fb, 1)
wet0 = level(REVERB, 0.6, X + 500, Y + 20)
wet_mix = glide(scale(ix("/mix/reverb"), 1.0, None, X + 600, Y + 20), X + 600, Y + 45)
wet = mul(wet0, wet_mix, X + 500, Y + 75)
wet_l = mul(wl_, wet, X, Y + 160)
wet_r = mul(wr_, wet, X + 120, Y + 160)
c(wet_l, 0, out_l, 1); c(wet_r, 0, out_r, 1)

# ---------------------------------------------------------------- out
note("OUT - soft limit, master level, speaker (click to start)", 20, 1940)
clip_l = o("tanh~", 20, 1990)
clip_r = o("tanh~", 160, 1990)
c(out_l, 0, clip_l, 0); c(out_r, 0, clip_r, 0)
master0 = glide(scale(ix("/mix/master"), 0.7, None, 300, 1990), 300, 2015)
note("PLAY / STOP from the page (/transport/play): fades the master in or out", 420, 1990)
playing = glide(scale(ix("/transport/play"), 1.0, None, 420, 2010), 420, 2035, 400)
master = mul(master0, playing, 300, 2070)
mast_l = mul(clip_l, master, 20, 2015)
mast_r = mul(clip_r, master, 160, 2015)
dac = o("ezdac~", 20, 2045)
c(mast_l, 0, dac, 0); c(mast_r, 0, dac, 1)

out = os.path.join(HERE, "city_drone.maxpat")
P.check()
P.save(out, check=False)

# tidy what maxpylang writes: comments without the word "comment", messages without a leading
# space, and a window big enough to start with
with open(out) as f:
    d = json.load(f)
for b in d["patcher"]["boxes"]:
    box = b["box"]
    if box["maxclass"] == "comment" and box.get("text", "").startswith("comment "):
        box["text"] = box["text"][len("comment "):]
        box["patching_rect"][2] = max(box["patching_rect"][2], 7 * len(box["text"]))
    if box["maxclass"] == "message":
        box["text"] = box.get("text", "").strip()
d["patcher"]["rect"] = [40, 60, 1840, 1100]
# never the same cord twice (Max refuses the copy with "outlet_add: already in table")
seen, lines = set(), []
for l in d["patcher"]["lines"]:
    key = (tuple(l["patchline"]["source"]), tuple(l["patchline"]["destination"]))
    if key not in seen:
        seen.add(key)
        lines.append(l)
d["patcher"]["lines"] = lines
ids = {b["box"]["id"] for b in d["patcher"]["boxes"]}
for k, (mk, ch) in enumerate(MIDI_OUT):
    x, y = mk._dict["box"]["patching_rect"][:2]
    nid = f"obj-noteout-{k}"
    d["patcher"]["boxes"].append({"box": {"id": nid, "maxclass": "newobj", "text": f"noteout {ch}", "numinlets": 3, "numoutlets": 0,
                                          "patching_rect": [x, y + 30, 70, 22]}})
    for outlet, inlet in ((0, 0), (1, 1)):
        d["patcher"]["lines"].append({"patchline": {"source": [mk._dict["box"]["id"], outlet], "destination": [nid, inlet]}})
with open(out, "w") as f:
    json.dump(d, f, indent=2)
print("saved", out)
