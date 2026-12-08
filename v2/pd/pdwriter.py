"""A small writer for Pure Data patches: boxes, cords, subpatches, and a tidy automatic layout.

    c = Canvas("wind")
    n = c.o("noise~")                 # an object box
    f = c.o("bp~ 900 2", n)           # cords: each argument goes to the next inlet
    c.o("dac~", f, (f, 0))            # (box, outlet); None skips an inlet; a list joins several
    c.m("1 5, 0 200 5", f)            # a message box
    sub = Canvas("inner"); box = c.sub(sub, f)
"""


class Box:
    def __init__(self, canvas, kind, text, child=None):
        self.canvas, self.kind, self.text, self.child = canvas, kind, text, child
        self.i = len(canvas.boxes)
        canvas.boxes.append(self)

    def width(self):
        return max(30, 7 * len(("pd " + self.child.name) if self.child else self.text) + 12)


def esc(text):
    return " ".join(text.replace(",", " \\, ").replace("$", "\\$").split())


class Canvas:
    def __init__(self, name):
        self.name, self.boxes, self.cords, self.notes = name, [], [], []

    def _wire(self, box, ins):
        for inlet, src in enumerate(ins):
            for s in (src if isinstance(src, list) else [src]):
                if s is not None:
                    self.wire(s, box, inlet)
        return box

    def wire(self, src, dst, inlet=0):
        box, outlet = src if isinstance(src, tuple) else (src, 0)
        assert box.canvas is self and dst.canvas is self, f"cord between two canvases at {box.text} -> {dst.text}"
        cord = (box.i, outlet, dst.i, inlet)
        if cord not in self.cords:
            self.cords.append(cord)

    def o(self, text, *ins):
        return self._wire(Box(self, "obj", text), ins)

    def m(self, text, *ins):
        return self._wire(Box(self, "msg", text), ins)

    def sub(self, child, *ins):
        return self._wire(Box(self, "sub", "", child), ins)

    def note(self, text):
        self.notes.append(text)

    def _layout(self):
        """rows by distance from the sources, each box under what feeds it"""
        n = len(self.boxes)
        # a cord back to an earlier box (a timer re-arming itself) doesn't count for the rows
        down = [(a, b) for a, _o, b, _i in self.cords if a < b]
        depth = [0] * n
        for b in range(n):
            depth[b] = max([depth[a] + 1 for a, t in down if t == b], default=0)
        last = max(depth, default=0) + 1
        for b in self.boxes:              # outlets share one last row, inlets the first: their order counts
            if b.text in ("outlet", "outlet~"):
                depth[b.i] = last
        top = 24 + 20 * len(self.notes)
        pos = [None] * n

        def want(b):
            ups = [pos[a][0] + 18 * i for a, _o, t, i in self.cords if t == b.i and pos[a]]
            return min(ups) if ups else 20

        for d in sorted(set(depth)):
            row = [b for b in self.boxes if depth[b.i] == d]
            if d and d != last:
                row.sort(key=want)
            x = 20
            for b in row:
                x = max(x, want(b))
                pos[b.i] = (x, top + 30 * d)
                x += b.width() + 14
        return pos

    def render(self, root=True, at=(40, 60)):
        pos = self._layout()
        right = [p[0] + b.width() for p, b in zip(pos, self.boxes)]
        w = min(1300, max(right + [7 * len(t) for t in self.notes] + [300]) + 40)
        h = min(850, max([p[1] for p in pos] + [100]) + 70)
        out = [f"#N canvas {at[0]} {at[1]} {w} {h} 12;" if root else f"#N canvas {at[0]} {at[1]} {w} {h} {self.name} 0;"]
        for (x, y), b in zip(pos, self.boxes):
            if b.kind == "sub":
                out += b.child.render(False, (at[0] + 30, at[1] + 30))
                out.append(f"#X restore {x} {y} pd {b.child.name};")
            elif b.kind == "msg":
                out.append(f"#X msg {x} {y} {esc(b.text)};")
            else:
                out.append(f"#X obj {x} {y} {esc(b.text)};")
        # comments come after the boxes, so they don't shift the numbers the cords use
        for i, t in enumerate(self.notes):
            out.append(f"#X text 18 {8 + 18 * i} {esc(t)}, f {len(t) + 3};")
        out += [f"#X connect {a} {o} {b} {i};" for a, o, b, i in self.cords]
        return out

    def save(self, path):
        with open(path, "w") as f:
            f.write("\n".join(self.render()) + "\n")
