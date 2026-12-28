// Draws Race the Sun in 3D. It reads the world from logic.ts every frame and
// never changes it. In the scene the street runs toward -z, so distance `d`
// is at z = -d.

import * as THREE from "three";
import {
    Item, MAX_SUN_SECONDS, Obstacle, LANE, SHUL_AT, World, GameEvent, clamp01, groundAt, lerp, sunLeft,
} from "./logic";
import {
    HIP, HOUSE_SLOT, blobMaterial, ItemParts, Materials, ObstacleParts, PROP_SLOT, Runner, TILE, bend, hash, makeBusLights, makeCloud,
    makeHalo, makeHouse, makeItemParts, makeLamp, makeMaterials, makeObstacleParts, makeRoad, makeRunner, makeShul,
    makeStringLights, makeTree,
} from "./models";

export type Mode = "intro" | "run" | "won" | "lost";

const ROAD_TILES = 11;
const SLOTS = 14;
const MAX_SUNS = 140;
const MAX_BITS = 220;
const SHUL_Z = -(SHUL_AT + 7);

// ---------------------------------------------------------------- sky colors

// s: 1 = the sun high in the sky, 0 = gone.
const SKY = [
    { s: 0, top: 0x1a1147, mid: 0x6b2a78, low: 0xe0564a, sun: 0xff5a36, light: 0.9 },
    { s: 0.25, top: 0x3a3a9c, mid: 0xc25a94, low: 0xff9a4d, sun: 0xff8a3a, light: 1.7 },
    { s: 0.6, top: 0x2f78dd, mid: 0x8fbdf0, low: 0xffdf9e, sun: 0xffd75e, light: 2.3 },
    { s: 1, top: 0x1f86f0, mid: 0x6cc0ff, low: 0xcdefff, sun: 0xfff3b0, light: 2.6 },
].map((k) => ({ s: k.s, light: k.light, top: new THREE.Color(k.top), mid: new THREE.Color(k.mid), low: new THREE.Color(k.low), sun: new THREE.Color(k.sun) }));

interface Bit { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; max: number; size: number; gravity: number; spin: number }

export class RaceScene {
    private renderer: THREE.WebGLRenderer;
    private scene = new THREE.Scene();
    private camera = new THREE.PerspectiveCamera(60, 1, 0.1, 900);
    private mats: Materials = makeMaterials();
    private parts: ObstacleParts = makeObstacleParts();
    private itemParts: ItemParts = makeItemParts();
    private runner: Runner = makeRunner(this.mats);
    private blob = new THREE.Mesh(new THREE.CircleGeometry(0.42, 24), blobMaterial());

    private sky: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
    private skyRoot = new THREE.Group();
    private cloudMat = new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false, depthWrite: false });
    private sunLight = new THREE.DirectionalLight(0xffffff, 2);
    private skyLight = new THREE.HemisphereLight(0xffffff, 0x8a7a70, 1.4);
    private backLight = new THREE.DirectionalLight(0xffffff, 0.9);

    private roads: THREE.Mesh[] = [];
    private roadGeo = [makeRoad(false), makeRoad(true)];
    private houseGeo = Array.from({ length: 10 }, (_, i) => makeHouse(i));
    private houses: { side: number; body: THREE.Mesh; windows: THREE.Mesh }[] = [];
    private treeGeo = [makeTree(1), makeTree(9)];
    private lampGeo = makeLamp();
    private halo = makeHalo();
    private props: { side: number; tree: THREE.Mesh; lamp: THREE.Group }[] = [];
    private strings: THREE.Group[] = [];

    private obstacles = new Map<number, THREE.Group>();
    private powers = new Map<number, THREE.Group>();
    private busLights = [makeBusLights(0xff3344), makeBusLights(0xfff6cf)];
    private plane = new THREE.PlaneGeometry(1, 1);
    private suns: THREE.InstancedMesh;
    private bits: Bit[] = [];
    private bitMesh: THREE.InstancedMesh;
    private bitGeo = new THREE.BoxGeometry(1, 1, 1);
    private bitMat: THREE.MeshBasicMaterial;
    private rush: THREE.InstancedMesh;

    private chase = 0;          // 0 = looking at the runner, 1 = following from behind
    private camX = 0;
    private camY = 0;
    private kick = 0;
    private shake = 0;
    private phase = 0;
    private lean = 0;
    private lastX = 0;
    private slideAmount = 0;
    private flip = 0;           // seconds left of a somersault
    private squash = 0;
    private mode: Mode = "intro";
    private colors = { top: new THREE.Color(), mid: new THREE.Color(), low: new THREE.Color(), sun: new THREE.Color() };
    private slowFrames = 0;
    private frames = 0;
    private quality = 0;
    private sight = 200;        // how far down the street to draw houses and trees
    private size = { w: 1, h: 1 };

    private m4 = new THREE.Matrix4();
    private q = new THREE.Quaternion();
    private e = new THREE.Euler();
    private v = new THREE.Vector3();
    private sc = new THREE.Vector3();
    private c = new THREE.Color();
    private camPos = new THREE.Vector3();
    private camLook = new THREE.Vector3();

    constructor(private host: HTMLElement, private calm: boolean) {
        this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
        this.renderer.shadowMap.enabled = true;
        this.renderer.shadowMap.type = THREE.PCFShadowMap;
        const canvas = this.renderer.domElement;
        canvas.style.cssText = "position:absolute;inset:0;display:block";
        canvas.setAttribute("aria-label", "Race the Sun game");
        host.appendChild(canvas);

        this.scene.fog = new THREE.Fog(0xffffff, 45, 135);

        // sky
        this.sky = new THREE.Mesh(new THREE.SphereGeometry(500, 32, 24), new THREE.ShaderMaterial({
            side: THREE.BackSide, depthWrite: false, depthTest: false,
            uniforms: {
                top: { value: this.colors.top }, mid: { value: this.colors.mid }, low: { value: this.colors.low }, sun: { value: this.colors.sun },
                sunDir: { value: new THREE.Vector3(0, 0, -1) }, night: { value: 0 }, time: { value: 0 },
            },
            vertexShader: "varying vec3 dir; void main() { dir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
            fragmentShader: `
                varying vec3 dir;
                uniform vec3 top, mid, low, sun, sunDir;
                uniform float night, time;
                float rnd(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
                void main() {
                    vec3 d = normalize(dir);
                    float h = d.y + 0.1;
                    vec3 col = mix(low, mid, smoothstep(0.0, 0.2, h));
                    col = mix(col, top, smoothstep(0.16, 0.6, h));
                    float a = acos(clamp(dot(d, sunDir), -1.0, 1.0));
                    vec2 around = d.xy - sunDir.xy;
                    float rays = 0.5 + 0.5 * sin(atan(around.y, around.x) * 14.0 + time * 0.25);
                    col += sun * (0.55 * exp(-a * 7.0) + 0.16 * rays * exp(-a * 4.0));
                    col = mix(col, mix(sun, vec3(1.0, 0.98, 0.86), 0.55), smoothstep(0.088, 0.082, a));
                    vec2 cell = floor(d.xy * 90.0);
                    float star = step(0.985, rnd(cell)) * smoothstep(0.35, 0.0, length(fract(d.xy * 90.0) - 0.5));
                    col += star * night * smoothstep(0.12, 0.4, h);
                    gl_FragColor = vec4(col, 1.0);
                    #include <colorspace_fragment>
                }`,
        }));
        this.sky.renderOrder = -10;
        this.skyRoot.add(this.sky);
        for (let i = 0; i < 7; i++) {
            const cloud = new THREE.Mesh(makeCloud(i * 13), this.cloudMat);
            const a = (i / 6 - 0.5) * 2.1;
            cloud.position.set(Math.sin(a) * 330, 62 + hash(i) * 70, -Math.cos(a) * 330);
            cloud.rotation.y = -a;
            cloud.renderOrder = -9;
            this.skyRoot.add(cloud);
        }
        this.scene.add(this.skyRoot);

        // lights: the sun ahead of you, the sky above, and a little from behind so you aren't a silhouette
        const s = this.sunLight.shadow;
        this.sunLight.castShadow = true;
        s.mapSize.set(1024, 1024);
        s.bias = -0.0006;
        s.normalBias = 0.04;
        Object.assign(s.camera, { left: -13, right: 13, top: 26, bottom: -14, near: 1, far: 90 });
        this.backLight.position.set(-3, 6, 8);
        this.scene.add(this.sunLight, this.sunLight.target, this.skyLight, this.backLight, this.backLight.target);

        // street
        for (let i = 0; i < ROAD_TILES; i++) this.roads.push(this.mesh(this.roadGeo[0], this.mats.matteShaded, false, true));
        for (const side of [-1, 1]) for (let i = 0; i < SLOTS; i++) {
            const body = this.mesh(this.houseGeo[0].body, this.mats.matte, false, false);
            const windows = this.mesh(this.houseGeo[0].windows, this.mats.windows, false, false);
            this.houses.push({ side, body, windows });
            const tree = this.mesh(this.treeGeo[0], this.mats.matte, true, false);
            const lamp = new THREE.Group();
            const halo = new THREE.Mesh(this.halo, this.mats.halo);
            halo.position.set(-1.15, 4.2, 0);
            lamp.add(new THREE.Mesh(this.lampGeo.post, this.mats.matte), new THREE.Mesh(this.lampGeo.bulb, this.mats.glow), halo);
            this.scene.add(lamp);
            this.props.push({ side, tree, lamp });
        }
        const lights = makeStringLights();
        for (let i = 0; i < 3; i++) {
            const g = new THREE.Group();
            g.add(new THREE.Mesh(lights.wire, this.mats.matte), new THREE.Mesh(lights.bulbs, this.mats.glow));
            this.scene.add(g);
            this.strings.push(g);
        }
        const shul = makeShul();
        this.mesh(shul.body, this.mats.matteShaded, false, true).position.z = SHUL_Z;
        this.mesh(shul.glow, this.mats.glow, false, false).position.z = SHUL_Z;

        // little suns, sparks, and streaks for the coffee rush
        this.suns = new THREE.InstancedMesh(this.itemParts.sun, this.mats.gold, MAX_SUNS);
        this.bitMat = this.mats.glow.clone();
        this.bitMat.onBeforeCompile = this.mats.glow.onBeforeCompile;
        this.bitMat.vertexColors = false;
        this.bitMesh = new THREE.InstancedMesh(this.bitGeo, this.bitMat, MAX_BITS);
        this.bitMesh.setColorAt(0, this.c.set(0xffffff));
        this.rush = new THREE.InstancedMesh(this.bitGeo, new THREE.MeshBasicMaterial({ color: 0xfff3c0, transparent: true, opacity: 0.55, depthWrite: false }), 26);
        for (const m of [this.suns, this.bitMesh, this.rush]) { m.frustumCulled = false; this.scene.add(m); }

        this.blob.rotation.x = -Math.PI / 2;
        this.scene.add(this.runner.root, this.blob);
        // the bend moves things after three.js decides what's on screen, so don't let it hide any
        this.scene.traverse((o) => { o.frustumCulled = false; });
        this.resize();
    }

    private mesh(geo: THREE.BufferGeometry, mat: THREE.Material, cast: boolean, receive: boolean) {
        const m = new THREE.Mesh(geo, mat);
        m.castShadow = cast;
        m.receiveShadow = receive;
        this.scene.add(m);
        return m;
    }

    resize() {
        const w = Math.max(1, this.host.clientWidth), h = Math.max(1, this.host.clientHeight);
        this.size = { w, h };
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, [2, 1.5, 1][this.quality]));
        this.renderer.setSize(w, h);
        this.camera.aspect = w / h;
    }

    setMode(mode: Mode) {
        this.mode = mode;
        if (mode === "run") { this.lastX = 0; this.flip = 0; this.bits.length = 0; }
    }

    // ---------------------------------------------------------------- sparks

    private burst(x: number, y: number, z: number, n: number, colors: number[], speed: number, size: number, gravity = 14, forward = 0) {
        for (let i = 0; i < n; i++) {
            const life = 0.4 + Math.random() * 0.5;
            const bit: Bit = {
                x, y, z, vx: (Math.random() - 0.5) * 2 * speed, vy: Math.random() * speed, vz: (Math.random() - 0.5) * 2 * speed - forward,
                life, max: life, size: size * (0.5 + Math.random()), gravity, spin: Math.random() * 6,
            };
            const slot = this.bits.length < MAX_BITS ? this.bits.push(bit) - 1 : Math.floor(Math.random() * MAX_BITS);
            this.bits[slot] = bit;
            this.bitMesh.setColorAt(slot, this.c.set(colors[i % colors.length]));
        }
        this.bitMesh.instanceColor!.needsUpdate = true;
    }

    // Called for everything that happened since the last frame.
    onEvent(ev: GameEvent, w: World) {
        const z = -ev.d;
        switch (ev.type) {
            case "sun": this.burst(ev.x, ev.y, z, 5, [0xffe066, 0xffb020, 0xffffff], 2.6, 0.1, 4, w.speed); break;
            case "coffee": this.burst(ev.x, ev.y, z, 26, [0xffe066, 0xa85a24, 0xffffff], 7, 0.17, 10, w.speed); break;
            case "magnet": this.burst(ev.x, ev.y, z, 26, [0xff4455, 0xffffff, 0xffe066], 7, 0.17, 10, w.speed); break;
            case "jump":
                this.squash = 0.2;
                // a somersault now and then, always off a roof
                if (!this.calm && (ev.y > 1 || Math.random() < 0.3)) this.flip = 0.56;
                break;
            case "land": this.squash = -0.2; this.burst(ev.x, ev.y + 0.05, z, 6, [0xe8e2d6, 0xc9c2b6], 2.2, 0.13, 5, w.speed * 0.7); break;
            case "slide": this.burst(ev.x, ev.y + 0.05, z, 8, [0xe8e2d6, 0xc9c2b6], 2.6, 0.13, 5, w.speed * 0.8); break;
            case "bump": this.shake = Math.max(this.shake, 0.18); this.burst(ev.x, ev.y, z, 8, [0xffffff, 0xffb020], 4, 0.12); break;
            case "trip": this.shake = 0.42; this.burst(ev.x, ev.y, z, 20, [0xff5566, 0xffffff, 0xffe066], 6, 0.18); break;
            case "smash": this.shake = Math.max(this.shake, 0.3); this.burst(ev.x, ev.y, z, 30, [0xffe066, 0xff8a3a, 0xffffff, 0x6cc0ff], 9, 0.24, 14, w.speed); break;
        }
    }

    // ---------------------------------------------------------------- per frame

    render(w: World, dt: number, time: number) {
        const running = this.mode === "run";
        this.paintSky(w, time);
        this.placeStreet(w);
        this.placeObstacles(w, time);
        this.placeItems(w, time);
        this.poseRunner(w, dt, time, running);
        if (this.mode === "won" && !this.calm && Math.random() < dt * 9) {
            this.burst(w.x + (Math.random() - 0.5) * 7, 3 + Math.random() * 2.5, -w.d - 1 - Math.random() * 3, 14, [0xffe066, 0xff5a8a, 0x5ad1ff, 0x8df58a], 4, 0.16, 6);
        }
        this.placeBits(w, dt, running);
        this.moveCamera(w, dt, time);
        this.renderer.render(this.scene, this.camera);
        this.watchSpeed(dt);
    }

    // Slow phone: draw fewer pixels first, then drop the shadows and the far end of the street too.
    private watchSpeed(dt: number) {
        if (this.quality >= 2 || document.hidden) return;
        this.frames++;
        if (dt > 0.024) this.slowFrames++;
        if (this.frames < 90) return;
        if (this.slowFrames > 45) {
            this.quality++;
            if (this.quality === 2) {
                this.sunLight.castShadow = false;
                this.sight = 88;
                Object.assign(this.scene.fog as THREE.Fog, { near: 30, far: 84 });
            }
            this.resize();
        }
        this.frames = 0;
        this.slowFrames = 0;
    }

    private paintSky(w: World, time: number) {
        const s = this.mode === "lost" ? 0 : clamp01(sunLeft(w) / MAX_SUN_SECONDS);
        let i = 0;
        while (i < SKY.length - 2 && s > SKY[i + 1].s) i++;
        const a = SKY[i], b = SKY[i + 1], t = (s - a.s) / (b.s - a.s);
        const { top, mid, low, sun } = this.colors;
        top.lerpColors(a.top, b.top, t);
        mid.lerpColors(a.mid, b.mid, t);
        low.lerpColors(a.low, b.low, t);
        sun.lerpColors(a.sun, b.sun, t);
        const late = clamp01((0.5 - s) / 0.35);

        const u = this.sky.material.uniforms;
        const height = lerp(-0.22, 0.15, Math.pow(s, 0.65));
        (u.sunDir.value as THREE.Vector3).set(0.03, height, -1).normalize();
        u.night.value = clamp01((0.25 - s) / 0.25);
        u.time.value = time;
        this.skyRoot.position.set(this.camera.position.x, 0, -w.d);
        this.cloudMat.color.copy(low).lerp(this.c.set(0xffffff), 0.35 + s * 0.4);
        (this.scene.fog as THREE.Fog).color.copy(low);

        this.sunLight.color.copy(sun).lerp(this.c.set(0xffffff), 0.35);
        this.sunLight.intensity = lerp(a.light, b.light, t);
        this.sunLight.position.set(9, 15 + 8 * s, -w.d - 24);
        this.sunLight.target.position.set(0, 0, -w.d - 4);
        this.skyLight.color.copy(mid).lerp(this.c.set(0xffffff), 0.55);
        this.skyLight.groundColor.copy(low).multiplyScalar(0.55);
        this.skyLight.intensity = lerp(1.35, 1.9, s);
        this.backLight.position.set(-4, 7, -w.d + 9);
        this.backLight.target.position.set(0, 1, -w.d);

        this.mats.windows.color.copy(top).lerp(this.c.set(0xffffff), 0.35).lerp(this.c.set(0xffc766), late);
        this.mats.halo.opacity = late * 0.6;

        // the street winds gently from side to side
        const sway = this.calm ? 0 : Math.sin(w.d * 0.0085) * 0.00055 * clamp01((SHUL_AT - w.d) / 160) * this.chase;
        bend.value.set(sway, -0.0011);
    }

    private placeStreet(w: World) {
        const first = Math.floor((w.d - 20) / TILE);
        for (const [i, road] of this.roads.entries()) {
            const n = first + i;
            road.position.z = -n * TILE;
            road.geometry = this.roadGeo[n % 5 === 2 ? 1 : 0];
        }
        const slot = Math.floor((w.d - 16) / HOUSE_SLOT);
        for (const [i, h] of this.houses.entries()) {
            const n = slot + (i % SLOTS), d = (n + 0.5) * HOUSE_SLOT;
            const g = this.houseGeo[Math.floor(hash(n * 2 + (h.side > 0 ? 1 : 0)) * this.houseGeo.length)];
            const show = d < SHUL_AT - 2 && d < w.d + this.sight;
            for (const [m, geo] of [[h.body, g.body], [h.windows, g.windows]] as const) {
                m.visible = show;
                m.geometry = geo;
                m.position.set(h.side * 7.4, 0, -d);
                m.rotation.y = h.side > 0 ? Math.PI : 0;
            }
        }
        const prop = Math.floor((w.d - 12) / PROP_SLOT);
        for (const [i, p] of this.props.entries()) {
            const n = prop + (i % SLOTS), d = n * PROP_SLOT;
            const isLamp = (n + (p.side > 0 ? 1 : 0)) % 2 === 0, show = d < SHUL_AT - 4 && d < w.d + this.sight;
            p.lamp.visible = show && isLamp;
            p.tree.visible = show && !isLamp;
            p.tree.geometry = this.treeGeo[Math.abs(n) % 4 < 2 ? 0 : 1];
            p.lamp.position.set(p.side * 4.6, 0.1, -d);
            p.lamp.rotation.y = p.side > 0 ? 0 : Math.PI;
            p.tree.position.set(p.side * 5.3, 0.1, -d);
        }
        const far = Math.floor((w.d - 5) / 66);
        for (const [i, g] of this.strings.entries()) {
            const d = (far + i + 1) * 66 - 27;
            g.visible = d < SHUL_AT - 10;
            g.position.set(0, 0, -d);
        }
    }

    private buildObstacle(o: Obstacle): THREE.Group {
        const g = new THREE.Group();
        const add = (geo: THREE.BufferGeometry, mat: THREE.Material, cast = true) => {
            const m = new THREE.Mesh(geo, mat);
            m.castShadow = cast;
            g.add(m);
            return m;
        };
        const { parts, mats } = this;
        switch (o.kind) {
            case "clock": add(parts.clock, mats.shiny); break;
            case "barrier": add(parts.barrier, mats.matte); break;
            case "phone": {
                add(parts.phone, mats.shiny);
                const screen = add(this.plane, parts.phonePicture, false);
                screen.scale.set(1.42, 2.84, 1);
                screen.position.set(0, 1.6, -0.055);
                break;
            }
            case "banner": {
                add(parts.banner, mats.matte);
                const text = add(this.plane, parts.bannerPictures[o.style % parts.bannerPictures.length], false);
                text.scale.set(2.16, 1.08, 1);
                text.position.set(0, 1.86, -0.08);
                break;
            }
            case "bus": {
                add(parts.buses[o.style % parts.buses.length], mats.shinyShaded).receiveShadow = true;
                add(this.busLights[o.oncoming ? 1 : 0], mats.glow, false).position.z = 0.02;
                const sign = add(this.plane, parts.busPictures[o.style % parts.busPictures.length], false);
                sign.scale.set(1.3, 0.32, 1);
                sign.position.set(0, 2.36, 0.03);
                if (o.oncoming) for (const x of [-0.72, 0.72]) {
                    const beam = add(this.halo, mats.halo, false);
                    beam.scale.setScalar(0.6);
                    beam.position.set(x, 0.86, 0.12);
                }
                if (o.ramp) add(parts.ramp, mats.matteShaded).receiveShadow = true;
                break;
            }
        }
        g.traverse((m) => { m.frustumCulled = false; });
        this.scene.add(g);
        return g;
    }

    private placeObstacles(w: World, time: number) {
        const seen = new Set<number>();
        for (const o of w.obstacles) {
            seen.add(o.id);
            let g = this.obstacles.get(o.id);
            if (!g) { g = this.buildObstacle(o); this.obstacles.set(o.id, g); }
            g.position.set(o.lane * LANE, 0, -o.d);
            g.rotation.set(0, 0, 0);
            if (o.smashed) {
                const { t, side } = o.smashed, big = o.kind === "bus";
                g.position.x += side * t * (big ? 13 : 9);
                g.position.y += t * (big ? 17 : 11) - t * t * 13;
                g.position.z -= t * (big ? 26 : 20);
                g.rotation.set(-t * (big ? 1.5 : 7), 0, -side * t * (big ? 2.2 : 5));
            } else if (o.kind === "clock") {
                g.rotation.z = Math.sin(time * 34) * 0.07;
                g.position.y = Math.abs(Math.sin(time * 17)) * 0.05;
            } else if (o.oncoming) {
                g.position.y = Math.sin(time * 22) * 0.02;
            }
        }
        for (const [id, g] of this.obstacles) if (!seen.has(id)) { this.scene.remove(g); this.obstacles.delete(id); }
    }

    private buildPower(it: Item): THREE.Group {
        const g = new THREE.Group();
        const thing = new THREE.Mesh(it.kind === "coffee" ? this.itemParts.coffee : this.itemParts.magnet, this.mats.shiny);
        thing.castShadow = true;
        thing.scale.setScalar(1.25);
        g.add(thing, new THREE.Mesh(this.itemParts.ring, this.mats.glow));
        g.traverse((m) => { m.frustumCulled = false; });
        this.scene.add(g);
        return g;
    }

    private placeItems(w: World, time: number) {
        let n = 0;
        const seen = new Set<number>();
        for (const it of w.items) {
            if (it.kind === "sun") {
                if (n >= MAX_SUNS) continue;
                this.q.setFromEuler(this.e.set(0, time * 3 + it.d * 0.25, 0));
                this.m4.compose(this.v.set(it.x, it.y, -it.d), this.q, this.sc.setScalar(1));
                this.suns.setMatrixAt(n++, this.m4);
            } else {
                seen.add(it.id);
                let g = this.powers.get(it.id);
                if (!g) { g = this.buildPower(it); this.powers.set(it.id, g); }
                g.position.set(it.x, it.y + 0.25 + Math.sin(time * 4) * 0.12, -it.d);
                g.children[0].rotation.y = time * 2.4;
                g.children[1].scale.setScalar(1 + Math.sin(time * 7) * 0.07);
            }
        }
        this.suns.count = n;
        this.suns.instanceMatrix.needsUpdate = true;
        for (const [id, g] of this.powers) if (!seen.has(id)) { this.scene.remove(g); this.powers.delete(id); }
    }

    private placeBits(w: World, dt: number, running: boolean) {
        for (const [i, b] of this.bits.entries()) {
            b.life -= dt;
            b.vy -= b.gravity * dt;
            b.x += b.vx * dt;
            b.y += b.vy * dt;
            b.z += b.vz * dt;
            const k = Math.max(0, b.life / b.max) * b.size;
            this.q.setFromEuler(this.e.set(b.spin + b.life * 9, b.spin * 2, b.life * 7));
            this.m4.compose(this.v.set(b.x, Math.max(0.03, b.y), b.z), this.q, this.sc.setScalar(k));
            this.bitMesh.setMatrixAt(i, this.m4);
        }
        this.bitMesh.count = this.bits.length;
        this.bitMesh.instanceMatrix.needsUpdate = true;

        // streaks rushing past while the coffee lasts
        const on = running && w.boost > 0;
        this.rush.visible = on;
        if (!on) return;
        for (let i = 0; i < this.rush.count; i++) {
            const a = hash(i) * Math.PI * 1.25 - Math.PI * 0.125, r = 3.4 + hash(i + 50) * 2.6;
            const z = -((w.d * 1.6 + hash(i + 90) * 60) % 60) * -1 - 50;
            this.q.identity();
            this.m4.compose(this.v.set(this.camX + Math.cos(a) * r, 1.6 + Math.sin(a) * r, -w.d + z), this.q, this.sc.set(0.03, 0.03, 4.5));
            this.rush.setMatrixAt(i, this.m4);
        }
        this.rush.instanceMatrix.needsUpdate = true;
    }

    // ---------------------------------------------------------------- the runner

    private poseRunner(w: World, dt: number, time: number, running: boolean) {
        const r = this.runner;
        const moving = running && w.speed > 0.5;
        const ease = (from: number, to: number, rate: number) => from + (to - from) * Math.min(1, dt * rate);

        this.phase += w.speed * dt * (running ? 0.62 : 0);
        this.lean = ease(this.lean, dt > 0 ? Math.max(-17, Math.min(17, (w.x - this.lastX) / dt)) : 0, 16);
        this.lastX = w.x;
        this.slideAmount = ease(this.slideAmount, running && w.sliding > 0 ? 1 : 0, 22);
        this.squash *= Math.pow(0.0008, dt);
        this.flip = Math.max(0, this.flip - dt);
        const air = running && !w.grounded, sl = this.slideAmount;
        const p = this.phase, boost = w.boost > 0;

        r.root.position.set(w.x, w.y, -w.d);
        // a soft spot under the feet shows where you'll land
        const ground = groundAt(w, w.x, w.d);
        this.blob.position.set(w.x, ground + 0.04, -w.d);
        this.blob.scale.setScalar(1 - Math.min(0.5, (w.y - ground) * 0.18));
        // on the menus he turns around to face you
        r.root.rotation.set(0, Math.PI * (1 - this.chase) - this.lean * 0.028, -this.lean * 0.018);
        r.root.scale.set(1 - this.squash * 0.5, 1 + this.squash, 1 - this.squash * 0.5);
        // blink for a moment after tripping
        r.root.visible = !(running && w.safe > 0 && w.safe < 0.95 && Math.floor(time * 14) % 2 === 0);

        const flipTurn = this.flip > 0 && air ? -(1 - this.flip / 0.56) * Math.PI * 2 : 0;
        r.body.position.y = lerp(HIP + (moving && !air ? Math.abs(Math.sin(p)) * 0.09 : 0), 0.3, sl);
        r.body.rotation.x = flipTurn + sl * 1.12;
        r.chest.rotation.set(moving ? lerp(boost ? -0.36 : -0.2, 0.1, sl) : 0, moving && !air ? Math.sin(p) * 0.16 : 0, 0);
        r.head.rotation.set(sl * -0.9 + (moving ? 0.12 : 0), 0, 0);

        for (const i of [0, 1] as const) {
            const side = i === 0 ? 1 : -1, a = p + (i === 0 ? 0 : Math.PI);
            let leg = 0, knee = 0, arm = 0.05, elbow = 0.15, out = 0.12;
            if (moving && air) {
                leg = i === 0 ? 1.15 : -0.35; knee = i === 0 ? -1.3 : -0.9; arm = i === 0 ? -0.8 : 1.6; elbow = 0.7; out = 0.55;
            } else if (moving) {
                leg = Math.sin(a) * 1.02 + 0.15;
                knee = -0.25 - Math.max(0, Math.cos(a)) * 1.45;
                arm = -Math.sin(a) * 1.05; elbow = 1.35;
            } else if (this.mode === "won") {
                const hop = Math.sin(time * 9);
                arm = 2.8 + hop * 0.2; elbow = 0.2; out = 0.35;
                leg = i === 0 ? Math.max(0, hop) * 0.7 : Math.max(0, -hop) * 0.7;
                knee = -leg * 1.4;
            } else if (this.mode === "lost") {
                arm = 0.15; elbow = 0.1; out = 0.04;
            } else {
                arm = Math.sin(time * 2 + i) * 0.06; elbow = 0.25;
            }
            r.legs[i].rotation.x = lerp(leg, i === 0 ? 0.35 : 0.1, sl);
            r.knees[i].rotation.x = lerp(knee, i === 0 ? -0.1 : -0.55, sl);
            r.arms[i].rotation.set(lerp(arm, -0.7, sl), 0, side * -lerp(out, 0.7, sl));
            r.elbows[i].rotation.x = elbow;
        }
        if (this.mode === "won") r.root.position.y += Math.abs(Math.sin(time * 6)) * 0.45;
        if (this.mode === "lost") { r.chest.rotation.x = -0.4; r.head.rotation.x = -0.45; }

        // coat tails and tzitzis stream out behind
        const wind = moving ? (boost ? 1.25 : 0.85) : 0.06;
        for (const [i, t] of r.tails.entries()) t.rotation.x = -wind * 0.8 - (moving ? Math.sin(time * 21 + i * 1.6) * 0.16 : 0);
        r.strings.rotation.x = -wind - (moving ? Math.sin(time * 26) * 0.2 : 0);
    }

    // ---------------------------------------------------------------- the camera

    private moveCamera(w: World, dt: number, time: number) {
        const ease = (from: number, to: number, rate: number) => from + (to - from) * Math.min(1, dt * rate);
        this.chase = ease(this.chase, this.mode === "run" ? 1 : 0, this.mode === "run" ? 3 : 2.2);
        this.camX = ease(this.camX, w.x * 0.72, 9);
        this.camY = ease(this.camY, w.y * 0.72, 5);
        this.kick = ease(this.kick, this.mode === "run" && w.boost > 0 && !this.calm ? 1 : 0, 5);
        this.shake = Math.max(0, this.shake - dt);

        const k = this.chase * this.chase * (3 - 2 * this.chase), tall = clamp01(1.15 - this.camera.aspect);
        // up close on the menus, with the sun (or the shul) behind him
        const a = Math.sin(time * 0.4) * 0.35;
        const dist = 4.8 + tall * 1.2;
        const front = this.v.set(w.x + Math.sin(a) * dist, 1.5 + tall * 0.2, -w.d + Math.cos(a) * dist);
        this.camPos.set(this.camX, 4.7 + tall * 1 + this.camY, -w.d + 6.6 + tall * 1.2 - this.kick * 0.8).lerp(front, 1 - k);
        this.camLook.set(this.camX, 1.5 + this.camY * 0.9, -w.d - 8);
        this.camLook.lerp(this.v.set(w.x, 1.75, -w.d), 1 - k);
        if (this.shake > 0 && !this.calm) {
            this.camPos.x += (Math.random() - 0.5) * this.shake * 0.9;
            this.camPos.y += (Math.random() - 0.5) * this.shake * 0.9;
        }
        this.camera.position.copy(this.camPos);
        this.camera.lookAt(this.camLook);

        // keep all three lanes in view on a phone held upright
        const wide = Math.tan(THREE.MathUtils.degToRad(23));
        const fov = Math.max(56, Math.min(78, THREE.MathUtils.radToDeg(2 * Math.atan(wide / this.camera.aspect))));
        this.camera.fov = fov + this.kick * 13;
        this.camera.updateProjectionMatrix();
    }

    dispose() {
        const geos = new Set<THREE.BufferGeometry>(), mats = new Set<THREE.Material>();
        this.scene.traverse((o) => {
            const m = o as THREE.Mesh;
            if (m.geometry) geos.add(m.geometry);
            if (m.material) (Array.isArray(m.material) ? m.material : [m.material]).forEach((x) => mats.add(x));
        });
        for (const m of [...this.parts.bannerPictures, ...this.parts.busPictures, this.parts.phonePicture]) mats.add(m);
        for (const m of mats) { (m as THREE.MeshBasicMaterial).map?.dispose(); m.dispose(); }
        for (const g of geos) g.dispose();
        this.renderer.dispose();
        this.renderer.forceContextLoss();
        this.renderer.domElement.remove();
    }
}
