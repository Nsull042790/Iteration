/**
 * GHOST PROTOCOL - Simulation
 * All rules, no drawing and no browser: the same code runs in the game and in
 * the tests. One step() is exactly 1/60 second, and nothing here is random,
 * so the same inputs always give the same loop.
 *
 * A ghost is a recording of where a past self stood and when they fired. It
 * replays that recording exactly and cannot be hurt: it already happened.
 */
const GHOST_RULES = {
    width: 1280,
    height: 720,
    border: 20,
    ticksPerSecond: 60,
    loopTicks: 20 * 60,
    phantomBonusTicks: 2 * 60,
    minLoopTicks: 60,           // Rewinding sooner than this is ignored
    linkTicks: 3 * 60,
    spawnWarningTicks: 45,
    plateRadius: 34,
    nodeRadius: 26,
    player: {
        radius: 12, health: 3, maxHealth: 5, speed: 4.2,
        dashSpeed: 13, dashTicks: 10, dashCooldown: 45, dashGrace: 4,
        hurtGrace: 60, fireInterval: 7
    },
    shot: { speed: 13, life: 44, radius: 5, damage: 1 },
    enemies: {
        drone: { radius: 13, health: 3, speed: 2.1 },
        sentry: { radius: 18, health: 12, period: 120, aimTicks: 45, shotSpeed: 6 },
        charger: { radius: 16, health: 8, aimTicks: 40, dashTicks: 28, dashSpeed: 11, restTicks: 55 }
    },
    boss: { radius: 46, spiralPeriod: 150, spiralTicks: 60, slamPeriod: 200, slamWarning: 55, slamRadius: 95 },
    // How a loop ends decides what its ghost leaves behind
    ghosts: {
        echo: { name: 'FALLEN ECHO', color: '#00f0ff', effect: 'Explodes where you fell', blastRadius: 130, blastDamage: 20 },
        shade: { name: 'VENGEFUL SHADE', color: '#ff00aa', effect: 'Hunts the guardian after you fall', speed: 5, damage: 40 },
        spirit: { name: 'LOST SPIRIT', color: '#b388ff', effect: 'Leaves a repair at the edge', heal: 2 },
        phantom: { name: 'DEPLETED PHANTOM', color: '#ffaa33', effect: 'Adds 2 seconds to every loop' }
    }
};

const CAUSE_TO_GHOST = { enemy: 'echo', rewind: 'echo', boss: 'shade', fall: 'spirit', time: 'phantom' };

class GhostSim {
    constructor(sector) {
        this.sector = sector;
        this.ghosts = [];       // { type, frames: [[x, y, aim, fired, dashing], ...] }
        this.loop = 0;
        this.kills = 0;
        const { width: w, height: h, border: b } = GHOST_RULES;
        this.walls = [
            [0, 0, w, b], [0, h - b, w, b], [0, 0, b, h], [w - b, 0, b, h],
            ...sector.walls
        ];
        this.startLoop();
    }

    get loopsLeft() {
        return this.sector.loops - this.loop;
    }

    get loopLength() {
        const phantoms = this.ghosts.filter(g => g.type === 'phantom').length;
        return GHOST_RULES.loopTicks + phantoms * GHOST_RULES.phantomBonusTicks;
    }

    /** Reset the arena. Ghosts stay, and everything else starts over. */
    startLoop() {
        const { sector } = this;
        const [x, y] = sector.start;
        this.loop++;
        this.tick = 0;
        this.state = 'running';     // running | looped | cleared | purged
        this.endCause = null;
        this.events = [];
        this.recording = [];
        this.player = {
            x, y, aim: -Math.PI / 2, health: GHOST_RULES.player.health,
            dashTicks: 0, dashCooldown: 0, dashX: 0, dashY: 0,
            grace: 0, fireCooldown: 0, safeX: x, safeY: y
        };
        this.nodes = sector.nodes.map(n => ({
            ...n, maxHp: n.hp, radius: GHOST_RULES.nodeRadius, alive: true,
            shielded: n.plate !== undefined, reboot: 0
        }));
        this.boss = sector.boss ? {
            ...sector.boss, maxHp: sector.boss.hp, radius: GHOST_RULES.boss.radius, alive: true, angle: 0
        } : null;
        this.plates = sector.plates.map(p => ({ ...p, pressed: false }));
        this.enemies = [];
        this.spawnQueue = sector.spawns.map(([seconds, type, sx, sy]) => ({
            tick: Math.round(seconds * GHOST_RULES.ticksPerSecond), type, x: sx, y: sy
        }));
        this.shots = [];
        this.enemyShots = [];
        this.slams = [];
        this.pickups = [];
        this.shades = [];
        this.actors = [];
    }

    emit(type, x, y, data) {
        this.events.push({ type, x, y, ...data });
    }

    /**
     * Advance one tick.
     * input: { moveX, moveY, aim, fire, dash, rewind }. dash and rewind are
     * true only on the tick they were pressed. aim is an angle, or null to keep.
     */
    step(input) {
        if (this.state !== 'running') return;
        this.tick++;

        this.updatePlayer(input);
        this.updateGhosts();
        this.updatePlates();
        this.updateNodes();
        this.updateSpawns();
        this.updateEnemies();
        this.updateBoss();
        this.updateShots();
        this.updateEnemyShots();
        this.updateSlams();
        this.updatePickups();

        // Winning beats dying on the same tick
        const nodesDown = this.nodes.every(n => !n.alive);
        if (nodesDown && (!this.boss || !this.boss.alive)) {
            this.state = 'cleared';
            this.emit('cleared', this.player.x, this.player.y);
        } else if (this.endCause) {
            this.endLoop(this.endCause);
        } else if (input.rewind && this.tick >= GHOST_RULES.minLoopTicks) {
            this.endLoop('rewind');
        } else if (this.tick >= this.loopLength) {
            this.endLoop('time');
        }
    }

    endLoop(cause) {
        this.endCause = cause;
        const type = CAUSE_TO_GHOST[cause];
        const ghost = { type, frames: this.recording };
        if (type === 'spirit') ghost.drop = [this.player.safeX, this.player.safeY];
        this.ghosts.push(ghost);
        this.state = this.loop >= this.sector.loops ? 'purged' : 'looped';
        this.emit('loopEnd', this.player.x, this.player.y, { cause, ghost: type });
    }

    // ---- The player and their past selves ----

    updatePlayer(input) {
        const p = this.player;
        const rules = GHOST_RULES.player;
        if (input.aim !== null && Number.isFinite(input.aim)) p.aim = input.aim;
        if (p.grace > 0) p.grace--;
        if (p.dashCooldown > 0) p.dashCooldown--;
        if (p.fireCooldown > 0) p.fireCooldown--;

        // A stick can lean halfway, but diagonals are never faster
        let mx = input.moveX || 0;
        let my = input.moveY || 0;
        const length = Math.hypot(mx, my);
        if (length > 1) {
            mx /= length;
            my /= length;
        }

        if (input.dash && p.dashCooldown === 0) {
            p.dashX = length > 0.1 ? mx / Math.hypot(mx, my) : Math.cos(p.aim);
            p.dashY = length > 0.1 ? my / Math.hypot(mx, my) : Math.sin(p.aim);
            p.dashTicks = rules.dashTicks;
            p.dashCooldown = rules.dashCooldown;
            p.grace = Math.max(p.grace, rules.dashTicks + rules.dashGrace);
            this.emit('dash', p.x, p.y);
        }

        const dashing = p.dashTicks > 0;
        if (dashing) {
            p.dashTicks--;
            p.x += p.dashX * rules.dashSpeed;
            p.y += p.dashY * rules.dashSpeed;
        } else {
            p.x += mx * rules.speed;
            p.y += my * rules.speed;
        }
        this.pushOutOfWalls(p, rules.radius);

        // Dashing carries you over a pit; stopping over one does not
        if (this.inPit(p.x, p.y)) {
            if (p.dashTicks === 0) this.endCause = this.endCause || 'fall';
        } else {
            p.safeX = p.x;
            p.safeY = p.y;
        }

        let fired = false;
        if (input.fire && p.fireCooldown === 0) {
            fired = true;
            p.fireCooldown = rules.fireInterval;
            this.fireShot(p.x, p.y, p.aim, false);
        }
        this.recording.push([p.x, p.y, p.aim, fired, dashing]);
    }

    updateGhosts() {
        // Everyone the enemies can see: you, and every ghost still replaying
        this.actors = [{ x: this.player.x, y: this.player.y, ghost: null }];
        for (const ghost of this.ghosts) {
            const frame = ghost.frames[this.tick - 1];
            if (frame) {
                this.actors.push({ x: frame[0], y: frame[1], aim: frame[2], dashing: frame[4], ghost });
                if (frame[3]) this.fireShot(frame[0], frame[1], frame[2], true);
            } else if (this.tick === ghost.frames.length + 1) {
                this.ghostEnds(ghost);
            }
        }

        const { shade } = GHOST_RULES.ghosts;
        for (const hunter of this.shades) {
            if (!this.boss || !this.boss.alive) break;
            const angle = Math.atan2(this.boss.y - hunter.y, this.boss.x - hunter.x);
            hunter.x += Math.cos(angle) * shade.speed;
            hunter.y += Math.sin(angle) * shade.speed;
            if (Math.hypot(this.boss.x - hunter.x, this.boss.y - hunter.y) < this.boss.radius) {
                hunter.done = true;
                this.emit('shadeHit', hunter.x, hunter.y);
                this.damageBoss(shade.damage);
            }
        }
        this.shades = this.shades.filter(s => !s.done);
    }

    ghostEnds(ghost) {
        const [x, y] = ghost.frames[ghost.frames.length - 1];
        const { echo } = GHOST_RULES.ghosts;
        this.emit('ghostEnd', x, y, { ghost: ghost.type });
        if (ghost.type === 'echo') {
            const reach = target => Math.hypot(target.x - x, target.y - y) < echo.blastRadius + target.radius;
            for (const enemy of this.enemies) if (reach(enemy)) this.damageEnemy(enemy, echo.blastDamage);
            for (const node of this.nodes) if (reach(node)) this.damageNode(node, echo.blastDamage);
            if (this.boss && this.boss.alive && reach(this.boss)) this.damageBoss(echo.blastDamage);
        } else if (ghost.type === 'shade') {
            this.shades.push({ x, y });
        } else if (ghost.type === 'spirit') {
            this.pickups.push({ x: ghost.drop[0], y: ghost.drop[1] });
        }
    }

    hurtPlayer(cause) {
        const p = this.player;
        if (p.grace > 0 || this.endCause) return false;
        p.health--;
        p.grace = GHOST_RULES.player.hurtGrace;
        this.emit('hurt', p.x, p.y);
        if (p.health <= 0) this.endCause = cause;
        return true;
    }

    // ---- Objectives ----

    updatePlates() {
        for (const plate of this.plates) {
            const pressed = this.actors.some(a => Math.hypot(a.x - plate.x, a.y - plate.y) < GHOST_RULES.plateRadius);
            if (pressed !== plate.pressed) this.emit(pressed ? 'plateOn' : 'plateOff', plate.x, plate.y);
            plate.pressed = pressed;
        }
    }

    updateNodes() {
        for (const node of this.nodes) {
            if (node.plate !== undefined) node.shielded = !this.plates[node.plate].pressed;
            if (node.reboot > 0 && --node.reboot === 0) {
                node.alive = true;
                node.hp = node.maxHp;
                this.emit('reboot', node.x, node.y);
            }
        }
    }

    damageNode(node, amount) {
        if (!node.alive) return;
        if (node.shielded) {
            this.emit('blocked', node.x, node.y);
            return;
        }
        node.hp -= amount;
        if (node.hp > 0) return;
        node.hp = 0;
        node.alive = false;
        this.emit('nodeDown', node.x, node.y);
        if (!node.link) return;
        const group = this.nodes.filter(n => n.link === node.link);
        if (group.every(n => !n.alive)) {
            for (const n of group) n.reboot = 0;
            this.emit('linkBroken', node.x, node.y);
        } else {
            node.reboot = GHOST_RULES.linkTicks;
        }
    }

    // ---- Enemies ----

    updateSpawns() {
        for (const spawn of this.spawnQueue) {
            if (this.tick !== spawn.tick) continue;
            const { radius, health } = GHOST_RULES.enemies[spawn.type];
            this.enemies.push({
                type: spawn.type, x: spawn.x, y: spawn.y, radius, hp: health, maxHp: health,
                mode: 'idle', timer: 0, aim: 0, alive: true
            });
            this.emit('spawn', spawn.x, spawn.y);
        }
    }

    /** Spawns that are about to happen, for the warning markers */
    get warnings() {
        return this.spawnQueue.filter(s => s.tick > this.tick && s.tick - this.tick <= GHOST_RULES.spawnWarningTicks);
    }

    nearestActor(x, y, needsSight = false) {
        let best = null;
        let bestDistance = Infinity;
        for (const actor of this.actors) {
            const distance = Math.hypot(actor.x - x, actor.y - y);
            if (distance >= bestDistance) continue;
            if (needsSight && !this.canSee(x, y, actor.x, actor.y)) continue;
            best = actor;
            bestDistance = distance;
        }
        return best;
    }

    updateEnemies() {
        const p = this.player;
        for (const e of this.enemies) {
            const rules = GHOST_RULES.enemies[e.type];
            e.timer++;
            if (e.type === 'drone') this.updateDrone(e, rules);
            else if (e.type === 'sentry') this.updateSentry(e, rules);
            else this.updateCharger(e, rules);

            const touching = Math.hypot(e.x - p.x, e.y - p.y) < e.radius + GHOST_RULES.player.radius;
            if (e.alive && touching && this.hurtPlayer('enemy') && e.type === 'drone') {
                this.damageEnemy(e, e.hp);
            }
        }
        this.enemies = this.enemies.filter(e => e.alive);
    }

    updateDrone(e, rules) {
        const target = this.nearestActor(e.x, e.y);
        const dx = target.x - e.x;
        const dy = target.y - e.y;
        const distance = Math.hypot(dx, dy);
        e.aim = Math.atan2(dy, dx);
        // A drone holds onto a ghost instead of passing through it
        if (target.ghost && distance < e.radius + GHOST_RULES.player.radius + 4) return;
        if (distance > 0) {
            e.x += dx / distance * rules.speed;
            e.y += dy / distance * rules.speed;
        }
        // Keep a pack from stacking into one dot
        for (const other of this.enemies) {
            if (other === e || other.type !== 'drone') continue;
            const ox = e.x - other.x;
            const oy = e.y - other.y;
            const gap = Math.hypot(ox, oy);
            if (gap > 0 && gap < e.radius * 2) {
                e.x += ox / gap * 0.6;
                e.y += oy / gap * 0.6;
            }
        }
        this.pushOutOfWalls(e, e.radius);
    }

    updateSentry(e, rules) {
        if (e.mode === 'idle') {
            const target = this.nearestActor(e.x, e.y, true);
            if (target) e.aim = Math.atan2(target.y - e.y, target.x - e.x);
            if (target && e.timer >= rules.period - rules.aimTicks) {
                e.mode = 'aim';
                e.timer = 0;
                this.emit('warn', e.x, e.y);
            }
        } else if (e.timer >= rules.aimTicks) {
            // The aim locked when the warning line appeared, so moving away works
            this.enemyShots.push(this.makeEnemyShot(e.x, e.y, e.aim, rules.shotSpeed, 'enemy'));
            this.emit('enemyFire', e.x, e.y);
            e.mode = 'idle';
            e.timer = 0;
        }
    }

    updateCharger(e, rules) {
        if (e.mode === 'idle' && e.timer >= rules.restTicks) {
            const target = this.nearestActor(e.x, e.y);
            e.aim = Math.atan2(target.y - e.y, target.x - e.x);
            e.mode = 'aim';
            e.timer = 0;
            this.emit('warn', e.x, e.y);
        } else if (e.mode === 'aim' && e.timer >= rules.aimTicks) {
            e.mode = 'dash';
            e.timer = 0;
        } else if (e.mode === 'dash') {
            e.x += Math.cos(e.aim) * rules.dashSpeed;
            e.y += Math.sin(e.aim) * rules.dashSpeed;
            if (this.pushOutOfWalls(e, e.radius) || e.timer >= rules.dashTicks) {
                e.mode = 'idle';
                e.timer = 0;
            }
        }
    }

    damageEnemy(enemy, amount) {
        if (!enemy.alive) return;
        enemy.hp -= amount;
        if (enemy.hp > 0) return;
        enemy.alive = false;
        this.kills++;
        this.emit('kill', enemy.x, enemy.y, { enemy: enemy.type });
    }

    updateBoss() {
        const boss = this.boss;
        if (!boss || !boss.alive) return;
        const rules = GHOST_RULES.boss;
        const enraged = boss.hp < boss.maxHp / 2;
        const t = this.tick;

        // Rotating spiral: the gaps turn slowly enough to walk with
        boss.angle = t * 0.021;
        const spiralTick = t % rules.spiralPeriod;
        if (t > rules.spiralPeriod / 2 && spiralTick < rules.spiralTicks && spiralTick % 7 === 0) {
            const arms = enraged ? 4 : 3;
            for (let i = 0; i < arms; i++) {
                const angle = boss.angle + i * Math.PI * 2 / arms;
                const x = boss.x + Math.cos(angle) * boss.radius;
                const y = boss.y + Math.sin(angle) * boss.radius;
                this.enemyShots.push(this.makeEnemyShot(x, y, angle, 3.4, 'boss'));
            }
            this.emit('enemyFire', boss.x, boss.y);
        }

        // Slam: a marked circle under the nearest target, and under you once enraged
        if (t % rules.slamPeriod === 0) {
            const near = this.nearestActor(boss.x, boss.y);
            this.slams.push({ x: near.x, y: near.y, timer: 0 });
            if (enraged && near.ghost) this.slams.push({ x: this.player.x, y: this.player.y, timer: 0 });
            this.emit('warn', near.x, near.y);
        }

        if (Math.hypot(boss.x - this.player.x, boss.y - this.player.y) < boss.radius + GHOST_RULES.player.radius) {
            this.hurtPlayer('boss');
        }
    }

    damageBoss(amount) {
        const boss = this.boss;
        if (!boss.alive) return;
        boss.hp = Math.max(0, boss.hp - amount);
        if (boss.hp === 0) {
            boss.alive = false;
            this.emit('bossDown', boss.x, boss.y);
        }
    }

    updateSlams() {
        const { slamWarning, slamRadius } = GHOST_RULES.boss;
        for (const slam of this.slams) {
            if (++slam.timer < slamWarning) continue;
            this.emit('slam', slam.x, slam.y);
            if (Math.hypot(slam.x - this.player.x, slam.y - this.player.y) < slamRadius) this.hurtPlayer('boss');
        }
        this.slams = this.slams.filter(s => s.timer < slamWarning);
    }

    // ---- Shots and pickups ----

    fireShot(x, y, angle, fromGhost) {
        const { speed, life } = GHOST_RULES.shot;
        this.shots.push({
            x: x + Math.cos(angle) * 10, y: y + Math.sin(angle) * 10,
            vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, life, fromGhost
        });
        this.emit('fire', x, y, { fromGhost, angle });
    }

    makeEnemyShot(x, y, angle, speed, cause) {
        return { x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, life: 300, radius: 7, cause };
    }

    updateShots() {
        const { radius, damage } = GHOST_RULES.shot;
        for (const shot of this.shots) {
            // Two half-steps, so a fast shot cannot skip through a thin target
            for (let half = 0; half < 2 && shot.life > 0; half++) {
                shot.x += shot.vx / 2;
                shot.y += shot.vy / 2;
                const hits = target => target.alive &&
                    Math.hypot(target.x - shot.x, target.y - shot.y) < target.radius + radius;
                const enemy = this.enemies.find(hits);
                const node = enemy ? null : this.nodes.find(hits);
                if (enemy) this.damageEnemy(enemy, damage);
                else if (node) this.damageNode(node, damage);
                else if (this.boss && hits(this.boss)) this.damageBoss(damage);
                else if (!this.inWall(shot.x, shot.y)) continue;
                shot.life = 0;
                this.emit('impact', shot.x, shot.y);
            }
            shot.life--;
        }
        this.shots = this.shots.filter(s => s.life > 0);
        this.enemies = this.enemies.filter(e => e.alive);
    }

    updateEnemyShots() {
        const reach = GHOST_RULES.player.radius;
        for (const shot of this.enemyShots) {
            shot.x += shot.vx;
            shot.y += shot.vy;
            shot.life--;
            if (this.inWall(shot.x, shot.y)) {
                shot.life = 0;
                continue;
            }
            // Ghosts soak up shots, so a past self can be your cover
            const hit = this.actors.find(a => Math.hypot(a.x - shot.x, a.y - shot.y) < reach + shot.radius - 3);
            if (!hit) continue;
            if (hit.ghost) {
                shot.life = 0;
                this.emit('soak', shot.x, shot.y);
            } else if (this.hurtPlayer(shot.cause)) {
                shot.life = 0;
            }
        }
        this.enemyShots = this.enemyShots.filter(s => s.life > 0);
    }

    updatePickups() {
        const p = this.player;
        for (const pickup of this.pickups) {
            if (Math.hypot(pickup.x - p.x, pickup.y - p.y) > 30) continue;
            pickup.taken = true;
            p.health = Math.min(GHOST_RULES.player.maxHealth, p.health + GHOST_RULES.ghosts.spirit.heal);
            this.emit('repair', p.x, p.y);
        }
        this.pickups = this.pickups.filter(k => !k.taken);
    }

    // ---- Geometry ----

    pushOutOfWalls(body, radius) {
        let touched = false;
        for (const [x, y, w, h] of this.walls) {
            const nearX = Math.max(x, Math.min(body.x, x + w));
            const nearY = Math.max(y, Math.min(body.y, y + h));
            const dx = body.x - nearX;
            const dy = body.y - nearY;
            const distance = Math.hypot(dx, dy);
            if (distance >= radius) continue;
            touched = true;
            if (distance > 0) {
                body.x = nearX + dx / distance * radius;
                body.y = nearY + dy / distance * radius;
            } else {
                // Centre is inside the wall: leave by the nearest open side
                const { width, height } = GHOST_RULES;
                const exits = [
                    [body.x - x, x - radius, body.y],
                    [x + w - body.x, x + w + radius, body.y],
                    [body.y - y, body.x, y - radius],
                    [y + h - body.y, body.x, y + h + radius]
                ].filter(([, ex, ey]) => ex > 0 && ex < width && ey > 0 && ey < height);
                exits.sort((a, b) => a[0] - b[0]);
                [, body.x, body.y] = exits[0];
            }
        }
        return touched;
    }

    inWall(px, py) {
        return this.walls.some(([x, y, w, h]) => px > x && px < x + w && py > y && py < y + h);
    }

    inPit(px, py) {
        return this.sector.pits.some(([x, y, w, h]) => px > x && px < x + w && py > y && py < y + h);
    }

    canSee(x1, y1, x2, y2) {
        const steps = Math.ceil(Math.hypot(x2 - x1, y2 - y1) / 12);
        for (let i = 1; i < steps; i++) {
            if (this.inWall(x1 + (x2 - x1) * i / steps, y1 + (y2 - y1) * i / steps)) return false;
        }
        return true;
    }

    // ---- Results ----

    get rank() {
        const over = this.loop - this.sector.par;
        return over <= 0 ? 'S' : over === 1 ? 'A' : over === 2 ? 'B' : 'C';
    }

    get score() {
        if (this.state !== 'cleared') return 0;
        const secondsLeft = Math.floor((this.loopLength - this.tick) / GHOST_RULES.ticksPerSecond);
        return 1000 + this.loopsLeft * 500 + secondsLeft * 25;
    }
}

if (typeof module !== 'undefined') module.exports = { GhostSim, GHOST_RULES };
