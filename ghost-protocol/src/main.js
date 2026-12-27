/**
 * GHOST PROTOCOL - Game flow
 * Menus, saving, and the clock that drives the simulation at 60 steps a second
 * whatever the screen's refresh rate.
 */
const SAVE_KEY = 'iteration_ghost_protocol';
const STEP_MS = 1000 / 60;
const FALL_MS = 700;        // Pause on how the loop ended
const REWIND_MS = 800;      // Time running backwards

class GhostGame {
    constructor() {
        this.canvas = document.getElementById('arena');
        this.view = new GhostView(this.canvas);
        this.input = new GhostInput(this.canvas, this.view);
        this.sound = new GhostSound();
        this.save = this.loadSave();
        // Mode: menu | playing | fallen | rewinding | paused | dialog
        this.mode = 'menu';
        this.sectorIndex = Math.min(this.save.unlocked, GHOST_SECTORS.length - 1);
        this.sim = new GhostSim(GHOST_SECTORS[this.sectorIndex]);
        this.accumulator = 0;
        this.freeze = 0;
        this.modeTime = 0;
        this.lastTime = 0;
        this.effectTime = 0;

        this.input.isPlaying = () => this.mode === 'playing';
        this.input.onPause = () => this.togglePause();
        this.input.onConfirm = () => this.confirm();
        this.setupMenu();
        this.showMenu();

        // Leaving the tab pauses, so nobody comes back to a lost loop
        document.addEventListener('visibilitychange', () => {
            if (document.hidden && this.isInLoop()) this.togglePause();
        });
        window.addEventListener('blur', () => {
            if (this.isInLoop()) this.togglePause();
        });
        requestAnimationFrame(t => this.frame(t));
    }

    // ---- Saving ----

    loadSave() {
        const save = { unlocked: 0, best: {} };
        try {
            const data = JSON.parse(localStorage.getItem(SAVE_KEY) || '{}') || {};
            if (Number.isInteger(data.unlocked)) save.unlocked = Utils.clamp(data.unlocked, 0, GHOST_SECTORS.length - 1);
            GHOST_SECTORS.forEach((_, i) => {
                const best = data.best && data.best[i];
                if (best && Number.isFinite(best.score) && 'SABC'.includes(best.rank)) save.best[i] = { score: best.score, rank: best.rank };
            });
        } catch (e) {}
        return save;
    }

    get totalScore() {
        return Object.values(this.save.best).reduce((sum, best) => sum + best.score, 0);
    }

    storeSave() {
        try {
            localStorage.setItem(SAVE_KEY, JSON.stringify({ ...this.save, total: this.totalScore }));
        } catch (e) {}
    }

    // ---- Menus ----

    setupMenu() {
        const guide = document.getElementById('ghost-guide');
        const causes = {
            echo: 'Killed by a common enemy, or you rewound',
            shade: 'Killed by the guardian',
            spirit: 'Fell into a pit',
            phantom: 'Ran out of time'
        };
        for (const [type, cause] of Object.entries(causes)) {
            const { name, color, effect } = GHOST_RULES.ghosts[type];
            const item = document.createElement('li');
            const label = document.createElement('b');
            label.style.color = color;
            label.textContent = name;
            item.append(label, `: ${cause}. ${effect}.`);
            guide.append(item);
        }
        document.getElementById('play-btn').onclick = () => this.startSector(this.sectorIndex);
        document.getElementById('pause-btn').onclick = () => this.togglePause();
        const mute = document.getElementById('mute-btn');
        const label = () => { mute.textContent = `SOUND: ${this.sound.muted ? 'OFF' : 'ON'}`; };
        mute.onclick = () => {
            this.sound.setMuted(!this.sound.muted);
            label();
        };
        label();
    }

    show(id) {
        for (const panel of ['menu', 'dialog']) document.getElementById(panel).classList.toggle('hidden', panel !== id);
        const playing = id === null;
        document.getElementById('hud').classList.toggle('hidden', !playing);
        const touch = window.matchMedia('(pointer: coarse)').matches;
        document.getElementById('touch').classList.toggle('hidden', !playing || !touch);
        this.canvas.classList.toggle('playing', playing);
    }

    showMenu() {
        this.mode = 'menu';
        this.sound.stopMusic();
        const list = document.getElementById('sectors');
        list.replaceChildren(...GHOST_SECTORS.map((sector, i) => {
            const button = document.createElement('button');
            const best = this.save.best[i];
            const title = document.createElement('b');
            title.textContent = best ? `${i + 1} · ${best.rank}` : String(i + 1);
            button.append(title, i <= this.save.unlocked ? sector.name : 'LOCKED');
            button.disabled = i > this.save.unlocked;
            button.setAttribute('aria-pressed', String(i === this.sectorIndex));
            button.onclick = () => {
                this.sectorIndex = i;
                this.sim = new GhostSim(sector);
                this.showMenu();
                list.children[i].focus();
            };
            return button;
        }));
        this.show('menu');
        document.getElementById('play-btn').focus();
    }

    showDialog({ eyebrow = '', title, text, actions }) {
        document.getElementById('dialog-eyebrow').textContent = eyebrow;
        document.getElementById('dialog-title').textContent = title;
        document.getElementById('dialog-text').textContent = text;
        document.getElementById('dialog-actions').replaceChildren(...actions.map(([label, run], i) => {
            const button = document.createElement('button');
            button.textContent = label;
            button.onclick = run;
            if (i === 0) button.className = 'primary';
            return button;
        }));
        this.show('dialog');
        document.querySelector('#dialog-actions .primary').focus();
    }

    /** The controller's A button presses whatever is focused */
    confirm() {
        const panel = document.querySelector('.panel:not(.hidden)');
        if (!panel) return;
        const focused = panel.contains(document.activeElement) ? document.activeElement : panel.querySelector('.primary');
        focused.click();
    }

    // ---- Playing ----

    isInLoop() {
        return this.mode === 'playing' || this.mode === 'fallen' || this.mode === 'rewinding';
    }

    startSector(index) {
        this.sectorIndex = index;
        this.sim = new GhostSim(GHOST_SECTORS[index]);
        this.sound.start();
        this.view.clearEffects();
        this.beginLoop();
    }

    beginLoop() {
        this.mode = 'playing';
        this.modeTime = 0;
        this.accumulator = 0;
        this.freeze = 0;
        this.input.clear();
        this.show(null);
        this.sound.startMusic(this.sim.ghosts.length);
        this.updateHint();
    }

    togglePause() {
        if (this.isInLoop()) {
            this.resumeMode = this.mode;
            this.mode = 'paused';
            this.input.clear();
            this.sound.stopMusic();
            this.showDialog({
                title: 'PAUSED',
                text: this.sim.sector.idea,
                actions: [
                    ['RESUME', () => this.togglePause()],
                    ['RESTART SECTOR', () => this.startSector(this.sectorIndex)],
                    ['MENU', () => this.showMenu()]
                ]
            });
        } else if (this.mode === 'paused') {
            this.mode = this.resumeMode;
            this.sound.playing = true;
            this.show(null);
        }
    }

    updateHint() {
        const { sim } = this;
        const seconds = sim.tick / 60;
        const touch = window.matchMedia('(pointer: coarse)').matches;
        let hint = sim.sector.idea;
        if (this.mode === 'fallen' || this.mode === 'rewinding') {
            const ghost = GHOST_RULES.ghosts[sim.ghosts[sim.ghosts.length - 1].type];
            hint = `${ghost.name} joins you. ${ghost.effect}.`;
        } else if (this.sectorIndex === 0 && sim.loop === 1 && seconds > 4 && seconds < 12) {
            hint = touch
                ? 'Left thumb moves. Right thumb aims and fires. DASH makes you untouchable.'
                : 'WASD to move, mouse to aim, hold click to fire. Space to dash.';
        } else if (this.sectorIndex === 0 && sim.loop === 2 && seconds < 8) {
            hint = 'Ghost 1 is you, repeating the last loop. Let it work and attack a different node.';
        } else if (this.sectorIndex === 1 && sim.loop === 1 && seconds > 5 && seconds < 14) {
            hint = `Your ghost holds the pad for as long as you do. ${touch ? 'REWIND' : 'R'} ends the loop early.`;
        } else if (sim.loopsLeft === 0) {
            hint = `Last loop before AXIOM purges your ghosts. ${sim.sector.idea}`;
        }
        const el = document.getElementById('hint');
        if (el.textContent !== hint) el.textContent = hint;
    }

    frame(now) {
        requestAnimationFrame(t => this.frame(t));
        const elapsed = Math.min(100, now - this.lastTime);
        this.lastTime = now;
        this.input.pollGamepad();
        this.advance(elapsed);
        if (this.mode !== 'paused') {
            this.effectTime += elapsed;
            for (; this.effectTime >= STEP_MS; this.effectTime -= STEP_MS) this.view.update();
        }
        this.render();
        this.sound.update();
    }

    advance(elapsed) {
        if (!this.isInLoop()) return;
        this.modeTime += elapsed;
        if (this.mode === 'playing') {
            this.accumulator += elapsed;
            while (this.accumulator >= STEP_MS && this.mode === 'playing') {
                this.accumulator -= STEP_MS;
                if (this.freeze > 0) this.freeze--;
                else this.stepOnce();
            }
        } else if (this.mode === 'fallen' && this.modeTime >= FALL_MS) {
            if (this.sim.state === 'purged') return this.showPurged();
            this.mode = 'rewinding';
            this.modeTime = 0;
        } else if (this.mode === 'rewinding' && this.modeTime >= REWIND_MS) {
            this.sim.startLoop();
            this.view.clearEffects();
            this.beginLoop();
        }
        this.updateHint();
    }

    stepOnce() {
        const { sim } = this;
        const before = Math.ceil((sim.loopLength - sim.tick) / 60);
        sim.step(this.input.read(sim.player));
        const after = Math.ceil((sim.loopLength - sim.tick) / 60);
        if (sim.state === 'running' && after < before && after <= 5) this.sound.play({ type: 'tick' });

        for (const event of sim.events) {
            this.view.show(event);
            this.sound.play(event);
            // Hit-stop: a few still frames make a big moment land
            if (event.type === 'hurt') this.freeze = 5;
            else if (event.type === 'nodeDown') this.freeze = 4;
            else if (event.type === 'bossDown') this.freeze = 14;
        }
        sim.events.length = 0;

        if (sim.state === 'cleared') {
            this.mode = 'dialog';
            this.sound.stopMusic();
            this.finishSector();
        } else if (sim.state !== 'running') {
            this.mode = 'fallen';
            this.modeTime = 0;
            this.sound.stopMusic();
        }
    }

    finishSector() {
        const { sim, sectorIndex: index } = this;
        const { score, rank } = sim;
        const last = index === GHOST_SECTORS.length - 1;
        const previous = this.save.best[index];
        const record = !previous || score > previous.score;
        if (record) this.save.best[index] = { score, rank };
        this.save.unlocked = Math.max(this.save.unlocked, Math.min(index + 1, GHOST_SECTORS.length - 1));
        this.storeSave();

        const used = `${sim.loop} ${sim.loop === 1 ? 'loop' : 'loops'}`;
        const goal = rank === 'S' ? 'That is the best rank.' : `Clear it in ${sim.sector.par} for an S.`;
        const actions = [
            ['PLAY AGAIN', () => this.startSector(index)],
            ['MENU', () => this.showMenu()]
        ];
        if (!last) actions.unshift(['NEXT SECTOR', () => this.startSector(index + 1)]);
        // Let the explosion play before the panel covers it
        const finished = sim;
        setTimeout(() => {
            if (this.sim !== finished || this.mode !== 'dialog') return;
            this.showDialog({
                eyebrow: last ? 'SENTINEL PRIME DESTROYED' : 'SECTOR CLEARED',
                title: `RANK ${rank}`,
                text: `You used ${used}. ${goal}\nScore ${score}${record && previous ? ', a new best' : ''}. Total ${this.totalScore}.` +
                    (last ? '\nAXIOM trained one operative. You brought all of them.' : ''),
                actions
            });
        }, 900);
    }

    showPurged() {
        this.mode = 'dialog';
        this.showDialog({
            eyebrow: 'OUT OF LOOPS',
            title: 'GHOSTS PURGED',
            text: `${this.sim.sector.idea}\nThe sector plays out the same way every time, so your next plan starts ahead.`,
            actions: [
                ['TRY AGAIN', () => this.startSector(this.sectorIndex)],
                ['MENU', () => this.showMenu()]
            ]
        });
    }

    render() {
        const rewinding = this.mode === 'rewinding' || (this.mode === 'paused' && this.resumeMode === 'rewinding');
        const length = this.sim.tick;
        const rewindTick = rewinding ? length * (1 - Math.min(1, this.modeTime / REWIND_MS)) : null;
        this.view.draw(this.sim, rewindTick);
        const { mouse } = this.input;
        if (this.mode === 'playing' && mouse.aiming) this.view.drawCrosshair(mouse.x, mouse.y);
    }
}

window.ghostGame = new GhostGame();
