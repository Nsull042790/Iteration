/**
 * GHOST PROTOCOL - Test bot
 * Plays a sector the way a careful but not brilliant person would: pick a job
 * for this loop, walk there, dodge what is about to hit, shoot what is in view.
 * It aims with a small error and only sees dangers 24 ticks (0.4 s) ahead.
 */
const { GhostSim, GHOST_RULES } = require('../ghost-protocol/src/sim.js');

const CELL = 20;
const COLS = GHOST_RULES.width / CELL;
const ROWS = GHOST_RULES.height / CELL;
const RANGE = GHOST_RULES.shot.speed * GHOST_RULES.shot.life * 0.8;

function blockedCells(sim) {
    const blocked = [];
    for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < COLS; c++) {
            const x = c * CELL + CELL / 2;
            const y = r * CELL + CELL / 2;
            blocked.push([[0, 0], [14, 0], [-14, 0], [0, 14], [0, -14]]
                .some(([dx, dy]) => sim.inWall(x + dx, y + dy) || sim.inPit(x + dx, y + dy)));
        }
    }
    return blocked;
}

/** Walking distance from every cell to a point */
function distanceField(blocked, x, y) {
    const field = new Array(COLS * ROWS).fill(Infinity);
    const start = Math.floor(y / CELL) * COLS + Math.floor(x / CELL);
    field[start] = 0;
    const queue = [start];
    for (let i = 0; i < queue.length; i++) {
        const cell = queue[i];
        const c = cell % COLS;
        for (const next of [c > 0 && cell - 1, c < COLS - 1 && cell + 1, cell - COLS, cell + COLS]) {
            if (next === false || next < 0 || next >= field.length || blocked[next] || field[next] < Infinity) continue;
            field[next] = field[cell] + 1;
            queue.push(next);
        }
    }
    return field;
}

function playSector(sector, { seed = 1, maxLoops = sector.loops, aimError = 0.05, log } = {}) {
    let s = seed * 7919 + 13;
    const random = () => (s = s * 16807 % 2147483647) / 2147483647;
    const sim = new GhostSim(sector);
    const blocked = blockedCells(sim);
    const fields = {};
    const fieldTo = (x, y) => fields[[x, y]] || (fields[[x, y]] = distanceField(blocked, x, y));
    const jobs = [...sim.plates.map((_, i) => ({ plate: i })), ...sim.nodes.map((_, i) => ({ node: i }))];
    const lookup = (field, x, y) => {
        const c = Math.floor(x / CELL);
        const r = Math.floor(y / CELL);
        const value = field[r * COLS + c];
        return value === undefined || value === Infinity ? 999 : value;
    };

    for (;;) {
        const job = jobs[(sim.loop - 1) % Math.max(1, jobs.length)] || {};
        let wobble = 0;
        while (sim.state === 'running') {
            const p = sim.player;
            // Target: this loop's node, else the nearest one that can be hurt, else the boss
            const open = sim.nodes.filter(n => n.alive && !n.shielded);
            let target = job.node !== undefined && open.includes(sim.nodes[job.node]) ? sim.nodes[job.node] : null;
            if (!target) target = open.sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))[0];
            if (!target && sim.boss) target = sim.boss;

            const inView = t => Math.hypot(t.x - p.x, t.y - p.y) < RANGE && sim.canSee(p.x, p.y, t.x, t.y);
            const post = job.plate !== undefined ? sim.plates[job.plate] : target;
            const field = post && fieldTo(post.x, post.y);

            // Pick the best of nine moves
            let best = null;
            for (let i = 0; i < 9; i++) {
                const mx = i === 8 ? 0 : Math.cos(i * Math.PI / 4);
                const my = i === 8 ? 0 : Math.sin(i * Math.PI / 4);
                const x = p.x + mx * 26;
                const y = p.y + my * 26;
                let cost = i === 8 ? 0 : 0.3;
                let danger = 0;
                if (sim.inWall(x, y)) cost += 30;
                for (const [dx, dy] of [[0, 0], [8, 0], [-8, 0], [0, 8], [0, -8]]) if (sim.inPit(x + dx, y + dy)) cost += 200;
                if (field) {
                    const away = Math.hypot(post.x - x, post.y - y);
                    if (job.plate !== undefined) cost += lookup(field, x, y) + (away > 20 ? 1 : 0);
                    else if (!inView(target) || away > 330) cost += lookup(field, x, y);
                    else if (away < 170) cost += (170 - away) / 10;
                }
                for (const shot of sim.enemyShots) {
                    for (let t = 2; t <= 24; t += 2) {
                        const px = p.x + mx * 4.2 * t;
                        const py = p.y + my * 4.2 * t;
                        if (Math.hypot(shot.x + shot.vx * t - px, shot.y + shot.vy * t - py) < 24) {
                            danger += 40 - t;
                            break;
                        }
                    }
                }
                for (const slam of sim.slams) if (Math.hypot(slam.x - x, slam.y - y) < GHOST_RULES.boss.slamRadius + 14) danger += 25;
                for (const e of sim.enemies) {
                    const gap = Math.hypot(e.x - x, e.y - y);
                    if (gap < 75) danger += (75 - gap) / 2;
                    if (e.type === 'charger' && e.mode !== 'idle') {
                        const along = (x - e.x) * Math.cos(e.aim) + (y - e.y) * Math.sin(e.aim);
                        const across = Math.abs((y - e.y) * Math.cos(e.aim) - (x - e.x) * Math.sin(e.aim));
                        if (along > 0 && along < 320 && across < 40) danger += 40 - across;
                    }
                }
                cost += danger;
                const landing = [40, 80, 120, 140].some(d => sim.inPit(p.x + mx * d, p.y + my * d));
                if (!best || cost < best.cost) best = { mx, my, cost, dash: danger > 20 && i < 8 && !landing };
            }

            const threat = sim.enemies.filter(inView)
                .sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))[0];
            const threatNear = threat && Math.hypot(threat.x - p.x, threat.y - p.y) < 210;
            const shootAt = threatNear || !target || !inView(target) ? threat : target;
            if (sim.tick % 12 === 0) wobble = (random() - 0.5) * 2 * aimError;
            sim.step({
                moveX: best.mx, moveY: best.my,
                aim: shootAt ? Math.atan2(shootAt.y - p.y, shootAt.x - p.x) + wobble : null,
                fire: !!shootAt, dash: best.dash, rewind: false
            });
            sim.events.length = 0;
        }
        if (log) {
            log(`  loop ${sim.loop}: ${sim.state} (${sim.endCause || 'win'}) at ${(sim.tick / 60).toFixed(1)}s, ` +
                `nodes ${sim.nodes.map(n => n.alive ? n.hp : 'x')}${sim.boss ? ` boss ${sim.boss.hp}` : ''}`);
        }
        if (sim.state !== 'looped' || sim.loop >= maxLoops) return sim;
        sim.startLoop();
    }
}

module.exports = { playSector };

if (require.main === module) {
    // node tests/ghost-bot.js [runs]: how many loops the bot needs per sector
    const sectors = require('../ghost-protocol/src/sectors.js');
    const runs = Number(process.argv[2]) || 20;
    sectors.forEach((sector, i) => {
        const results = [];
        for (let seed = 1; seed <= runs; seed++) results.push(playSector(sector, { seed, log: seed === 1 && process.argv[3] ? console.log : null }));
        const cleared = results.filter(r => r.state === 'cleared');
        const counts = {};
        for (const r of cleared) counts[r.loop] = (counts[r.loop] || 0) + 1;
        console.log(`${i + 1} ${sector.name}: cleared ${cleared.length}/${runs}, loops used`, counts, `par ${sector.par} of ${sector.loops}`);
    });
}
