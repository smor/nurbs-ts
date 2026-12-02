#!/usr/bin/env python3
# Reference values for test/testFdlibm.cjs (#270): for each function core/Fdlibm ports, arguments across its range and
# the correctly rounded double of the exact value, computed with bc at 120 decimal digits (more for huge arguments) from the arguments' exact
# decimal expansions. Python's float() of a decimal string is correctly rounded (David Gay's algorithm), so each
# reference is the double nearest to the true value (to within 1e-100 relative, far below half an ulp except at a
# midpoint, which no argument here is near).
#
#   python3 scripts/fdlibm-reference.py > test/fixtures/fdlibm-reference.json
import json, random, subprocess
from decimal import Decimal

rng = random.Random(270)
PI_BC = "(4*a(1))"

def exact(x):
    return format(Decimal(x), "f")

def uniform(lo, hi, n):
    return [rng.uniform(lo, hi) for _ in range(n)]

def logspace(lo, hi, n):
    return [10 ** rng.uniform(lo, hi) for _ in range(n)]

def signed(xs):
    return [x if rng.random() < 0.5 else -x for x in xs]

cases = []  # (name, args, bc expression)
def add(name, args, expr):
    cases.append((name, args, expr))

trig_args = (uniform(-0.8, 0.8, 120) + signed(uniform(0.8, 10, 120)) + signed(logspace(1, 6, 120)) + signed(logspace(6, 22, 80))
             + signed(logspace(22, 300, 30)) + signed(logspace(-20, -1, 40)) + [1.0, 2.0, 3.0, 1e22, 0.5, 1.5707963267948966, 3.141592653589793])
for x in trig_args:
    add("sin", [x], "s(%s)" % exact(x))
    add("cos", [x], "c(%s)" % exact(x))
    add("tan", [x], "s(%s)/c(%s)" % (exact(x), exact(x)))
for x in uniform(-1, 1, 300) + signed(logspace(-20, -1, 40)) + [0.5, -0.5, 0.975, 0.9999999]:
    t = "(%s)" % exact(x)
    add("asin", [x], "a(%s/sqrt(1-%s^2))" % (t, t))
    add("acos", [x], "%s/2-a(%s/sqrt(1-%s^2))" % (PI_BC, t, t))
for x in uniform(-3, 3, 200) + signed(logspace(-20, 20, 150)) + [1.0, 0.4375, 1.1875, 2.4375]:
    add("atan", [x], "a(%s)" % exact(x))
for _ in range(300):
    y, x = rng.uniform(-10, 10), rng.uniform(-10, 10)
    q = "a(%s/%s)" % (exact(y), exact(x))
    if x > 0: e = q
    elif y >= 0: e = "%s+%s" % (q, PI_BC)
    else: e = "%s-%s" % (q, PI_BC)
    add("atan2", [y, x], e)
for x in uniform(-1, 1, 150) + uniform(-700, 700, 200) + signed(logspace(-20, -1, 40)) + [1.0, 0.5, 709.0, -708.0]:
    add("exp", [x], "e(%s)" % exact(x))
for x in signed(logspace(-8, 1.5, 200)) + [1.0, -1.0, 0.5]:
    add("expm1", [x], "e(%s)-1" % exact(x))
for x in logspace(-300, 300, 200) + uniform(0.5, 2, 150) + [2.0, 10.0, 0.1, 1.0000001, 0.9999999]:
    add("log", [x], "l(%s)" % exact(x))
for x in signed(logspace(-8, 1.3, 200)) + [0.5, -0.5, 1.0, 3.0]:
    t = "e(2*%s)" % exact(x)
    add("tanh", [x], "(%s-1)/(%s+1)" % (t, t))
for _ in range(400):
    x = 10 ** rng.uniform(-5, 5)
    y = rng.uniform(-30, 30) if rng.random() < 0.7 else rng.uniform(-300, 300) / max(1.0, abs(x))
    add("pow", [x, y], "e(%s*l(%s))" % (exact(y), exact(x)))
# integer exponents, which the library uses most (x^2, x^3, x^6 in blends and falloffs): the six arguments at which
# Math.pow(x, 6) differs between Node 22 and Node 24 (#270), then random bases with exponents from -8 to 64
for x in [0.4117647058823529, 0.8235294117647058, 0.041666666666666664, 0.27107843137254906, 0.6151960784313726, 0.7299019607843138]:
    add("pow", [x, 6.0], "%s^6" % exact(x))
for _ in range(300):
    x = rng.uniform(-4, 4)
    n = rng.choice([-8, -3, -2, -1, 2, 3, 4, 5, 6, 7, 8, 10, 12, 16, 20, 33, 64])
    if x == 0 or abs(x) ** n > 1e300 or abs(x) ** n < 1e-300:
        continue
    add("pow", [x, float(n)], "(%s)^(%d)" % (exact(x), n))
for _ in range(300):
    x, y = rng.uniform(-1e3, 1e3), rng.uniform(-1e3, 1e3)
    add("hypot", [x, y], "sqrt(%s^2+%s^2)" % (exact(x), exact(y)))
for _ in range(50):
    x, y = 10 ** rng.uniform(-200, 200), 10 ** rng.uniform(-200, 200)
    add("hypot", [x, y], "sqrt(%s^2+%s^2)" % (exact(x), exact(y)))

# bc reduces a trigonometric argument with pi at the current scale: a huge argument needs that many more digits
def scale(args):
    big = max(abs(a) for a in args)
    return 120 + (len(str(int(big))) if big >= 1 else 0)
# and a tiny result (exp, pow down to 1e-308) needs 330 more digits after the point, or bc prints 0
program = "".join("scale=%d\n%s\n" % (scale(args) + (330 if name in ("exp", "pow") else 0), e) for name, args, e in cases)
out = subprocess.run(["bc", "-l"], input=program, capture_output=True, text=True, check=True).stdout
# bc breaks long numbers with a backslash and a newline
values = out.replace("\\\n", "").split()
assert len(values) == len(cases), (len(values), len(cases))
# (results that overflow a double are left out: the special values are tested on their own)
rows = [[name, args, float(Decimal(v))] for (name, args, _), v in zip(cases, values) if abs(float(Decimal(v))) < float("inf")]
print(json.dumps({"generator": "scripts/fdlibm-reference.py (bc -l, scale 120)", "cases": rows}))
