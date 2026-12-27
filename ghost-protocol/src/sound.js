/**
 * GHOST PROTOCOL - Sound
 * Everything is synthesized. The music runs at 120 beats per minute, so a
 * 20-second loop is exactly 10 bars, and every ghost on your team adds a layer.
 * Uses the volume settings the player saved in ITERATION.
 */
class GhostSound {
    constructor() {
        this.context = null;
        this.muted = false;
        this.playing = false;
        this.layers = 0;
        this.step = 0;
        this.lastPlayed = {};
        try {
            this.muted = localStorage.getItem('iteration_ghost_protocol_muted') === 'true';
        } catch (e) {}
    }

    /** Browsers only allow sound after a click or key press */
    start() {
        if (this.context) {
            this.context.resume();
            return;
        }
        const Context = window.AudioContext || window.webkitAudioContext;
        if (!Context) return;
        let saved = {};
        try {
            saved = JSON.parse(localStorage.getItem('iteration_audio_settings') || '{}') || {};
        } catch (e) {}
        const level = (value, fallback) => (Number.isFinite(value) ? value : fallback) / 100;

        this.context = new Context();
        this.master = this.context.createGain();
        this.master.gain.value = this.muted ? 0 : 0.5;
        const limiter = this.context.createDynamicsCompressor();
        this.master.connect(limiter).connect(this.context.destination);
        this.music = this.context.createGain();
        this.music.gain.value = level(saved.music, 70) * 0.6;
        this.music.connect(this.master);
        this.effects = this.context.createGain();
        this.effects.gain.value = level(saved.sfx, 80);
        this.effects.connect(this.master);

        const length = this.context.sampleRate / 2;
        this.noiseBuffer = this.context.createBuffer(1, length, this.context.sampleRate);
        const data = this.noiseBuffer.getChannelData(0);
        for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    }

    setMuted(muted) {
        this.muted = muted;
        if (this.master) this.master.gain.value = muted ? 0 : 0.5;
        try {
            localStorage.setItem('iteration_ghost_protocol_muted', String(muted));
        } catch (e) {}
    }

    tone(type, from, to, length, volume, when = this.context.currentTime, bus = this.effects) {
        const osc = this.context.createOscillator();
        const gain = this.context.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(from, when);
        osc.frequency.exponentialRampToValueAtTime(Math.max(1, to), when + length);
        gain.gain.setValueAtTime(volume, when);
        gain.gain.exponentialRampToValueAtTime(0.001, when + length);
        osc.connect(gain).connect(bus);
        osc.start(when);
        osc.stop(when + length);
    }

    noise(length, volume, frequency, when = this.context.currentTime, bus = this.effects) {
        const source = this.context.createBufferSource();
        const filter = this.context.createBiquadFilter();
        const gain = this.context.createGain();
        source.buffer = this.noiseBuffer;
        filter.type = 'bandpass';
        filter.frequency.value = frequency;
        gain.gain.setValueAtTime(volume, when);
        gain.gain.exponentialRampToValueAtTime(0.001, when + length);
        source.connect(filter).connect(gain).connect(bus);
        source.start(when);
        source.stop(when + length);
    }

    /** Sound for one simulation event */
    play(event) {
        if (!this.context || this.muted) return;
        // Many of the same event in one moment make one sound, not a wall of noise
        const now = this.context.currentTime;
        const key = event.type + (event.fromGhost ? 'g' : '');
        const gap = { fire: 0.05, impact: 0.06, soak: 0.08, blocked: 0.12 }[event.type] || 0.02;
        if (now - (this.lastPlayed[key] || -1) < gap) return;
        this.lastPlayed[key] = now;

        switch (event.type) {
            case 'fire': return this.tone('square', event.fromGhost ? 620 : 880, 220, 0.07, event.fromGhost ? 0.025 : 0.07);
            case 'impact': return this.noise(0.04, 0.12, 3200);
            case 'soak': return this.tone('sine', 900, 500, 0.12, 0.08);
            case 'blocked': return this.tone('triangle', 180, 150, 0.1, 0.16);
            case 'dash': return this.noise(0.18, 0.3, 1400);
            case 'hurt': this.tone('sawtooth', 170, 60, 0.3, 0.35); return this.noise(0.2, 0.3, 700);
            case 'kill': this.tone('square', 320, 60, 0.18, 0.14); return this.noise(0.16, 0.25, 900);
            case 'warn': return this.tone('sine', 660, 990, 0.18, 0.12);
            case 'enemyFire': return this.tone('sawtooth', 300, 140, 0.12, 0.08);
            case 'plateOn': this.tone('sine', 440, 440, 0.12, 0.2); return this.tone('sine', 660, 660, 0.2, 0.2, now + 0.09);
            case 'plateOff': return this.tone('sine', 440, 220, 0.25, 0.2);
            case 'nodeDown': this.tone('sawtooth', 220, 40, 0.5, 0.3); return this.noise(0.4, 0.4, 500);
            case 'linkBroken':
            case 'repair': [523, 659, 784].forEach((f, i) => this.tone('sine', f, f, 0.25, 0.2, now + i * 0.07)); return;
            case 'reboot': return this.tone('square', 110, 440, 0.35, 0.18);
            case 'slam':
            case 'ghostEnd': this.tone('sine', 140, 35, 0.4, 0.4); return this.noise(0.3, 0.35, 300);
            case 'shadeHit': return this.tone('sawtooth', 700, 60, 0.45, 0.3);
            case 'bossDown': this.tone('sawtooth', 160, 25, 1.4, 0.45); return this.noise(0.5, 0.5, 400);
            case 'loopEnd': return this.tone('sawtooth', 80, 900, 0.6, 0.2);
            case 'cleared': [392, 523, 659, 1047].forEach((f, i) => this.tone('triangle', f, f, 0.5, 0.25, now + i * 0.1)); return;
            case 'tick': return this.tone('square', 1200, 1200, 0.03, 0.06);
        }
    }

    /** Restart the music in time with a new loop */
    startMusic(ghosts) {
        this.layers = ghosts;
        this.step = 0;
        this.playing = true;
        if (this.context) this.nextStep = this.context.currentTime + 0.05;
    }

    stopMusic() {
        this.playing = false;
    }

    /** Call every frame: queues the next few sixteenth notes */
    update() {
        if (!this.context || !this.playing || this.context.state !== 'running') return;
        const now = this.context.currentTime;
        if (this.nextStep === undefined || this.nextStep < now - 0.3) this.nextStep = now + 0.02;
        while (this.nextStep < now + 0.12) {
            this.playStep(this.step++, this.nextStep);
            this.nextStep += 0.125;
        }
    }

    playStep(step, when) {
        const s = step % 16;
        const bar = Math.floor(step / 16);
        const root = [55, 55, 43.65, 49][Math.floor(bar / 2) % 4];
        const bus = this.music;
        // Always: heartbeat and bass
        if (s % 8 === 0) this.tone('sine', 130, 40, 0.22, 0.6, when, bus);
        if ([0, 3, 6, 10, 13].includes(s)) this.tone('sawtooth', root, root, 0.16, 0.14, when, bus);
        // Each ghost brings an instrument
        if (this.layers >= 1 && s % 4 === 2) this.noise(0.05, 0.22, 7000, when, bus);
        if (this.layers >= 2) this.tone('square', root * [4, 6, 8, 9.5][s % 4], root * 4, 0.09, 0.03, when, bus);
        if (this.layers >= 3 && s % 8 === 4) this.noise(0.16, 0.4, 1800, when, bus);
        if (this.layers >= 4 && s === 0) this.tone('triangle', root * 6, root * 6, 1.6, 0.12, when, bus);
        if (this.layers >= 5 && s % 2 === 0) this.tone('triangle', root * [16, 12, 19, 12, 16, 24, 19, 12][s / 2], root * 12, 0.12, 0.05, when, bus);
    }
}
