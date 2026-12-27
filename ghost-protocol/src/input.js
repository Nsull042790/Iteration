/**
 * GHOST PROTOCOL - Input
 * Keyboard and mouse, controller, and touch, all read into one shape for the
 * simulation: { moveX, moveY, aim, fire, dash, rewind }.
 */
class GhostInput {
    constructor(canvas, view) {
        this.view = view;
        this.keys = new Set();
        this.mouse = { x: 0, y: 0, down: false, aiming: false };
        this.pressed = new Set();   // Actions pressed since the last read
        this.sticks = {};           // Touch sticks: move and aim
        this.padButtons = [];
        this.onPause = () => {};
        this.onConfirm = () => {};
        this.isPlaying = () => false;
        this.listen(canvas);
        this.listenTouch(canvas);
    }

    listen(canvas) {
        const actions = { Space: 'dash', ShiftLeft: 'dash', ShiftRight: 'dash', KeyR: 'rewind' };
        window.addEventListener('keydown', e => {
            if ((e.code === 'Escape' || e.code === 'KeyP') && !e.repeat) return this.onPause();
            if (!this.isPlaying() || e.ctrlKey || e.metaKey || e.altKey) return;
            this.keys.add(e.code);
            if (actions[e.code] && !e.repeat) this.pressed.add(actions[e.code]);
            // Stops Space from scrolling or pressing a focused button mid-fight
            if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
        });
        window.addEventListener('keyup', e => this.keys.delete(e.code));
        window.addEventListener('blur', () => this.clear());

        window.addEventListener('pointermove', e => {
            if (e.pointerType === 'touch') return;
            this.mouse.x = e.clientX;
            this.mouse.y = e.clientY;
            this.mouse.aiming = true;
        });
        canvas.addEventListener('pointerdown', e => {
            if (e.pointerType === 'touch') return;
            this.mouse.x = e.clientX;
            this.mouse.y = e.clientY;
            this.mouse.aiming = true;
            if (e.button === 0) this.mouse.down = true;
            if (e.button === 2) this.pressed.add('dash');
        });
        window.addEventListener('pointerup', e => {
            if (e.pointerType !== 'touch' && e.button === 0) this.mouse.down = false;
        });
        canvas.addEventListener('contextmenu', e => e.preventDefault());
    }

    /** Left half of the screen moves, right half aims and fires */
    listenTouch(canvas) {
        const place = (name, stick) => {
            const el = document.getElementById(`stick-${name}`);
            el.classList.toggle('on', !!stick);
            if (!stick) return;
            el.style.left = `${stick.startX}px`;
            el.style.top = `${stick.startY}px`;
            el.firstElementChild.style.transform = `translate(${stick.x * 40}px, ${stick.y * 40}px)`;
        };
        canvas.addEventListener('pointerdown', e => {
            if (e.pointerType !== 'touch' || !this.isPlaying()) return;
            const name = e.clientX < window.innerWidth / 2 ? 'move' : 'aim';
            if (this.sticks[name]) return;
            this.sticks[name] = { id: e.pointerId, startX: e.clientX, startY: e.clientY, x: 0, y: 0 };
            this.mouse.aiming = false;
            place(name, this.sticks[name]);
        });
        window.addEventListener('pointermove', e => {
            for (const [name, stick] of Object.entries(this.sticks)) {
                if (stick.id !== e.pointerId) continue;
                const dx = (e.clientX - stick.startX) / 45;
                const dy = (e.clientY - stick.startY) / 45;
                const scale = Math.max(1, Math.hypot(dx, dy));
                stick.x = dx / scale;
                stick.y = dy / scale;
                place(name, stick);
            }
        });
        const release = e => {
            for (const [name, stick] of Object.entries(this.sticks)) {
                if (stick.id !== e.pointerId) continue;
                delete this.sticks[name];
                place(name, null);
            }
        };
        window.addEventListener('pointerup', release);
        window.addEventListener('pointercancel', release);
        for (const action of ['dash', 'rewind']) {
            document.getElementById(`touch-${action}`).addEventListener('pointerdown', e => {
                e.preventDefault();
                this.pressed.add(action);
            });
        }
    }

    /** Forget everything held, so nothing sticks after a pause or a lost focus */
    clear() {
        this.keys.clear();
        this.pressed.clear();
        this.mouse.down = false;
        this.sticks = {};
        for (const el of document.querySelectorAll('.stick')) el.classList.remove('on');
    }

    /** Once per drawn frame. Menus use it too, so a controller can start a game. */
    pollGamepad() {
        const pads = navigator.getGamepads ? navigator.getGamepads() : [];
        const pad = [...pads].find(p => p && p.connected && p.mapping === 'standard');
        this.pad = pad || null;
        if (!pad) {
            this.padButtons = [];
            return;
        }
        const now = pad.buttons.map(b => b.pressed);
        const hit = i => now[i] && !this.padButtons[i];
        const start = hit(9);
        const confirm = hit(0);
        if (this.isPlaying()) {
            if (confirm || hit(5)) this.pressed.add('dash');
            if (hit(3)) this.pressed.add('rewind');
        }
        this.padButtons = now;
        if (start) this.onPause();
        else if (confirm && !this.isPlaying()) this.onConfirm();
    }

    read(player) {
        const held = (...codes) => codes.some(c => this.keys.has(c)) ? 1 : 0;
        const input = {
            moveX: held('KeyD') - held('KeyA'),
            moveY: held('KeyS') - held('KeyW'),
            aim: null,
            fire: this.mouse.down,
            dash: this.pressed.has('dash'),
            rewind: this.pressed.has('rewind')
        };
        this.pressed.clear();

        if (this.mouse.aiming) {
            const at = this.view.toArena(this.mouse.x, this.mouse.y);
            input.aim = Math.atan2(at.y - player.y, at.x - player.x);
        }
        const arrowX = held('ArrowRight') - held('ArrowLeft');
        const arrowY = held('ArrowDown') - held('ArrowUp');
        const stick = (x, y, dead) => Math.hypot(x, y) > dead;
        if (arrowX || arrowY) {
            input.aim = Math.atan2(arrowY, arrowX);
            input.fire = true;
        }
        if (this.pad) {
            const [lx, ly, rx = 0, ry = 0] = this.pad.axes;
            if (stick(lx, ly, 0.2)) [input.moveX, input.moveY] = [lx, ly];
            if (stick(rx, ry, 0.35)) {
                input.aim = Math.atan2(ry, rx);
                input.fire = true;
                this.mouse.aiming = false;
            }
        }
        const { move, aim } = this.sticks;
        if (move && stick(move.x, move.y, 0.15)) [input.moveX, input.moveY] = [move.x, move.y];
        if (aim && stick(aim.x, aim.y, 0.25)) {
            input.aim = Math.atan2(aim.y, aim.x);
            input.fire = true;
        }
        return input;
    }
}
