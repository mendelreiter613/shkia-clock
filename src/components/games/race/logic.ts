// The rules of Race the Sun: a three-lane run down the street to shul.
// Nothing here draws anything. Units are meters: `d` is distance down the
// street, `x` is sideways (lanes at -1, 0, 1 times LANE) and `y` is height.

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

// ---------------------------------------------------------------- tuning

export const LANE = 2.4;
export const SHUL_AT = 1300;
const ROW = 16;                 // the street is laid out in rows this long
const FIRST_ROW = 44;
const LAST_ROW = SHUL_AT - 50;  // the last stretch is clear

const SPEED_START = 19;
const SPEED_END = 33;
const BOOST_MULT = 1.45;        // coffee: faster, and you smash through things
export const BOOST_SECONDS = 3;
export const MAGNET_SECONDS = 6;

const GRAVITY = 40;
const JUMP_V = 13;              // about 2.1 m high
const FAST_FALL_V = -24;        // swiping down in the air
const SLIDE_SECONDS = 0.62;
const JUMP_BUFFER = 0.16;       // a press just before landing still counts
const COYOTE = 0.09;            // so does one just after running off a roof
const LANE_SPEED = 17;

export const SUN_VALUE = 0.05;  // each little sun you grab adds this many seconds
export const TRIP_COST = 4;
export const BUMP_COST = 2;     // brushing the side of a bus
// Even a perfect run takes about as long as the sun you start with, so there's
// no slack without grabbing suns, and a few trips lose the race.
export const MAX_SUN_SECONDS = 50;
export const MIN_SUN_SECONDS = 46;

export const BUS_TOP = 2.7;
export const BUS_LEN = 13;
export const RAMP_LEN = 6.5;
const ONCOMING_SPEED = 9;
const ONCOMING_WAKE = 60;       // an oncoming bus starts driving when you're this close
const STEP_UP = 0.9;            // a ledge this much above your feet is still a step, not a wall

// ---------------------------------------------------------------- world

export type Kind = "clock" | "barrier" | "banner" | "phone" | "bus";

const SHAPE: Record<Kind, { half: number; len: number; bottom: number; top: number }> = {
    clock: { half: 0.75, len: 0.7, bottom: 0, top: 1.1 },
    barrier: { half: 1, len: 0.4, bottom: 0, top: 1.05 },
    banner: { half: 1, len: 0.3, bottom: 1.15, top: 3.4 },
    phone: { half: 0.8, len: 0.4, bottom: 0, top: 3.2 },
    bus: { half: 1, len: BUS_LEN, bottom: 0, top: BUS_TOP },
};

export interface Obstacle {
    id: number; kind: Kind; lane: number; d: number; len: number;
    ramp: boolean; oncoming: boolean;
    style: number;                                  // which color or message it wears
    smashed: null | { t: number; side: number };    // flying off, and which way
}

export interface Item {
    id: number; kind: "sun" | "coffee" | "magnet"; x: number; y: number; d: number; taken: boolean;
}

export type GameEventType = "sun" | "coffee" | "magnet" | "jump" | "land" | "slide" | "lane" | "trip" | "bump" | "smash";
export interface GameEvent { type: GameEventType; x: number; y: number; d: number }

export interface World {
    d: number; elapsed: number; budget: number; bonus: number; speed: number;
    lane: number; fromLane: number; x: number;
    y: number; vy: number; grounded: boolean; coyote: number; jumpBuffer: number;
    sliding: number; slideQueued: boolean;
    boost: number; magnet: number;
    safe: number;       // just tripped: small things can't trip you again yet
    shoved: number;     // being pushed clear of a bus
    obstacles: Obstacle[]; items: Item[]; events: GameEvent[];
    nextRow: number; rowsToPower: number; pending: string[]; chain: boolean[];
    nextId: number;
    suns: number; trips: number; coffees: number;
}

export function newWorld(budget: number): World {
    const w: World = {
        d: 0, elapsed: 0, budget, bonus: 0, speed: 0,
        lane: 0, fromLane: 0, x: 0,
        y: 0, vy: 0, grounded: true, coyote: 0, jumpBuffer: 0,
        sliding: 0, slideQueued: false,
        boost: 0, magnet: 0, safe: 0, shoved: 0,
        obstacles: [], items: [], events: [],
        nextRow: FIRST_ROW, rowsToPower: 9, pending: [], chain: [false, false, false],
        nextId: 1,
        suns: 0, trips: 0, coffees: 0,
    };
    layStreet(w);
    return w;
}

export const sunLeft = (w: World) => Math.max(0, w.budget + w.bonus - w.elapsed);
export const progress = (w: World) => clamp01(w.d / SHUL_AT);

// ---------------------------------------------------------------- the street

// Each pattern is a few rows, nearest first, one letter per lane:
//   .  clear           c  little suns to grab
//   J  jump it         S  slide under it       P  giant phone, go around
//   R  parked bus with a ramp up to its roof   B  parked bus
//   M  oncoming bus (its lane needs two clear rows after it)
// Every row leaves a way through that's at most one lane over.
const PATTERNS: { from: number; rows: string[] }[] = [
    { from: 0, rows: [".J.", "c.c", "JcJ"] },
    { from: 0, rows: ["c.P", "c.P", ".c."] },
    { from: 0, rows: ["S.c", ".cJ", "Jc."] },
    { from: 0, rows: ["R.J", "B.c", "Bc."] },
    { from: 0, rows: ["JJJ", ".c."] },
    { from: 0.03, rows: ["cRc", ".B.", "JBJ"] },
    { from: 0.03, rows: ["SSS", "c.c"] },
    { from: 0.05, rows: ["PJP", ".c.", "PSP"] },
    { from: 0.08, rows: ["BcB", "BJB", "BcB"] },
    { from: 0.08, rows: ["RcP", "B.J", "BPc"] },
    { from: 0.1, rows: ["cM.", "c.c", "..c"] },
    { from: 0.1, rows: ["PcJ", "J.P", "cP."] },
    { from: 0.18, rows: ["MJ.", ".cS", "..c"] },
    { from: 0.22, rows: ["BSB", "BJB", "BSB"] },
    { from: 0.22, rows: ["PPc", ".cJ", "cPP"] },
    { from: 0.25, rows: ["SPJ", "cPc", "JPS"] },
    { from: 0.25, rows: ["McM", ".J.", ".c."] },
    { from: 0.3, rows: [".c.", "PRP", "SBJ", "cBc"] },
    { from: 0.3, rows: ["JJJ", "SSS", "ccc"] },
    { from: 0.4, rows: ["PSP", "PJP", "cPc"] },
    { from: 0.45, rows: ["PPJ", "PcP", "SPP"] },
    { from: 0.5, rows: ["MSM", ".c.", ".P."] },
    { from: 0.55, rows: ["JJJ", "PPS", "JJJ"] },
    { from: 0.6, rows: ["BPc", "BcP", "BPJ", "BSP"] },
    { from: 0.65, rows: ["SSS", "JJJ", "SSS"] },
];

let lastPattern = -1;
function pickRows(p: number): string[] {
    // lean toward the newest patterns, and never the same one twice in a row
    const open = PATTERNS.map((pt, i) => ({ i, wt: i === lastPattern || pt.from > p ? 0 : 1 + pt.from * 5 }));
    let r = Math.random() * open.reduce((a, o) => a + o.wt, 0);
    const pick = open.find((o) => o.wt > 0 && (r -= o.wt) <= 0) ?? open[0];
    lastPattern = pick.i;
    const flip = Math.random() < 0.5;
    const rows = PATTERNS[pick.i].rows.map((row) => (flip ? [...row].reverse().join("") : row));
    // breathing room between patterns, less of it as you get close
    if (Math.random() > 0.35 + p * 0.65) rows.push("...");
    return rows;
}

function layStreet(w: World) {
    while (w.nextRow < w.d + 150 && w.nextRow < LAST_ROW) {
        if (w.pending.length === 0) w.pending = pickRows(w.nextRow / SHUL_AT);
        const row = w.pending.shift()!;
        const start = w.nextRow, mid = start + ROW / 2;
        w.rowsToPower--;
        let power: number | null = null;
        if (w.rowsToPower <= 0) {
            const spots = [0, 1, 2].filter((i) => row[i] === "c" || row[i] === ".");
            if (spots.length > 0) {
                power = spots[Math.floor(Math.random() * spots.length)];
                w.rowsToPower = 14 + Math.floor(Math.random() * 5);
            }
        }

        const sunAt = (lane: number, y: number, d: number) =>
            w.items.push({ id: w.nextId++, kind: "sun", x: lane * LANE, y, d, taken: false });
        const add = (kind: Kind, lane: number, d: number, extra: Partial<Obstacle> = {}) =>
            w.obstacles.push({
                id: w.nextId++, kind, lane, d, len: SHAPE[kind].len, ramp: false, oncoming: false,
                style: Math.floor(Math.random() * 1000), smashed: null, ...extra,
            });

        for (let i = 0; i < 3; i++) {
            const lane = i - 1, c = row[i];
            const roof = c === "R" || (c === "B" && w.chain[i]);
            w.chain[i] = roof;
            if (power === i) {
                w.items.push({ id: w.nextId++, kind: Math.random() < 0.55 ? "coffee" : "magnet", x: lane * LANE, y: 0.9, d: mid, taken: false });
                continue;
            }
            switch (c) {
                case "c":
                    for (let k = -2; k <= 2; k++) sunAt(lane, 0.8, mid + k * 2.6);
                    break;
                case "J":
                    add(Math.random() < 0.5 ? "clock" : "barrier", lane, mid);
                    if (Math.random() < 0.45) for (let k = -2; k <= 2; k++) sunAt(lane, 2.6 - k * k * 0.32, mid + 0.3 + k * 2);
                    break;
                case "S":
                    add("banner", lane, mid);
                    if (Math.random() < 0.45) for (let k = -1; k <= 1; k++) sunAt(lane, 0.5, mid + k * 2);
                    break;
                case "P":
                    add("phone", lane, mid);
                    break;
                case "R":
                    add("bus", lane, start + 1.5, { ramp: true });
                    for (let k = 0; k < 3; k++) sunAt(lane, BUS_TOP * ((k + 0.7) / 3) + 0.8, start + 1.5 - RAMP_LEN + (k + 0.7) * (RAMP_LEN / 3));
                    break;
                case "B":
                    add("bus", lane, start + 1.5);
                    break;
                case "M": {
                    const speed = speedAt(start);
                    add("bus", lane, start + (ONCOMING_SPEED * ONCOMING_WAKE) / speed, { oncoming: true });
                    break;
                }
            }
            if (roof) for (let k = -2; k <= 2; k++) sunAt(lane, BUS_TOP + 0.8, mid + k * 2.4);
        }
        w.nextRow += ROW;
    }
}

// ---------------------------------------------------------------- controls

export function moveLane(w: World, dir: -1 | 1) {
    const to = Math.max(-1, Math.min(1, w.lane + dir));
    if (to === w.lane) return;
    w.fromLane = w.lane;
    w.lane = to;
    emit(w, "lane");
}

export function jump(w: World) {
    w.jumpBuffer = JUMP_BUFFER;
}

export function slide(w: World) {
    w.jumpBuffer = 0;
    if (w.grounded) {
        w.sliding = SLIDE_SECONDS;
        emit(w, "slide");
    } else {
        w.vy = Math.min(w.vy, FAST_FALL_V);
        w.slideQueued = true;
    }
}

// ---------------------------------------------------------------- one tick

const emit = (w: World, type: GameEventType, x = w.x, y = w.y, d = w.d) => { w.events.push({ type, x, y, d }); };
const speedAt = (d: number) => lerp(SPEED_START, SPEED_END, clamp01(d / SHUL_AT));

// How high the bus (or its ramp) is right here, or null if it isn't under this spot.
function busHeight(o: Obstacle, x: number, d: number): number | null {
    if (o.kind !== "bus" || o.smashed || Math.abs(x - o.lane * LANE) > SHAPE.bus.half + 0.25) return null;
    if (d >= o.d && d <= o.d + o.len) return BUS_TOP;
    if (o.ramp && d > o.d - RAMP_LEN && d < o.d) return ((d - o.d + RAMP_LEN) / RAMP_LEN) * BUS_TOP;
    return null;
}

export function groundAt(w: World, x: number, d: number): number {
    let g = 0;
    for (const o of w.obstacles) {
        const h = busHeight(o, x, d);
        if (h !== null && w.y >= h - STEP_UP) g = Math.max(g, h);
    }
    return g;
}

function laneIsClear(w: World, lane: number): boolean {
    return !w.obstacles.some((o) => !o.smashed && o.lane === lane && (o.kind === "bus" || o.kind === "phone")
        && o.d - (o.ramp ? RAMP_LEN : 0) < w.d + 8 && o.d + o.len > w.d - 1);
}

function trip(w: World, cost: number, type: "trip" | "bump") {
    w.elapsed += cost;
    w.safe = 1.2;
    w.sliding = 0;
    if (type === "trip") {
        w.trips++;
        w.speed = 4;
    } else {
        w.speed *= 0.7;
    }
    emit(w, type, w.x, w.y + 1);
}

function smash(w: World, o: Obstacle) {
    const side = o.lane === 0 ? (Math.random() < 0.5 ? -1 : 1) : o.lane;
    o.smashed = { t: 0, side };
}

export function step(w: World, dt: number) {
    w.elapsed += dt;
    w.boost = Math.max(0, w.boost - dt);
    w.magnet = Math.max(0, w.magnet - dt);
    w.safe = Math.max(0, w.safe - dt);
    w.shoved = Math.max(0, w.shoved - dt);
    w.sliding = Math.max(0, w.sliding - dt);
    w.jumpBuffer = Math.max(0, w.jumpBuffer - dt);

    const target = speedAt(w.d) * (w.boost > 0 ? BOOST_MULT : 1);
    w.speed += (target - w.speed) * Math.min(1, dt * 4);
    w.d += w.speed * dt;

    const goalX = w.lane * LANE, moveX = LANE_SPEED * dt;
    w.x = Math.abs(goalX - w.x) <= moveX ? goalX : w.x + Math.sign(goalX - w.x) * moveX;

    // up and down
    const ground = groundAt(w, w.x, w.d);
    if (w.grounded) {
        if (ground < w.y - 0.05) { w.grounded = false; w.vy = 0; w.coyote = COYOTE; }
        else w.y = ground;
    }
    w.coyote = Math.max(0, w.coyote - dt);
    if (w.jumpBuffer > 0 && (w.grounded || w.coyote > 0)) {
        w.vy = JUMP_V;
        w.grounded = false;
        w.jumpBuffer = 0;
        w.coyote = 0;
        w.sliding = 0;
        w.slideQueued = false;
        emit(w, "jump");
    }
    if (!w.grounded) {
        w.vy -= GRAVITY * dt;
        w.y += w.vy * dt;
        if (w.y <= ground) {
            w.y = ground;
            w.vy = 0;
            w.grounded = true;
            emit(w, "land");
            if (w.slideQueued) { w.slideQueued = false; w.sliding = SLIDE_SECONDS; emit(w, "slide"); }
        }
    }

    layStreet(w);

    // obstacles
    const tall = w.sliding > 0 ? 0.8 : 1.75;
    for (const o of w.obstacles) {
        if (o.smashed) { o.smashed.t += dt; continue; }
        if (o.oncoming && o.d - w.d < ONCOMING_WAKE + (ONCOMING_SPEED * ONCOMING_WAKE) / speedAt(w.d)) o.d -= ONCOMING_SPEED * dt;

        const s = SHAPE[o.kind];
        if (Math.abs(w.x - o.lane * LANE) > s.half + 0.25) continue;
        const hitsBody = w.d + 0.3 > o.d && w.d - 0.3 < o.d + o.len;

        if (o.kind === "bus") {
            const h = hitsBody ? BUS_TOP : busHeight(o, w.x, w.d);
            if (h === null || w.y >= h - STEP_UP) continue;
            if (w.boost > 0) {
                smash(w, o);
                emit(w, "smash", o.lane * LANE, 1.4, w.d + 2);
            } else if (w.shoved > 0) {
                continue;
            } else if (hitsBody && w.d + 0.3 - o.d < 1.4) {
                // ran into the back of it: get shoved to a clear lane, or up onto the roof
                trip(w, TRIP_COST, "trip");
                w.shoved = 0.45;
                const free = [w.lane - 1, w.lane + 1, w.lane - 2, w.lane + 2].find((l) => l >= -1 && l <= 1 && laneIsClear(w, l));
                if (free !== undefined) { w.fromLane = free; w.lane = free; }
                else { w.vy = 17; w.grounded = false; }
            } else {
                // brushed the side while changing lanes: bounce back
                trip(w, BUMP_COST, "bump");
                w.shoved = 0.3;
                w.lane = w.fromLane;
            }
            continue;
        }

        if (!hitsBody || w.y >= s.top - 0.15 || w.y + tall <= s.bottom) continue;
        if (w.boost > 0) {
            smash(w, o);
            emit(w, "smash", o.lane * LANE, 1, o.d);
        } else if (w.safe === 0) {
            smash(w, o);
            trip(w, TRIP_COST, "trip");
        }
    }
    w.obstacles = w.obstacles.filter((o) => (o.smashed ? o.smashed.t < 1.2 : o.d + o.len > w.d - 12));

    // things to grab
    for (const it of w.items) {
        if (it.kind === "sun" && w.magnet > 0 && Math.abs(it.d - w.d) < 11) {
            const k = Math.min(1, dt * 13);
            it.x += (w.x - it.x) * k;
            it.y += (w.y + 0.9 - it.y) * k;
            it.d += (w.d - it.d) * k + w.speed * dt * 0.6;
        }
        if (Math.abs(it.d - w.d) > 0.9 || Math.abs(it.x - w.x) > 1 || it.y < w.y - 0.5 || it.y > w.y + tall + 0.6) continue;
        it.taken = true;
        emit(w, it.kind, it.x, it.y, it.d);
        if (it.kind === "sun") { w.suns++; w.bonus += SUN_VALUE; }
        else if (it.kind === "coffee") { w.coffees++; w.boost = BOOST_SECONDS; }
        else w.magnet = MAGNET_SECONDS;
    }
    w.items = w.items.filter((it) => !it.taken && it.d > w.d - 8);
}
