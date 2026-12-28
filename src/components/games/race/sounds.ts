// Short game sounds made on the spot, so there are no audio files to load.

export type Sound = "sun" | "power" | "jump" | "slide" | "trip" | "smash" | "count" | "go" | "win" | "lose";

const MUTE_KEY = "shkia-game-muted";

export function readMuted(): boolean {
    try {
        return localStorage.getItem(MUTE_KEY) === "1";
    } catch {
        return false;
    }
}

export function writeMuted(muted: boolean) {
    try {
        localStorage.setItem(MUTE_KEY, muted ? "1" : "0");
    } catch {
        // not saved
    }
}

export class Sounds {
    private ctx: AudioContext | null = null;
    private out: GainNode | null = null;
    private lastSun = 0;
    private sunStep = 0;
    muted = readMuted();

    // Browsers only allow sound after a tap, so this runs from the Start button.
    unlock() {
        try {
            if (!this.ctx) {
                this.ctx = new AudioContext();
                this.out = this.ctx.createGain();
                this.out.gain.value = 0.22;
                this.out.connect(this.ctx.destination);
            }
            if (this.ctx.state === "suspended") this.ctx.resume().catch(() => {});
        } catch {
            this.ctx = null;    // no sound here; the game still works
        }
    }

    close() {
        this.ctx?.close().catch(() => {});
        this.ctx = null;
    }

    private tone(from: number, to: number, len: number, type: OscillatorType, vol: number, delay = 0) {
        const { ctx, out } = this;
        if (!ctx || !out) return;
        const at = ctx.currentTime + delay;
        const osc = ctx.createOscillator(), gain = ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(from, at);
        osc.frequency.exponentialRampToValueAtTime(to, at + len);
        gain.gain.setValueAtTime(0.0001, at);
        gain.gain.exponentialRampToValueAtTime(vol, at + 0.008);
        gain.gain.exponentialRampToValueAtTime(0.0001, at + len);
        osc.connect(gain).connect(out);
        osc.start(at);
        osc.stop(at + len + 0.02);
    }

    private noise(len: number, freq: number, vol: number) {
        const { ctx, out } = this;
        if (!ctx || !out) return;
        const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * len), ctx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** 2;
        const src = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), gain = ctx.createGain();
        src.buffer = buffer;
        filter.type = "lowpass";
        filter.frequency.value = freq;
        gain.gain.value = vol;
        src.connect(filter).connect(gain).connect(out);
        src.start();
    }

    play(s: Sound) {
        if (this.muted || !this.ctx) return;
        switch (s) {
            case "sun": {
                // a row of suns climbs the scale
                const now = this.ctx.currentTime;
                this.sunStep = now - this.lastSun < 0.45 ? Math.min(this.sunStep + 1, 14) : 0;
                this.lastSun = now;
                const scale = [0, 2, 4, 7, 9];
                const f = 660 * 2 ** ((scale[this.sunStep % 5] + 12 * Math.floor(this.sunStep / 5)) / 12);
                this.tone(f, f, 0.12, "triangle", 0.4);
                break;
            }
            case "power": [523, 659, 784, 1047].forEach((f, i) => this.tone(f, f, 0.16, "square", 0.18, i * 0.06)); break;
            case "jump": this.tone(300, 640, 0.16, "sine", 0.4); break;
            case "slide": this.noise(0.28, 1400, 0.5); break;
            case "trip": this.tone(220, 60, 0.35, "sawtooth", 0.45); this.noise(0.25, 700, 1); break;
            case "smash": this.noise(0.4, 2400, 1.1); this.tone(140, 45, 0.3, "square", 0.35); break;
            case "count": this.tone(440, 440, 0.14, "triangle", 0.5); break;
            case "go": this.tone(880, 880, 0.35, "triangle", 0.5); break;
            case "win": [523, 659, 784, 1047, 1319].forEach((f, i) => this.tone(f, f, 0.35, "triangle", 0.4, i * 0.11)); break;
            case "lose": [440, 370, 311, 233].forEach((f, i) => this.tone(f, f * 0.97, 0.4, "triangle", 0.4, i * 0.2)); break;
        }
    }
}
