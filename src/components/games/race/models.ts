// Everything you see in Race the Sun is built here out of simple shapes, so
// the game has no model files to download. Each model is merged into one mesh
// with its colors baked in, which keeps it quick on phones.

import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { BUS_LEN, BUS_TOP, RAMP_LEN } from "./logic";

type V3 = [number, number, number];

// Collects colored shapes and merges them into a single geometry.
class Kit {
    private parts: THREE.BufferGeometry[] = [];

    add(geo: THREE.BufferGeometry, color: THREE.ColorRepresentation, pos: V3 = [0, 0, 0], rot: V3 = [0, 0, 0], scale: V3 = [1, 1, 1]) {
        const g = geo.index ? geo.toNonIndexed() : geo.clone();
        geo.dispose();
        g.deleteAttribute("uv");
        g.applyMatrix4(new THREE.Matrix4().compose(
            new THREE.Vector3(...pos), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), new THREE.Vector3(...scale),
        ));
        const c = new THREE.Color(color), n = g.attributes.position.count;
        const colors = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) c.toArray(colors, i * 3);
        g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
        this.parts.push(g);
        return this;
    }

    build(): THREE.BufferGeometry {
        const merged = mergeGeometries(this.parts);
        this.parts.forEach((p) => p.dispose());
        return merged;
    }
}

const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
const rbox = (w: number, h: number, d: number, r = 0.08) => new RoundedBoxGeometry(w, h, d, 3, r);
const cyl = (top: number, bottom: number, h: number, seg = 18) => new THREE.CylinderGeometry(top, bottom, h, seg);
const ball = (r: number, seg = 16) => new THREE.SphereGeometry(r, seg, Math.max(8, seg - 4));
const pill = (r: number, len: number) => new THREE.CapsuleGeometry(r, len, 5, 12);

// Stable pseudo-random value in [0, 1) for an integer, so the street looks the same every time you pass it.
export const hash = (i: number) => {
    const x = Math.sin(i * 127.1 + 311.7) * 43758.5453;
    return x - Math.floor(x);
};
const pick = <T,>(list: T[], seed: number) => list[Math.floor(hash(seed) * list.length)];

// ---------------------------------------------------------------- materials

// The street curves away over the horizon. Every material shares this bend.
export const bend = { value: new THREE.Vector2(0, -0.0011) };

function bending<T extends THREE.Material>(m: T): T {
    m.onBeforeCompile = (shader) => {
        shader.uniforms.uBend = bend;
        shader.vertexShader = "uniform vec2 uBend;\n" + shader.vertexShader.replace("#include <project_vertex>", `#include <project_vertex>
            float bendZ = max(0.0, -mvPosition.z - 6.0);
            mvPosition.xy += uBend * bendZ * bendZ;
            gl_Position = projectionMatrix * mvPosition;`);
    };
    return m;
}

export function makeMaterials() {
    const matte = () => bending(new THREE.MeshLambertMaterial({ vertexColors: true }));
    const shiny = () => bending(new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 70, specular: 0x555555 }));
    return {
        // things that shadows fall on get their own copies: sharing one material
        // between both kinds makes three.js set it up again many times a frame
        matte: matte(), shiny: shiny(), matteShaded: matte(), shinyShaded: shiny(),
        gold: bending(new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 90, specular: 0xffe9a8, emissive: 0xc77700, emissiveIntensity: 0.55 })),
        glow: bending(new THREE.MeshBasicMaterial({ vertexColors: true, fog: true })),
        // house windows: reflect the sky by day, light up as it gets late
        windows: bending(new THREE.MeshBasicMaterial({ vertexColors: true })),
        halo: bending(new THREE.MeshBasicMaterial({
            color: 0xffd58a, vertexColors: true, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, forceSinglePass: true, fog: false,
        })),
    };
}
export type Materials = ReturnType<typeof makeMaterials>;

export const blobMaterial = () => bending(new THREE.MeshBasicMaterial({ color: 0x101428, transparent: true, opacity: 0.32, depthWrite: false }));

export function pictureMaterial(texture: THREE.Texture) {
    return bending(new THREE.MeshBasicMaterial({ map: texture, transparent: true }));
}

function picture(w: number, h: number, paint: (ctx: CanvasRenderingContext2D) => void) {
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    paint(canvas.getContext("2d")!);
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
}
const FONT = `Inter, "Segoe UI", system-ui, sans-serif`;

// ---------------------------------------------------------------- the runner

export interface Runner {
    root: THREE.Group;      // stands on the ground
    body: THREE.Group;      // everything, pivoting around the hips
    chest: THREE.Group; head: THREE.Group;
    arms: [THREE.Group, THREE.Group]; elbows: [THREE.Group, THREE.Group];
    legs: [THREE.Group, THREE.Group]; knees: [THREE.Group, THREE.Group];
    tails: [THREE.Object3D, THREE.Object3D]; strings: THREE.Group;
}

export const HIP = 0.8;

export function makeRunner(mats: Materials): Runner {
    const mesh = (geo: THREE.BufferGeometry, m: THREE.Material = mats.matte) => {
        const o = new THREE.Mesh(geo, m);
        o.castShadow = true;
        return o;
    };
    const at = (parent: THREE.Object3D, x: number, y: number, z: number) => {
        const g = new THREE.Group();
        g.position.set(x, y, z);
        parent.add(g);
        return g;
    };
    const COAT = 0x2c3f7d, COAT_DARK = 0x22315f, SKIN = 0xf4c39c, HAIR = 0x6b3d1f, SHOE = 0xff6b1a;

    const root = new THREE.Group();
    const body = at(root, 0, HIP, 0);

    // chest: coat, shirt, collar, and the tallis bag worn as a backpack
    const chest = at(body, 0, 0, 0);
    chest.add(mesh(new Kit()
        .add(cyl(0.25, 0.34, 0.66, 20), COAT, [0, 0.32, 0], [0, 0, 0], [1, 1, 0.78])
        .add(ball(0.26), COAT, [0, 0.62, 0], [0, 0, 0], [1.08, 0.55, 0.78])
        .add(box(0.2, 0.5, 0.06), 0xffffff, [0, 0.42, -0.215], [-0.12, 0, 0])
        .add(cyl(0.13, 0.15, 0.12, 14), 0xffffff, [0, 0.74, 0])
        .build()));
    chest.add(mesh(new Kit()
        .add(rbox(0.5, 0.52, 0.2, 0.08), 0x2f62ee, [0, 0.38, 0.32])
        .add(rbox(0.4, 0.2, 0.1, 0.04), 0x2450cc, [0, 0.24, 0.41])
        .add(box(0.52, 0.035, 0.21), 0xffc933, [0, 0.56, 0.325])
        .add(new THREE.TorusGeometry(0.1, 0.017, 6, 3), 0xffd84d, [0, 0.42, 0.43], [0, 0, Math.PI / 2])
        .add(new THREE.TorusGeometry(0.1, 0.017, 6, 3), 0xffd84d, [0, 0.42, 0.43], [0, 0, -Math.PI / 2])
        .add(box(0.07, 0.5, 0.03), 0x2450cc, [-0.18, 0.42, -0.2], [-0.1, 0, 0])
        .add(box(0.07, 0.5, 0.03), 0x2450cc, [0.18, 0.42, -0.2], [-0.1, 0, 0])
        .build(), mats.shiny));

    // coat tails that flap behind
    const tail = (s: number) => {
        const t = at(body, s * 0.15, 0.06, 0.1);
        t.add(mesh(new Kit().add(rbox(0.29, 0.5, 0.1, 0.04), COAT_DARK, [0, -0.22, 0.05]).build()));
        return t;
    };
    const tails: [THREE.Object3D, THREE.Object3D] = [tail(-1), tail(1)];

    // tzitzis
    const strings = at(body, 0, 0, 0);
    const threads = new Kit();
    for (const x of [-0.3, -0.26, 0.26, 0.3]) threads.add(cyl(0.013, 0.013, 0.42, 5), 0xffffff, [x, -0.2, 0.05]);
    strings.add(mesh(threads.build()));

    // head: face, beard, peyos and the hat
    const head = at(chest, 0, 0.78, 0);
    head.add(mesh(new Kit()
        .add(ball(0.27, 22), SKIN, [0, 0.22, 0])
        .add(ball(0.05, 10), 0xeeb189, [0, 0.2, -0.27])
        .add(ball(0.06, 10), SKIN, [-0.27, 0.2, 0])
        .add(ball(0.06, 10), SKIN, [0.27, 0.2, 0])
        .add(ball(0.25, 18), HAIR, [0, 0.09, -0.06], [0.2, 0, 0], [0.98, 0.78, 0.92])
        .add(ball(0.277, 18), HAIR, [0, 0.25, 0.035], [0, 0, 0], [1, 0.9, 0.95])
        .add(ball(0.17, 14), SKIN, [0, 0.27, -0.12], [0, 0, 0], [1.25, 0.85, 0.92])
        .add(ball(0.058, 12), 0xffffff, [-0.09, 0.275, -0.262], [0, 0, 0], [1, 1.2, 0.6])
        .add(ball(0.058, 12), 0xffffff, [0.09, 0.275, -0.262], [0, 0, 0], [1, 1.2, 0.6])
        .add(ball(0.034, 10), 0x1b1b1f, [-0.085, 0.27, -0.29], [0, 0, 0], [1, 1.2, 0.6])
        .add(ball(0.034, 10), 0x1b1b1f, [0.085, 0.27, -0.29], [0, 0, 0], [1, 1.2, 0.6])
        .add(box(0.1, 0.022, 0.03), HAIR, [-0.09, 0.355, -0.272], [0, 0, -0.12])
        .add(box(0.1, 0.022, 0.03), HAIR, [0.09, 0.355, -0.272], [0, 0, 0.12])
        .add(box(0.12, 0.025, 0.03), 0xd9685c, [0, 0.12, -0.295])
        .add(pill(0.028, 0.18), HAIR, [-0.27, 0.05, -0.05], [0, 0, 0.12])
        .add(pill(0.028, 0.18), HAIR, [0.27, 0.05, -0.05], [0, 0, -0.12])
        .build()));
    head.add(mesh(new Kit()
        .add(cyl(0.44, 0.44, 0.035, 28), 0x15161c, [0, 0.4, 0], [0.06, 0, 0])
        .add(cyl(0.23, 0.275, 0.28, 24), 0x1b1c24, [0, 0.54, 0], [0.06, 0, 0])
        .add(cyl(0.279, 0.282, 0.07, 24), 0x4a4d5e, [0, 0.45, 0], [0.06, 0, 0])
        .build(), mats.shiny));

    const arms: THREE.Group[] = [], elbows: THREE.Group[] = [], legs: THREE.Group[] = [], knees: THREE.Group[] = [];
    for (const s of [-1, 1]) {
        const arm = at(chest, s * 0.31, 0.62, 0);
        arm.add(mesh(new Kit().add(pill(0.092, 0.22), COAT, [0, -0.14, 0]).build()));
        const elbow = at(arm, 0, -0.3, 0);
        elbow.add(mesh(new Kit()
            .add(pill(0.082, 0.18), COAT, [0, -0.11, 0])
            .add(cyl(0.086, 0.086, 0.05, 12), 0xffffff, [0, -0.245, 0])
            .add(ball(0.088, 12), SKIN, [0, -0.31, 0])
            .build()));
        arms.push(arm);
        elbows.push(elbow);

        const leg = at(body, s * 0.14, 0, 0);
        leg.add(mesh(new Kit().add(pill(0.115, 0.26), 0x1f2536, [0, -0.17, 0]).build()));
        const knee = at(leg, 0, -0.36, 0);
        knee.add(mesh(new Kit()
            .add(pill(0.095, 0.24), 0x1f2536, [0, -0.15, 0])
            .add(cyl(0.088, 0.088, 0.07, 12), 0xffffff, [0, -0.31, 0])
            .add(rbox(0.2, 0.15, 0.36, 0.06), SHOE, [0, -0.37, -0.06])
            .add(rbox(0.215, 0.055, 0.38, 0.025), 0xffffff, [0, -0.425, -0.06])
            .build()));
        legs.push(leg);
        knees.push(knee);
    }

    return {
        root, body, chest, head, tails, strings,
        arms: arms as [THREE.Group, THREE.Group], elbows: elbows as [THREE.Group, THREE.Group],
        legs: legs as [THREE.Group, THREE.Group], knees: knees as [THREE.Group, THREE.Group],
    };
}

// ---------------------------------------------------------------- obstacles
// The near face of every obstacle is at z = 0, and it extends away from you.

const MESSAGES = ["5 more minutes?", "Group chat · 99+", "Breaking news!", "Flash sale!", "Snooze again?", "New episode out", "Order shipped"];
const DESTINATIONS = ["LATER", "TOMORROW", "SNOOZE", "NOT NOW"];

export function makeObstacleParts() {
    const clock = new Kit()
        .add(cyl(0.52, 0.52, 0.34, 30), 0xf43f5e, [0, 0.6, -0.3], [Math.PI / 2, 0, 0])
        .add(new THREE.TorusGeometry(0.5, 0.06, 10, 30), 0xffc933, [0, 0.6, -0.13])
        .add(cyl(0.44, 0.44, 0.02, 30), 0xfffaf0, [0, 0.6, -0.12], [Math.PI / 2, 0, 0])
        .add(box(0.05, 0.3, 0.03), 0x1f2937, [0, 0.72, -0.1])
        .add(box(0.05, 0.23, 0.03), 0x1f2937, [0.09, 0.55, -0.1], [0, 0, -2.1])
        .add(ball(0.05, 10), 0xf43f5e, [0, 0.6, -0.09])
        .add(ball(0.2, 16), 0xffc933, [-0.33, 1.08, -0.3], [0, 0, 0.6], [1, 0.75, 1])
        .add(ball(0.2, 16), 0xffc933, [0.33, 1.08, -0.3], [0, 0, -0.6], [1, 0.75, 1])
        .add(box(0.06, 0.2, 0.06), 0x475569, [0, 1.16, -0.3])
        .add(cyl(0.06, 0.04, 0.3, 10), 0x475569, [-0.3, 0.12, -0.3], [0, 0, -0.5])
        .add(cyl(0.06, 0.04, 0.3, 10), 0x475569, [0.3, 0.12, -0.3], [0, 0, 0.5]);
    for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        clock.add(box(0.03, i % 3 ? 0.05 : 0.1, 0.02), 0x475569, [Math.sin(a) * 0.37, 0.6 + Math.cos(a) * 0.37, -0.105], [0, 0, -a]);
    }

    const barrier = new Kit();
    for (const x of [-0.78, 0.78]) barrier
        .add(box(0.1, 1.05, 0.1), 0xe2e8f0, [x, 0.52, -0.2])
        .add(box(0.12, 0.08, 0.6), 0x64748b, [x, 0.04, -0.2])
        .add(ball(0.11, 12), 0xffb020, [x, 1.12, -0.2]);
    for (const y of [0.45, 0.82]) for (let i = 0; i < 6; i++) {
        barrier.add(box(0.335, 0.27, 0.09), i % 2 ? 0xffffff : 0xff6a1f, [-0.84 + i * 0.336, y, -0.13]);
    }

    const banner = new Kit();
    for (const x of [-1.08, 1.08]) banner
        .add(cyl(0.06, 0.06, 2.7, 10), 0xe2e8f0, [x, 1.35, -0.2])
        .add(cyl(0.18, 0.22, 0.12, 14), 0x64748b, [x, 0.06, -0.2]);
    banner.add(rbox(2.3, 1.15, 0.22, 0.1), 0xffffff, [0, 1.85, -0.2])
        .add(box(2.0, 0.1, 0.24), 0xef4444, [0, 1.3, -0.2])
        .add(ball(0.17, 14), 0xef4444, [1.1, 2.42, -0.15]);

    const phone = new Kit()
        .add(rbox(1.62, 3.15, 0.26, 0.12), 0x1c2033, [0, 1.6, -0.2])
        .add(rbox(1.68, 3.0, 0.16, 0.07), 0x9aa5c4, [0, 1.6, -0.2])
        .add(ball(0.24, 16), 0xef4444, [0.78, 3.08, -0.12]);

    const ramp = new Kit()
        .add(box(1.96, 0.14, Math.hypot(RAMP_LEN, BUS_TOP)), 0x64748b, [0, BUS_TOP / 2 - 0.08, RAMP_LEN / 2], [Math.atan2(BUS_TOP, RAMP_LEN), 0, 0]);
    for (let i = 0; i < 6; i++) {
        const k = (i + 0.7) / 6.4;
        for (const s of [-1, 1]) ramp.add(box(0.75, 0.03, 0.26), 0xffd21f, [s * 0.32, BUS_TOP * k + 0.02, RAMP_LEN * (1 - k)], [Math.atan2(BUS_TOP, RAMP_LEN), s * -0.6, 0]);
    }
    for (const x of [-0.92, 0.92]) for (const k of [0.45, 0.75]) ramp.add(box(0.1, BUS_TOP * k, 0.1), 0x475569, [x, (BUS_TOP * k) / 2 - 0.05, RAMP_LEN * (1 - k)]);

    return {
        clock: clock.build(), barrier: barrier.build(), banner: banner.build(), phone: phone.build(), ramp: ramp.build(),
        buses: [0xffc21a, 0x19b5a5, 0xef4b5a, 0x7c5cff].map((c) => makeBus(c)),
        bannerPictures: MESSAGES.map((text) => pictureMaterial(picture(512, 256, (ctx) => {
            ctx.fillStyle = "#22c55e";
            ctx.beginPath(); ctx.roundRect(26, 56, 116, 116, 30); ctx.fill();
            ctx.fillStyle = "#fff";
            ctx.beginPath(); ctx.roundRect(50, 86, 68, 46, 16); ctx.fill();
            ctx.beginPath(); ctx.moveTo(64, 126); ctx.lineTo(60, 150); ctx.lineTo(88, 128); ctx.fill();
            ctx.fillStyle = "#0f172a";
            ctx.textBaseline = "middle";
            let size = 54;
            do { ctx.font = `800 ${size}px ${FONT}`; size -= 2; } while (ctx.measureText(text).width > 336);
            ctx.fillText(text, 162, 92);
            ctx.fillStyle = "#64748b";
            ctx.font = `600 32px ${FONT}`;
            ctx.fillText("now · tap to open", 162, 148);
        }))),
        phonePicture: pictureMaterial(picture(256, 512, (ctx) => {
            const g = ctx.createLinearGradient(0, 0, 256, 512);
            g.addColorStop(0, "#22d3ee"); g.addColorStop(0.5, "#6366f1"); g.addColorStop(1, "#d946ef");
            ctx.fillStyle = g;
            ctx.beginPath(); ctx.roundRect(0, 0, 256, 512, 26); ctx.fill();
            ctx.fillStyle = "#fff";
            ctx.textAlign = "center";
            ctx.font = `800 74px ${FONT}`;
            ctx.fillText("7:59", 128, 110);
            const rows = ["#22c55e", "#f59e0b", "#ef4444", "#0ea5e9"];
            rows.forEach((c, i) => {
                ctx.fillStyle = "rgba(255,255,255,0.93)";
                ctx.beginPath(); ctx.roundRect(18, 156 + i * 84, 220, 70, 18); ctx.fill();
                ctx.fillStyle = c;
                ctx.beginPath(); ctx.roundRect(30, 169 + i * 84, 44, 44, 12); ctx.fill();
                ctx.fillStyle = "#334155";
                ctx.fillRect(88, 174 + i * 84, 120, 12);
                ctx.fillStyle = "#94a3b8";
                ctx.fillRect(88, 196 + i * 84, 84, 10);
            });
        })),
        busPictures: DESTINATIONS.map((text) => pictureMaterial(picture(256, 64, (ctx) => {
            ctx.fillStyle = "#111827";
            ctx.fillRect(0, 0, 256, 64);
            ctx.fillStyle = "#ffb020";
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.font = `900 40px ${FONT}`;
            ctx.fillText(text, 128, 35);
        }))),
    };
}
export type ObstacleParts = ReturnType<typeof makeObstacleParts>;

function makeBus(color: number) {
    const c = new THREE.Color(color), dark = c.clone().multiplyScalar(0.62), glass = 0x24344f;
    const mid = -BUS_LEN / 2, floor = 0.38, h = BUS_TOP - floor;
    const kit = new Kit()
        .add(rbox(2, h, BUS_LEN, 0.2), c, [0, floor + h / 2, mid])
        .add(box(2.03, 0.22, BUS_LEN - 0.7), 0xffffff, [0, 1.12, mid])
        .add(box(2.04, 0.16, BUS_LEN - 0.4), dark, [0, 0.52, mid])
        .add(rbox(1.7, 0.86, 0.1, 0.05), glass, [0, 1.75, -0.02])
        .add(rbox(1.7, 0.86, 0.1, 0.05), glass, [0, 1.75, -BUS_LEN + 0.02])
        .add(rbox(2.06, 0.26, 0.24, 0.08), 0x334155, [0, 0.46, -0.04])
        // roof: a lighter deck with hatches, since you run along it
        .add(box(1.6, 0.03, BUS_LEN - 0.9), c.clone().lerp(new THREE.Color(0xffffff), 0.45), [0, BUS_TOP + 0.005, mid])
        .add(box(0.7, 0.05, 0.9), 0xe2e8f0, [0, BUS_TOP + 0.02, mid + 3])
        .add(box(0.7, 0.05, 0.9), 0xe2e8f0, [0, BUS_TOP + 0.02, mid - 3]);
    for (let i = 0; i < 6; i++) for (const x of [-1.005, 1.005]) kit.add(rbox(0.05, 0.72, 1.55, 0.02), glass, [x, 1.78, -1.55 - i * 1.98]);
    for (const z of [-2.3, -BUS_LEN + 2.3]) for (const x of [-0.92, 0.92]) kit
        .add(cyl(0.42, 0.42, 0.24, 20), 0x1b1f2a, [x, 0.42, z], [0, 0, Math.PI / 2])
        .add(cyl(0.2, 0.2, 0.26, 14), 0xcbd5e1, [x, 0.42, z], [0, 0, Math.PI / 2]);
    return kit.build();
}

// Lamps on the end of the bus facing you: red when it's parked, white when it's driving at you.
export const makeBusLights = (color: number) => new Kit()
    .add(ball(0.15, 12), color, [-0.72, 0.86, 0], [0, 0, 0], [1, 1, 0.4])
    .add(ball(0.15, 12), color, [0.72, 0.86, 0], [0, 0, 0], [1, 1, 0.4]).build();

// ---------------------------------------------------------------- things to grab

export function makeItemParts() {
    // a gold coin with the sun's rays around it
    const rays = new THREE.Shape();
    for (let i = 0; i < 24; i++) {
        const a = (i / 24) * Math.PI * 2, r = i % 2 ? 0.3 : 0.43;
        if (i === 0) rays.moveTo(Math.cos(a) * r, Math.sin(a) * r); else rays.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    rays.closePath();
    const sun = new Kit()
        .add(new THREE.ExtrudeGeometry(rays, { depth: 0.07, bevelEnabled: false }), 0xff9d0a, [0, 0, -0.035])
        .add(cyl(0.27, 0.27, 0.13, 22), 0xffd21f, [0, 0, 0], [Math.PI / 2, 0, 0])
        .add(cyl(0.19, 0.19, 0.16, 22), 0xffec7a, [0, 0, 0], [Math.PI / 2, 0, 0])
        .build();
    const coffee = new Kit()
        .add(cyl(0.34, 0.25, 0.78, 22), 0xffffff, [0, 0, 0])
        .add(cyl(0.335, 0.29, 0.34, 22), 0xa85a24, [0, 0.02, 0], [0, 0, 0], [1.03, 1, 1.03])
        .add(cyl(0.38, 0.38, 0.09, 22), 0x3b2416, [0, 0.42, 0])
        .add(cyl(0.3, 0.34, 0.08, 22), 0x3b2416, [0, 0.5, 0])
        .build();
    const magnet = new Kit()
        .add(new THREE.TorusGeometry(0.32, 0.12, 12, 22, Math.PI), 0xef3340, [0, 0.02, 0])
        .add(cyl(0.12, 0.12, 0.3, 14), 0xef3340, [-0.32, -0.12, 0])
        .add(cyl(0.12, 0.12, 0.3, 14), 0xef3340, [0.32, -0.12, 0])
        .add(cyl(0.125, 0.125, 0.18, 14), 0xf1f5f9, [-0.32, -0.34, 0])
        .add(cyl(0.125, 0.125, 0.18, 14), 0xf1f5f9, [0.32, -0.34, 0])
        .build();
    const ring = new Kit().add(new THREE.TorusGeometry(0.75, 0.045, 8, 36), 0xfff1a8).build();
    return { sun, coffee, magnet, ring };
}

export type ItemParts = ReturnType<typeof makeItemParts>;

// ---------------------------------------------------------------- the street

export const TILE = 16;         // one piece of road
export const HOUSE_SLOT = 11;   // one house on each side
export const PROP_SLOT = 11;    // one tree or lamp on each side
const CURB = 4;                 // the road is this wide on each side of the middle
const HOUSE_X = 7.4;

export function makeRoad(crosswalk: boolean) {
    const kit = new Kit()
        .add(new THREE.BoxGeometry(CURB * 2, 0.2, TILE, 1, 1, 4), 0x59617c, [0, -0.1, -TILE / 2]);
    for (const s of [-1, 1]) {
        kit.add(new THREE.BoxGeometry(HOUSE_X - CURB + 10, 0.3, TILE, 1, 1, 4), 0xc6bfb8, [s * (CURB + (HOUSE_X - CURB + 10) / 2), 0, -TILE / 2])
            .add(new THREE.BoxGeometry(0.22, 0.34, TILE, 1, 1, 4), 0xeee7dc, [s * (CURB + 0.08), 0, -TILE / 2]);
        for (let i = 0; i < 4; i++) {
            kit.add(box(HOUSE_X - CURB - 0.3, 0.012, 0.05), 0xa39c96, [s * (CURB + (HOUSE_X - CURB) / 2), 0.152, -(i + 0.5) * (TILE / 4)]);
            kit.add(box(0.13, 0.012, 2.1), 0xffe9b0, [s * 1.2, 0.006, -(i + 0.5) * (TILE / 4)]);
        }
    }
    if (crosswalk) for (let i = 0; i < 8; i++) kit.add(box(0.55, 0.014, 2.6), 0xf4f1ea, [-3.5 + i, 0.008, -TILE / 2]);
    return kit.build();
}

const WALLS = [0xf2a65a, 0xe8705f, 0x5fb3b3, 0xf4d58d, 0x9c89e0, 0xef8fa3, 0x7fb069, 0xe9d8c0];
const AWNINGS = [0xe63946, 0x2a9d8f, 0x3a6df0, 0xf28c28];

// A house facing the street, built facing +x and turned around for the other side.
export function makeHouse(seed: number) {
    const w = 9.6 + hash(seed) * 1.1, floors = 2 + Math.floor(hash(seed + 1) * 4), h = 3.6 + floors * 2.7, depth = 7;
    const wall = new THREE.Color(WALLS[seed % WALLS.length]);
    const trim = wall.clone().lerp(new THREE.Color(0xffffff), 0.65), dark = wall.clone().multiplyScalar(0.55);
    const awning = pick(AWNINGS, seed + 3);
    const body = new Kit()
        .add(box(depth, h, w), wall, [-depth / 2, h / 2, 0])
        .add(box(depth + 0.1, 0.5, w + 0.04), dark, [-depth / 2, 0.25, 0])
        .add(box(depth + 0.5, 0.35, w + 0.2), trim, [-depth / 2, h, 0])
        .add(box(depth + 0.25, 0.2, w + 0.1), trim, [-depth / 2, 3.45, 0]);
    const windows = new Kit();
    const pane = (y: number, z: number, ph: number, pw: number, seedling: number) => {
        // some rooms stay dark in the evening
        windows.add(box(0.08, ph, pw), hash(seedling) > 0.28 ? 0xffffff : 0x59637d, [0.02, y, z]);
        body.add(box(0.14, 0.12, pw + 0.3), trim, [0.05, y - ph / 2 - 0.06, z]).add(box(0.1, 0.1, pw + 0.2), trim, [0.04, y + ph / 2 + 0.05, z])
            .add(box(0.12, ph, 0.07), trim, [0.03, y, z]);
    };
    for (let f = 0; f < floors; f++) for (let i = 0; i < 4; i++) pane(3.6 + f * 2.7 + 1.35, -w / 2 + (w / 4) * (i + 0.5), 1.5, 1.15, seed * 50 + f * 7 + i);
    // the shop downstairs: big windows, a door and a striped awning
    pane(1.65, -w * 0.28, 2, w * 0.32, 1);
    pane(1.65, w * 0.3, 2, w * 0.28, 1);
    body.add(box(0.14, 2.5, 1.3), dark, [0.03, 1.3, 0.1]).add(ball(0.08, 8), 0xffd84d, [0.14, 1.3, 0.5]);
    for (let i = 0; i < 8; i++) body.add(box(1.4, 0.08, w / 8), i % 2 ? 0xffffff : awning, [0.62, 2.95, -w / 2 + (w / 8) * (i + 0.5)], [0, 0, -0.35]);
    // something on the roof
    if (hash(seed + 5) > 0.5) body.add(cyl(0.9, 0.9, 1.4, 14), 0x9a6b45, [-2.4, h + 1.2, 1]).add(new THREE.ConeGeometry(1.05, 0.7, 14), 0x6e4a2f, [-2.4, h + 2.2, 1]);
    else body.add(box(1.2, 1.3, 1.6), dark, [-1.8, h + 0.7, -2]);
    return { body: body.build(), windows: windows.build() };
}

export function makeTree(seed: number) {
    const greens = [0x4fae4a, 0x67c258, 0x3f9a55];
    const kit = new Kit()
        .add(cyl(0.12, 0.18, 2.1, 10), 0x8a5a3a, [0, 1.05, 0])
        .add(box(1.1, 0.1, 1.1), 0x7a5a45, [0, 0.16, 0]);
    for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        kit.add(new THREE.IcosahedronGeometry(0.78 + hash(seed + i) * 0.25, 1), greens[i % 3], [Math.cos(a) * 0.55, 2.5 + hash(seed + i * 3) * 0.4, Math.sin(a) * 0.55]);
    }
    kit.add(new THREE.IcosahedronGeometry(0.95, 1), greens[1], [0, 3.25, 0]);
    return kit.build();
}

// The lamp hangs toward -x; flip it for the other side of the street.
export function makeLamp() {
    return {
        post: new Kit()
            .add(cyl(0.07, 0.11, 4.6, 10), 0x2f3b52, [0, 2.3, 0])
            .add(cyl(0.2, 0.25, 0.4, 12), 0x2f3b52, [0, 0.3, 0])
            .add(box(1.3, 0.09, 0.09), 0x2f3b52, [-0.6, 4.55, 0])
            .add(cyl(0.12, 0.34, 0.26, 14), 0x2f3b52, [-1.15, 4.42, 0]).build(),
        bulb: new Kit().add(ball(0.2, 12), 0xfff3cf, [-1.15, 4.26, 0]).build(),
    };
}

// A soft round glow: bright in the middle, fading to nothing at the edge.
export function makeHalo() {
    const R = 1.7, geo = new THREE.RingGeometry(0, R, 28, 6), pos = geo.attributes.position, n = pos.count;
    const colors = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) colors.fill((1 - Math.min(1, Math.hypot(pos.getX(i), pos.getY(i)) / R)) ** 2, i * 3, i * 3 + 3);
    geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    return geo;
}

// Bulbs strung across the street
export function makeStringLights() {
    const wire = new Kit(), bulbs = new Kit();
    const colors = [0xffe08a, 0xff8f8f, 0x8fe3ff, 0xb7f58a];
    const sag = (x: number) => 6.1 + (x * x) / 40;
    for (let i = 0; i < 20; i++) {
        const x = -7.2 + (i + 0.5) * 0.72;
        wire.add(box(0.76, 0.03, 0.03), 0x39415a, [x, sag(x), 0], [0, 0, Math.atan(x / 20)]);
        bulbs.add(ball(0.13, 8), colors[i % 4], [x, sag(x) - 0.17, 0]);
    }
    return { wire: wire.build(), bulbs: bulbs.build() };
}

// The shul stands across the end of the street, with its door open.
export function makeShul() {
    const STONE = 0xf5e2bb, EDGE = 0xfff4da, ROOF = 0x2f7fb8;
    const body = new Kit()
        .add(box(17, 9, 8), STONE, [0, 4.5, -5])
        .add(box(17.6, 0.5, 8.6), EDGE, [0, 9, -5])
        .add(box(7, 12, 2), STONE, [0, 6, -1.4])
        .add(new THREE.ConeGeometry(5.4, 2.6, 4), ROOF, [0, 13.2, -2.2], [0, Math.PI / 4, 0], [1, 1, 0.5])
        .add(new THREE.SphereGeometry(4, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2), ROOF, [0, 9.2, -6])
        .add(box(3.7, 4.9, 0.3), EDGE, [0, 2.45, -0.3])
        .add(cyl(1.85, 1.85, 0.3, 28), EDGE, [0, 4.7, -0.3], [Math.PI / 2, 0, 0]);
    for (const x of [-3.2, 3.2]) body.add(cyl(0.3, 0.36, 9.8, 16), EDGE, [x, 4.9, 0]);
    for (let i = 0; i < 3; i++) body.add(box(7 - i * 0.8, 0.16, 2.4 - i * 0.6), 0xe0cda4, [0, 0.08 + i * 0.16, 0.9 - i * 0.3]);
    const glow = new Kit()
        .add(box(2.9, 4.6, 0.2), 0xffdf8f, [0, 2.4, -0.15])
        .add(cyl(1.45, 1.45, 0.2, 28), 0xffdf8f, [0, 4.7, -0.15], [Math.PI / 2, 0, 0])
        .add(new THREE.TorusGeometry(1.25, 0.13, 6, 3), 0xfff0a0, [0, 9.2, -0.3], [0, 0, Math.PI / 2])
        .add(new THREE.TorusGeometry(1.25, 0.13, 6, 3), 0xfff0a0, [0, 9.2, -0.3], [0, 0, -Math.PI / 2]);
    for (const x of [-6.6, -4.9, 4.9, 6.6]) glow
        .add(box(1.05, 3.2, 0.2), 0xffcf70, [x, 4, -0.95])
        .add(cyl(0.525, 0.525, 0.2, 18), 0xffcf70, [x, 5.6, -0.95], [Math.PI / 2, 0, 0]);
    return { body: body.build(), glow: glow.build() };
}

export function makeCloud(seed: number) {
    const kit = new Kit();
    for (let i = 0; i < 5; i++) kit.add(ball(5 + hash(seed + i) * 5, 14), 0xffffff, [(i - 2) * 7, hash(seed + i * 5) * 3, 0], [0, 0, 0], [1.2, 0.62, 0.7]);
    return kit.build();
}
