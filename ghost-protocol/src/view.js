/**
 * GHOST PROTOCOL - View
 * Draws a GhostSim. Reads the simulation and never changes it.
 *
 * Colour language: red can hurt you, white is you, ghosts wear the colour of
 * how they died, and yellow is something to stand on or pick up.
 */
const VIEW = { header: 70, footer: 78 };
const COLORS = { danger: '#ff3b4e', player: '#ffffff', node: '#5dffb0', shield: '#7f8ea3', pad: '#ffe14d' };

class GhostView {
    constructor(canvas) {
        this.canvas = canvas;
        this.ctx = canvas.getContext('2d');
        this.glows = {};
        this.particles = [];
        this.rings = [];
        this.shake = 0;
        this.flash = null;
        this.time = 0;
        this.resize();
        window.addEventListener('resize', () => this.resize());
    }

    resize() {
        const ratio = Math.min(window.devicePixelRatio || 1, 2);
        const w = window.innerWidth;
        const h = window.innerHeight;
        this.canvas.width = Math.round(w * ratio);
        this.canvas.height = Math.round(h * ratio);
        this.ratio = ratio;
        const totalHeight = GHOST_RULES.height + VIEW.header + VIEW.footer;
        this.scale = Math.min(w / GHOST_RULES.width, h / totalHeight);
        this.left = (w - GHOST_RULES.width * this.scale) / 2;
        this.top = (h - totalHeight * this.scale) / 2 + VIEW.header * this.scale;
        this.floor = null;
        const hint = document.getElementById('hint');
        hint.style.top = `${this.top + (GHOST_RULES.height + 44) * this.scale}px`;
    }

    toArena(clientX, clientY) {
        return { x: (clientX - this.left) / this.scale, y: (clientY - this.top) / this.scale };
    }

    // ---- Effects ----

    burst(x, y, color, count, speed) {
        for (let i = 0; i < count && this.particles.length < 400; i++) {
            const angle = Math.random() * Math.PI * 2;
            const v = speed * (0.3 + Math.random() * 0.7);
            this.particles.push({ x, y, vx: Math.cos(angle) * v, vy: Math.sin(angle) * v, life: 1, fade: 0.02 + Math.random() * 0.03, color });
        }
    }

    ring(x, y, color, radius, speed = 0.05) {
        this.rings.push({ x, y, color, radius, life: 1, speed });
    }

    setFlash(color, strength) {
        if (!window.comfortSettings.reduceFlashing) this.flash = { color, strength };
    }

    /** Turn simulation events into sparks, rings and shake */
    show(event) {
        const { x, y } = event;
        const ghost = GHOST_RULES.ghosts[event.ghost];
        switch (event.type) {
            case 'impact': this.burst(x, y, '#c9f6ff', 2, 2.5); break;
            case 'soak': this.burst(x, y, '#c9f6ff', 5, 2); break;
            case 'blocked': this.ring(x, y, COLORS.shield, 34, 0.12); break;
            case 'dash': this.ring(x, y, COLORS.player, 26, 0.08); break;
            case 'hurt': this.burst(x, y, COLORS.player, 18, 6); this.shake = 12; this.setFlash(COLORS.danger, 0.18); break;
            case 'kill': this.burst(x, y, COLORS.danger, 14, 5); this.shake = Math.max(this.shake, 3); break;
            case 'spawn': this.ring(x, y, COLORS.danger, 36); break;
            case 'nodeDown': this.burst(x, y, COLORS.node, 34, 8); this.ring(x, y, COLORS.node, 110, 0.03); this.shake = 9; break;
            case 'linkBroken': this.ring(x, y, COLORS.node, 260, 0.02); break;
            case 'reboot': this.ring(x, y, COLORS.danger, 80); break;
            case 'plateOn': this.ring(x, y, COLORS.pad, 60); break;
            case 'repair': this.burst(x, y, COLORS.pad, 14, 3); this.ring(x, y, COLORS.pad, 44); break;
            case 'slam': this.ring(x, y, COLORS.danger, GHOST_RULES.boss.slamRadius, 0.06); this.burst(x, y, COLORS.danger, 16, 6); this.shake = 7; break;
            case 'shadeHit': this.burst(x, y, GHOST_RULES.ghosts.shade.color, 24, 7); this.shake = 6; break;
            case 'bossDown': this.burst(x, y, COLORS.danger, 90, 12); this.ring(x, y, COLORS.player, 420, 0.015); this.shake = 20; break;
            case 'loopEnd': this.burst(x, y, ghost.color, 40, 7); this.ring(x, y, ghost.color, 160, 0.03); this.shake = 10; break;
            case 'ghostEnd':
                this.burst(x, y, ghost.color, 20, 5);
                this.ring(x, y, ghost.color, event.ghost === 'echo' ? GHOST_RULES.ghosts.echo.blastRadius : 40, 0.05);
                break;
        }
    }

    clearEffects() {
        this.particles = [];
        this.rings = [];
        this.shake = 0;
        this.flash = null;
    }

    // ---- Drawing helpers ----

    circle(x, y, radius) {
        this.ctx.beginPath();
        this.ctx.arc(x, y, radius, 0, Math.PI * 2);
    }

    /** Soft light behind something. Drawn once per colour, then reused. */
    glow(x, y, radius, color, alpha = 0.5) {
        let sprite = this.glows[color];
        if (!sprite) {
            sprite = this.glows[color] = document.createElement('canvas');
            sprite.width = sprite.height = 64;
            const g = sprite.getContext('2d');
            const fill = g.createRadialGradient(32, 32, 0, 32, 32, 32);
            fill.addColorStop(0, color);
            fill.addColorStop(1, `${color}00`);
            g.fillStyle = fill;
            g.fillRect(0, 0, 64, 64);
        }
        this.ctx.globalAlpha = alpha;
        this.ctx.drawImage(sprite, x - radius, y - radius, radius * 2, radius * 2);
        this.ctx.globalAlpha = 1;
    }

    /** The parts of a sector that never move, drawn once per size */
    drawFloor(sim) {
        if (!this.floor || this.floorSector !== sim.sector) {
            const scale = this.scale * this.ratio;
            const { width, height, border } = GHOST_RULES;
            this.floorSector = sim.sector;
            this.floor = document.createElement('canvas');
            this.floor.width = Math.ceil(width * scale);
            this.floor.height = Math.ceil(height * scale);
            const g = this.floor.getContext('2d');
            g.scale(scale, scale);
            g.fillStyle = '#0a0d16';
            g.fillRect(0, 0, width, height);
            g.strokeStyle = 'rgba(0, 240, 255, 0.07)';
            g.lineWidth = 1;
            g.beginPath();
            for (let x = border; x < width; x += 40) { g.moveTo(x, 0); g.lineTo(x, height); }
            for (let y = border; y < height; y += 40) { g.moveTo(0, y); g.lineTo(width, y); }
            g.stroke();
            for (const [x, y, w, h] of sim.sector.pits) {
                g.fillStyle = '#000';
                g.fillRect(x, y, w, h);
                g.save();
                g.beginPath();
                g.rect(x, y, w, h);
                g.clip();
                g.strokeStyle = 'rgba(179, 136, 255, 0.28)';
                for (let i = -h; i < w; i += 18) { g.beginPath(); g.moveTo(x + i, y + h); g.lineTo(x + i + h, y); g.stroke(); }
                g.restore();
                g.strokeStyle = '#b388ff';
                g.lineWidth = 3;
                g.strokeRect(x, y, w, h);
            }
            for (const [x, y, w, h] of sim.sector.walls) {
                g.fillStyle = '#26364a';
                g.fillRect(x, y, w, h);
                g.fillStyle = '#3a5170';
                g.fillRect(x, y, w, 5);
            }
            g.strokeStyle = '#26364a';
            g.lineWidth = border * 2;
            g.strokeRect(0, 0, width, height);
        }
        this.ctx.drawImage(this.floor, 0, 0, GHOST_RULES.width, GHOST_RULES.height);
    }

    operative(x, y, aim, color, alpha, label) {
        const { ctx } = this;
        const r = GHOST_RULES.player.radius;
        this.glow(x, y, 36, color, 0.45 * alpha);
        ctx.globalAlpha = alpha;
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(aim);
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.moveTo(r + 7, 0);
        ctx.lineTo(-r, r);
        ctx.lineTo(-r * 0.4, 0);
        ctx.lineTo(-r, -r);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
        if (label) this.text(label, x, y - 24, 15, color, 'center');
        ctx.globalAlpha = 1;
    }

    text(value, x, y, size, color, align = 'left') {
        const { ctx } = this;
        ctx.font = `${size}px 'Share Tech Mono', 'Courier New', monospace`;
        ctx.textAlign = align;
        ctx.textBaseline = 'middle';
        ctx.fillStyle = color;
        ctx.fillText(value, x, y);
    }

    healthArc(target, color) {
        const { ctx } = this;
        ctx.strokeStyle = color;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(target.x, target.y, target.radius + 8, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * target.hp / target.maxHp);
        ctx.stroke();
    }

    // ---- The frame ----

    /** Move the effects on by 1/60 second, so they look the same on every screen */
    update() {
        this.time++;
        this.shake = this.shake < 0.5 ? 0 : this.shake * 0.86;
        for (const k of this.particles) {
            k.x += k.vx;
            k.y += k.vy;
            k.vx *= 0.93;
            k.vy *= 0.93;
            k.life -= k.fade;
        }
        for (const r of this.rings) r.life -= r.speed;
        this.particles = this.particles.filter(k => k.life > 0);
        this.rings = this.rings.filter(r => r.life > 0);
        if (this.flash && (this.flash.strength -= 0.02) <= 0) this.flash = null;
    }

    /** rewindTick: null in play, or the moment to show while time runs backwards */
    draw(sim, rewindTick = null) {
        const { ctx } = this;
        const scale = this.scale * this.ratio;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.fillStyle = '#050508';
        ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

        const amount = this.shake * window.comfortSettings.shake / 100;
        const shakeX = (Math.random() - 0.5) * amount;
        const shakeY = (Math.random() - 0.5) * amount;
        ctx.setTransform(scale, 0, 0, scale, (this.left + shakeX) * this.ratio, (this.top + shakeY) * this.ratio);

        // Aiming lines and blasts stop at the arena edge
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, GHOST_RULES.width, GHOST_RULES.height);
        ctx.clip();
        this.drawFloor(sim);
        this.drawPlates(sim);
        this.drawNodes(sim);
        if (rewindTick === null) {
            this.drawThreats(sim);
            this.drawActors(sim);
        } else {
            this.drawRewind(sim, rewindTick);
        }
        this.drawEffects();
        ctx.restore();

        ctx.setTransform(scale, 0, 0, scale, this.left * this.ratio, this.top * this.ratio);
        this.drawHeader(sim, rewindTick);
        this.drawTimeline(sim, rewindTick);
    }

    drawPlates(sim) {
        const { ctx } = this;
        for (const plate of sim.plates) {
            const r = GHOST_RULES.plateRadius;
            if (plate.pressed) this.glow(plate.x, plate.y, 80, COLORS.pad, 0.5);
            ctx.strokeStyle = COLORS.pad;
            ctx.lineWidth = plate.pressed ? 6 : 3;
            this.circle(plate.x, plate.y, r);
            ctx.stroke();
            ctx.globalAlpha = plate.pressed ? 0.45 : 0.12;
            ctx.fillStyle = COLORS.pad;
            ctx.fill();
            // A wire to the shield this pad opens
            ctx.globalAlpha = plate.pressed ? 0.8 : 0.3;
            ctx.setLineDash([6, 10]);
            ctx.lineWidth = 2;
            for (const node of sim.nodes) {
                if (sim.plates[node.plate] !== plate || !node.alive) continue;
                ctx.beginPath();
                ctx.moveTo(plate.x, plate.y);
                ctx.lineTo(node.x, node.y);
                ctx.stroke();
            }
            ctx.setLineDash([]);
            ctx.globalAlpha = 1;
        }
    }

    drawNodes(sim) {
        const { ctx } = this;
        const linked = sim.nodes.filter(n => n.link);
        if (linked.length > 1 && linked.some(n => n.alive)) {
            ctx.strokeStyle = COLORS.node;
            ctx.globalAlpha = 0.3;
            ctx.setLineDash([2, 8]);
            ctx.lineWidth = 3;
            ctx.beginPath();
            linked.forEach((n, i) => i ? ctx.lineTo(n.x, n.y) : ctx.moveTo(n.x, n.y));
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.globalAlpha = 1;
        }
        for (const node of sim.nodes) {
            const { x, y, radius } = node;
            if (!node.alive) {
                ctx.strokeStyle = '#2c4a40';
                ctx.lineWidth = 3;
                this.circle(x, y, radius);
                ctx.stroke();
                if (node.reboot > 0) {
                    this.text((node.reboot / 60).toFixed(1), x, y, 22, COLORS.pad, 'center');
                }
                continue;
            }
            this.glow(x, y, 64, node.shielded ? COLORS.shield : COLORS.node, 0.4);
            ctx.fillStyle = node.shielded ? COLORS.shield : COLORS.node;
            ctx.save();
            ctx.translate(x, y);
            ctx.rotate(this.time * 0.01);
            ctx.fillRect(-13, -13, 26, 26);
            ctx.restore();
            this.healthArc(node, node.shielded ? COLORS.shield : COLORS.node);
            if (node.shielded) {
                ctx.strokeStyle = COLORS.shield;
                ctx.lineWidth = 3;
                ctx.beginPath();
                for (let i = 0; i <= 6; i++) ctx.lineTo(x + Math.cos(i * Math.PI / 3) * 48, y + Math.sin(i * Math.PI / 3) * 48);
                ctx.stroke();
            }
        }
    }

    drawThreats(sim) {
        const { ctx } = this;
        for (const spawn of sim.warnings) {
            const left = (spawn.tick - sim.tick) / GHOST_RULES.spawnWarningTicks;
            ctx.strokeStyle = COLORS.danger;
            ctx.lineWidth = 2;
            ctx.globalAlpha = 1 - left * 0.6;
            this.circle(spawn.x, spawn.y, 14 + left * 34);
            ctx.stroke();
            ctx.globalAlpha = 1;
        }

        for (const slam of sim.slams) {
            const progress = slam.timer / GHOST_RULES.boss.slamWarning;
            const r = GHOST_RULES.boss.slamRadius;
            ctx.fillStyle = COLORS.danger;
            ctx.globalAlpha = 0.14;
            this.circle(slam.x, slam.y, r);
            ctx.fill();
            ctx.globalAlpha = 0.3;
            this.circle(slam.x, slam.y, r * progress);
            ctx.fill();
            ctx.globalAlpha = 1;
            ctx.strokeStyle = COLORS.danger;
            ctx.lineWidth = 3;
            this.circle(slam.x, slam.y, r);
            ctx.stroke();
        }

        const { boss } = sim;
        if (boss && boss.alive) {
            this.glow(boss.x, boss.y, 130, COLORS.danger, 0.5);
            ctx.strokeStyle = COLORS.danger;
            ctx.lineWidth = 6;
            for (let i = 0; i < 3; i++) {
                const start = boss.angle + i * Math.PI * 2 / 3;
                ctx.beginPath();
                ctx.arc(boss.x, boss.y, boss.radius - 3, start - 0.7, start + 0.7);
                ctx.stroke();
            }
            ctx.fillStyle = boss.hp < boss.maxHp / 2 ? '#fff' : COLORS.danger;
            this.circle(boss.x, boss.y, 17 + Math.sin(this.time * 0.1) * 2);
            ctx.fill();
            this.healthArc(boss, '#fff');
        }

        for (const e of sim.enemies) this.drawEnemy(e);

        for (const shot of sim.enemyShots) {
            this.glow(shot.x, shot.y, 20, COLORS.danger, 0.7);
            ctx.fillStyle = COLORS.danger;
            this.circle(shot.x, shot.y, shot.radius);
            ctx.fill();
            ctx.fillStyle = '#fff';
            this.circle(shot.x, shot.y, 3);
            ctx.fill();
        }
    }

    drawEnemy(e) {
        const { ctx } = this;
        const rules = GHOST_RULES.enemies[e.type];
        this.glow(e.x, e.y, e.radius * 2.2, COLORS.danger, 0.4);
        if (e.mode === 'aim') {
            const reach = e.type === 'charger' ? rules.dashSpeed * rules.dashTicks : 900;
            ctx.strokeStyle = COLORS.danger;
            ctx.lineWidth = e.type === 'charger' ? e.radius * 2 : 2 + 3 * e.timer / rules.aimTicks;
            ctx.globalAlpha = e.type === 'charger' ? 0.25 : 0.6;
            ctx.beginPath();
            ctx.moveTo(e.x, e.y);
            ctx.lineTo(e.x + Math.cos(e.aim) * reach, e.y + Math.sin(e.aim) * reach);
            ctx.stroke();
            ctx.globalAlpha = 1;
        }
        // Each kind has its own outline, so colour is never the only clue
        const sides = { drone: 3, sentry: 4, charger: 5 }[e.type];
        ctx.fillStyle = e.mode === 'aim' ? '#fff' : COLORS.danger;
        ctx.beginPath();
        for (let i = 0; i < sides; i++) {
            const angle = e.aim + i * Math.PI * 2 / sides;
            ctx.lineTo(e.x + Math.cos(angle) * e.radius * 1.2, e.y + Math.sin(angle) * e.radius * 1.2);
        }
        ctx.closePath();
        ctx.fill();
        if (e.hp < e.maxHp) this.healthArc(e, COLORS.danger);
    }

    drawActors(sim) {
        const { ctx } = this;
        for (const shot of sim.shots) {
            ctx.strokeStyle = shot.fromGhost ? 'rgba(140, 225, 240, 0.55)' : '#fff';
            ctx.lineWidth = shot.fromGhost ? 3 : 4;
            ctx.beginPath();
            ctx.moveTo(shot.x - shot.vx * 0.9, shot.y - shot.vy * 0.9);
            ctx.lineTo(shot.x, shot.y);
            ctx.stroke();
        }
        for (const pickup of sim.pickups) {
            this.glow(pickup.x, pickup.y, 34, COLORS.pad, 0.6);
            ctx.fillStyle = COLORS.pad;
            ctx.fillRect(pickup.x - 11, pickup.y - 4, 22, 8);
            ctx.fillRect(pickup.x - 4, pickup.y - 11, 8, 22);
        }
        for (const shade of sim.shades) {
            this.glow(shade.x, shade.y, 46, GHOST_RULES.ghosts.shade.color, 0.9);
        }
        for (const actor of sim.actors) {
            if (!actor.ghost) continue;
            const number = sim.ghosts.indexOf(actor.ghost) + 1;
            this.operative(actor.x, actor.y, actor.aim, GHOST_RULES.ghosts[actor.ghost.type].color, 0.65, String(number));
        }
        const p = sim.player;
        const blink = p.grace > 0 && p.dashTicks === 0 && this.time % 10 < 5;
        if (sim.state !== 'looped' && sim.state !== 'purged') {
            this.operative(p.x, p.y, p.aim, COLORS.player, blink ? 0.45 : 1);
            ctx.strokeStyle = COLORS.player;
            ctx.lineWidth = 2;
            const ready = 1 - p.dashCooldown / GHOST_RULES.player.dashCooldown;
            ctx.globalAlpha = ready === 1 ? 0.7 : 0.35;
            ctx.beginPath();
            ctx.arc(p.x, p.y, 25, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ready);
            ctx.stroke();
            ctx.globalAlpha = 1;
        }
    }

    drawRewind(sim, tick) {
        sim.ghosts.forEach((ghost, i) => {
            for (let trail = 0; trail < 4; trail++) {
                const frame = ghost.frames[Math.min(ghost.frames.length - 1, Math.floor(tick) + trail * 14)];
                this.operative(frame[0], frame[1], frame[2], GHOST_RULES.ghosts[ghost.type].color, 0.7 / (trail + 1), trail ? '' : String(i + 1));
            }
        });
    }

    drawEffects() {
        const { ctx } = this;
        for (const k of this.particles) {
            ctx.globalAlpha = k.life;
            ctx.fillStyle = k.color;
            ctx.fillRect(k.x - 2, k.y - 2, 4, 4);
        }
        for (const r of this.rings) {
            ctx.globalAlpha = r.life;
            ctx.strokeStyle = r.color;
            ctx.lineWidth = 4 * r.life + 1;
            this.circle(r.x, r.y, r.radius * (1 - r.life * r.life));
            ctx.stroke();
        }
        if (this.flash) {
            ctx.globalAlpha = this.flash.strength;
            ctx.fillStyle = this.flash.color;
            ctx.fillRect(0, 0, GHOST_RULES.width, GHOST_RULES.height);
        }
        ctx.globalAlpha = 1;
    }

    drawHeader(sim, rewindTick) {
        const { ctx } = this;
        const { width, player } = GHOST_RULES;
        const tick = rewindTick === null ? sim.tick : rewindTick;
        const left = Math.max(0, sim.loopLength - tick) / 60;
        const urgent = left < 5 && rewindTick === null;

        this.text(rewindTick === null ? left.toFixed(1) : 'REWIND', width / 2, -40, 40, urgent ? COLORS.danger : '#fff', 'center');
        const barWidth = 360;
        ctx.fillStyle = '#1b2431';
        ctx.fillRect((width - barWidth) / 2, -14, barWidth, 6);
        ctx.fillStyle = urgent ? COLORS.danger : '#00f0ff';
        ctx.fillRect((width - barWidth) / 2, -14, barWidth * left * 60 / sim.loopLength, 6);

        // Health
        this.text('HEALTH', 0, -50, 15, '#9fb4c0');
        for (let i = 0; i < Math.max(player.health, sim.player.health); i++) {
            ctx.fillStyle = i < sim.player.health ? '#fff' : '#1b2431';
            ctx.fillRect(i * 30, -32, 24, 14);
        }
        // Loops: used ones wear their ghost's colour
        this.text('LOOPS', 220, -50, 15, '#9fb4c0');
        for (let i = 0; i < sim.sector.loops; i++) {
            const ghost = sim.ghosts[i];
            this.circle(228 + i * 22, -25, 7);
            ctx.fillStyle = ghost ? GHOST_RULES.ghosts[ghost.type].color : '#1b2431';
            ctx.fill();
            if (i === sim.loop - 1 && rewindTick === null) {
                ctx.strokeStyle = '#fff';
                ctx.lineWidth = 2;
                ctx.stroke();
            }
        }
        this.text(sim.sector.name, width - 90, -40, 20, '#9fb4c0', 'right');
    }

    /** One bar per ghost, so you can see when each of them will end */
    drawTimeline(sim, rewindTick) {
        const { ctx } = this;
        const { width, height } = GHOST_RULES;
        const tick = rewindTick === null ? sim.tick : rewindTick;
        const rowHeight = Math.min(8, 32 / Math.max(1, sim.ghosts.length));
        sim.ghosts.forEach((ghost, i) => {
            const y = height + 6 + i * rowHeight;
            ctx.fillStyle = '#121a24';
            ctx.fillRect(0, y, width, rowHeight - 2);
            ctx.fillStyle = GHOST_RULES.ghosts[ghost.type].color;
            ctx.globalAlpha = tick > ghost.frames.length ? 0.3 : 0.8;
            ctx.fillRect(0, y, width * Math.min(1, ghost.frames.length / sim.loopLength), rowHeight - 2);
            ctx.globalAlpha = 1;
        });
        if (sim.ghosts.length) {
            ctx.fillStyle = '#fff';
            ctx.fillRect(width * tick / sim.loopLength - 1, height + 3, 3, sim.ghosts.length * rowHeight + 4);
        }
    }

    drawCrosshair(x, y) {
        const { ctx } = this;
        ctx.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 2;
        this.circle(x, y, 9);
        ctx.stroke();
        ctx.fillStyle = '#fff';
        ctx.fillRect(x - 1, y - 1, 2, 2);
    }
}
