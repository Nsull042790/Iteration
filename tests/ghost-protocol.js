/**
 * GHOST PROTOCOL and AXIOM ARCADE - Tests
 * First the rules, without a browser. Then the menus, controls and saving in
 * headless Chromium.
 *
 * Run from the repository root:  node tests/ghost-protocol.js [part of a test name]
 * Needs Playwright with Chromium, like tests/smoke.js.
 */
const fs = require('fs');
const http = require('http');
const path = require('path');
const { chromium } = require('playwright');
const { GhostSim, GHOST_RULES } = require('../ghost-protocol/src/sim.js');
const SECTORS = require('../ghost-protocol/src/sectors.js');
const { playSector } = require('./ghost-bot.js');

const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const IDLE = { moveX: 0, moveY: 0, aim: null, fire: false, dash: false, rewind: false };

/** A sector with only what a test asks for */
function makeSim(parts = {}) {
    return new GhostSim({
        name: 'TEST', idea: '', loops: 5, par: 1, start: [640, 360],
        walls: [], pits: [], plates: [], spawns: [], nodes: [{ x: 60, y: 60, hp: 999 }], ...parts
    });
}

function run(sim, ticks, input = {}) {
    for (let i = 0; i < ticks && sim.state === 'running'; i++) {
        sim.step({ ...IDLE, ...(typeof input === 'function' ? input(i) : input) });
    }
    return sim;
}

function endLoopBy(cause) {
    const parts = {
        time: {},
        rewind: {},
        fall: { pits: [[760, 300, 200, 200]] },
        enemy: { spawns: [[0.1, 'drone', 640, 200], [1.5, 'drone', 640, 200], [3, 'drone', 640, 200], [4.5, 'drone', 640, 200]] },
        boss: { nodes: [], boss: { x: 640, y: 360, hp: 999 } }
    }[cause];
    const sim = makeSim(parts);
    return run(sim, 1300, i => ({ moveX: cause === 'fall' ? 1 : 0, rewind: cause === 'rewind' && i === 200 }));
}

const ruleTests = {
    'every way to end a loop leaves the right ghost'() {
        const expected = { time: 'phantom', rewind: 'echo', fall: 'spirit', enemy: 'echo', boss: 'shade' };
        for (const [cause, type] of Object.entries(expected)) {
            const sim = endLoopBy(cause);
            if (sim.state !== 'looped' || sim.endCause !== cause || sim.ghosts[0].type !== type) {
                return `${cause}: ${sim.state} ${sim.endCause} ${sim.ghosts[0] && sim.ghosts[0].type}`;
            }
        }
        return true;
    },

    'a ghost repeats the loop exactly, and its shots do damage'() {
        const sim = makeSim({ nodes: [{ x: 640, y: 160, hp: 999 }] });
        run(sim, 300, i => ({ moveX: Math.sin(i / 20), aim: -Math.PI / 2, fire: true, rewind: i === 250 }));
        const first = sim.recording.map(f => f.slice());
        sim.startLoop();
        for (let i = 0; i < first.length; i++) {
            run(sim, 1, { moveY: 1 });
            const ghost = sim.actors[1];
            if (ghost.x !== first[i][0] || ghost.y !== first[i][1]) return `drifted at tick ${i}`;
        }
        return sim.nodes[0].hp < 999 || 'no damage';
    },

    'the same inputs always give the same loop'() {
        const play = () => {
            const sim = new GhostSim(SECTORS[3]);
            for (let loop = 0; loop < 3; loop++) {
                run(sim, 1500, i => ({ moveX: Math.cos(i / 40 + loop), moveY: Math.sin(i / 30), aim: i / 25, fire: true, dash: i % 80 === 0 }));
                if (sim.state === 'looped') sim.startLoop();
            }
            return JSON.stringify([sim.ghosts, sim.enemies, sim.nodes]);
        };
        return play() === play();
    },

    'echo: explodes where it fell'() {
        const sim = makeSim({ nodes: [{ x: 700, y: 360, hp: 50 }] });
        run(sim, 100, i => ({ rewind: i === 90 }));
        sim.startLoop();
        run(sim, 120, { moveX: -1 });
        return sim.nodes[0].hp === 50 - GHOST_RULES.ghosts.echo.blastDamage || `hp ${sim.nodes[0].hp}`;
    },

    'shade: hunts the guardian after it falls'() {
        const sim = endLoopBy('boss');
        const ticks = sim.recording.length;
        sim.startLoop();
        run(sim, ticks + 120, { moveY: 1 });
        return sim.boss.hp === 999 - GHOST_RULES.ghosts.shade.damage || `hp ${sim.boss.hp}`;
    },

    'spirit: leaves a repair you can reach'() {
        const sim = endLoopBy('fall');
        sim.startLoop();
        run(sim, 60);
        const [drop] = sim.pickups;
        if (!drop || sim.inPit(drop.x, drop.y)) return JSON.stringify(sim.pickups);
        sim.player.health = 1;
        run(sim, 60, () => ({ moveX: sim.player.x < drop.x - 5 ? 1 : 0 }));
        return sim.player.health === 3 || `health ${sim.player.health}`;
    },

    'phantom: adds two seconds to later loops'() {
        const sim = endLoopBy('time');
        return sim.loopLength === 22 * 60 || sim.loopLength;
    },

    'a ghost can hold a pad open'() {
        const sim = makeSim({
            start: [200, 360], plates: [{ x: 200, y: 360 }], nodes: [{ x: 700, y: 360, hp: 5, plate: 0 }]
        });
        run(sim, 400, i => ({ rewind: i === 390 }));
        sim.startLoop();
        run(sim, 60, { moveX: 1, aim: 0 });
        const openWithGhost = !sim.nodes[0].shielded;
        run(sim, 150, { moveX: sim.player.x < 450 ? 1 : 0, aim: 0, fire: true });
        return openWithGhost && sim.state === 'cleared' || JSON.stringify({ openWithGhost, state: sim.state });
    },

    'linked nodes reboot unless both fall together'() {
        const nodes = [{ x: 640, y: 200, hp: 3, link: 'A' }, { x: 1200, y: 660, hp: 3, link: 'A' }];
        const sim = makeSim({ nodes });
        run(sim, 60, { aim: -Math.PI / 2, fire: true });
        const fell = !sim.nodes[0].alive;
        run(sim, GHOST_RULES.linkTicks);
        const rebooted = sim.nodes[0].alive && sim.nodes[0].hp === 3;
        run(sim, 60, { aim: -Math.PI / 2, fire: true });
        sim.damageNode(sim.nodes[1], 3);
        run(sim, 1);
        return fell && rebooted && sim.state === 'cleared' || JSON.stringify({ fell, rebooted, state: sim.state });
    },

    'dashing crosses a pit, walking does not'() {
        const pits = [[680, 300, 90, 120]];
        const walk = run(makeSim({ pits }), 60, { moveX: 1 });
        const dash = run(makeSim({ pits }), 60, i => ({ moveX: i < 14 ? 1 : 0, dash: i === 4 }));
        return walk.endCause === 'fall' && dash.state === 'running' && dash.player.x > 770 ||
            JSON.stringify([walk.endCause, dash.state, dash.player.x]);
    },

    'running out of loops purges the ghosts'() {
        const sim = makeSim({ loops: 2 });
        run(sim, 1300);
        sim.startLoop();
        run(sim, 1500);
        return sim.state === 'purged' || sim.state;
    },

    'sectors: nothing starts inside a wall or pit'() {
        for (const sector of SECTORS) {
            const sim = new GhostSim(sector);
            const places = [sector.start, ...sector.nodes.map(n => [n.x, n.y]), ...sector.plates.map(p => [p.x, p.y]),
                ...sector.spawns.map(s => [s[2], s[3]])];
            for (const [x, y] of places) {
                if (sim.inWall(x, y)) return `${sector.name}: ${x},${y} is in a wall`;
            }
            for (const [x, y] of places.slice(0, 1 + sector.nodes.length + sector.plates.length)) {
                if (sim.inPit(x, y)) return `${sector.name}: ${x},${y} is in a pit`;
            }
        }
        return true;
    },

    'sectors: one life is never enough'() {
        const best = GHOST_RULES.loopTicks / GHOST_RULES.player.fireInterval * GHOST_RULES.shot.damage;
        for (const sector of SECTORS) {
            const total = sector.nodes.reduce((sum, n) => sum + n.hp, sector.boss ? sector.boss.hp : 0);
            const needsPad = sector.nodes.some(n => n.plate !== undefined);
            if (total <= best && !needsPad) return `${sector.name}: ${total} health, one life can do ${best}`;
        }
        return true;
    },

    'sectors: the bot clears every one with loops to spare'() {
        for (const sector of SECTORS) {
            for (let seed = 1; seed <= 4; seed++) {
                const sim = playSector(sector, { seed });
                if (sim.state !== 'cleared' || sim.loop < 2 || sim.loop >= sector.loops) {
                    return `${sector.name} seed ${seed}: ${sim.state} on loop ${sim.loop} of ${sector.loops}`;
                }
            }
        }
        return true;
    }
};

// ---- In the browser ----

const state = page => page.evaluate(() => ({
    mode: ghostGame.mode, tick: ghostGame.sim.tick, x: ghostGame.sim.player.x, y: ghostGame.sim.player.y,
    aim: ghostGame.sim.player.aim, shots: ghostGame.sim.shots.length, ghosts: ghostGame.sim.ghosts.length, loop: ghostGame.sim.loop
}));

const browserTests = {
    async 'arcade: Enter starts ITERATION, and its title can return to the arcade'({ page, base }) {
        await page.goto(base);
        await page.waitForFunction(() => window.game && document.getElementById('loading-screen').classList.contains('hidden'));
        await page.waitForTimeout(100);
        await page.keyboard.press('KeyX');
        if (await page.evaluate(() => game.state === 'title')) return 'a key leaked through the menu';
        await page.keyboard.press('Enter');
        await page.waitForFunction(() => game.state === 'title');
        await page.waitForTimeout(500);
        await page.click('#arcade-btn');
        await page.waitForTimeout(500);
        await page.keyboard.press('Enter');
        await page.waitForTimeout(500);
        // Closing the menu must not also press the button behind it
        const after = await page.evaluate(() => [game.state, document.getElementById('arcade-screen').classList.contains('hidden')]);
        return after[0] === 'title' && after[1] || JSON.stringify(after);
    },

    async 'arcade: choosing ITERATION while it is still loading works'({ browser, base, watch }) {
        const page = watch(await browser.newPage());
        // The first moment a player could press a key: loading bar still up
        await page.addInitScript(() => document.addEventListener('DOMContentLoaded', () => {
            window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Enter' }));
        }));
        await page.goto(base);
        await page.waitForFunction(() => document.getElementById('loading-screen').classList.contains('hidden'));
        await page.click('#splash-enter-btn');
        const started = await page.evaluate(() => game.state === 'title');
        await page.close();
        return started;
    },

    async 'arcade: ?play=iteration skips the menu'({ page, base }) {
        await page.goto(`${base}?play=iteration`);
        await page.waitForFunction(() => window.game);
        return page.evaluate(() => document.getElementById('arcade-screen').classList.contains('hidden'));
    },

    async 'arcade: right arrow and Enter opens Ghost Protocol, and its link comes back'({ page, base }) {
        await page.goto(base);
        await page.waitForFunction(() => window.game && document.getElementById('loading-screen').classList.contains('hidden'));
        await page.waitForTimeout(100);
        await page.keyboard.press('ArrowRight');
        await Promise.all([page.waitForURL(/ghost-protocol/), page.keyboard.press('Enter')]);
        await page.waitForFunction(() => window.ghostGame);
        await Promise.all([page.waitForURL(/from=ghost-protocol/), page.click('a.button')]);
        await page.waitForFunction(() => document.activeElement && document.activeElement.dataset.game === 'ghost-protocol', null, { timeout: 5000 });
        return true;
    },

    async 'arcade: saved ITERATION progress is untouched'({ page, base }) {
        await page.goto(`${base}?play=iteration`);
        const keys = { iteration_meta: '{"dataCores":777}', iteration_run_count: '12', iteration_legacy: '2' };
        await page.evaluate(k => Object.entries(k).forEach(([key, value]) => localStorage.setItem(key, value)), keys);
        await page.goto(`${base}ghost-protocol/index.html`);
        await page.click('#play-btn');
        await page.waitForTimeout(300);
        await page.goto(base);
        await page.waitForFunction(() => window.game);
        const now = await page.evaluate(names => names.map(n => localStorage.getItem(n)), Object.keys(keys));
        await page.evaluate(names => names.forEach(n => localStorage.removeItem(n)), Object.keys(keys));
        return JSON.stringify(now) === JSON.stringify(Object.values(keys)) || JSON.stringify(now);
    },

    async 'ghost: keyboard and mouse move, aim, fire, dash and rewind'({ page, base }) {
        await page.goto(`${base}ghost-protocol/index.html`);
        await page.keyboard.press('Enter');
        await page.waitForFunction(() => ghostGame.mode === 'playing');
        const start = await state(page);
        await page.mouse.move(1200, 360);
        await page.mouse.down();
        await page.keyboard.down('KeyW');
        await page.waitForTimeout(400);
        const moving = await state(page);
        await page.keyboard.up('KeyW');
        await page.mouse.up();
        await page.keyboard.press('Space');
        await page.waitForFunction(() => ghostGame.sim.player.dashCooldown > 0, null, { timeout: 2000 });
        await page.waitForFunction(() => ghostGame.sim.tick > 70);
        await page.keyboard.press('KeyR');
        await page.waitForFunction(() => ghostGame.sim.loop === 2 && ghostGame.mode === 'playing', null, { timeout: 6000 });
        const next = await state(page);
        return moving.y < start.y - 20 && moving.shots > 0 && Math.abs(moving.aim) < 0.7 && next.ghosts === 1 ||
            JSON.stringify({ start, moving, next });
    },

    async 'ghost: pause stops the clock and resume continues it'({ page, base }) {
        await page.goto(`${base}ghost-protocol/index.html`);
        await page.click('#play-btn');
        await page.waitForTimeout(300);
        await page.keyboard.press('Escape');
        const paused = await state(page);
        await page.waitForTimeout(300);
        const still = await state(page);
        await page.keyboard.press('Enter');
        await page.waitForTimeout(300);
        const resumed = await state(page);
        return paused.mode === 'paused' && still.tick === paused.tick && resumed.tick > still.tick ||
            JSON.stringify({ paused, still, resumed });
    },

    async 'ghost: a controller can start, move, fire and dash'({ page, base }) {
        await page.goto(`${base}ghost-protocol/index.html`);
        await page.evaluate(() => {
            window.pad = { connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false })) };
            navigator.getGamepads = () => [window.pad];
        });
        await page.waitForTimeout(100);
        await page.evaluate(() => { pad.buttons[0].pressed = true; });
        await page.waitForFunction(() => ghostGame.mode === 'playing', null, { timeout: 2000 });
        const start = await state(page);
        await page.evaluate(() => { pad.buttons[0].pressed = false; pad.axes = [1, 0, 0, -1]; });
        await page.waitForTimeout(400);
        const now = await state(page);
        await page.evaluate(() => { pad.buttons[5].pressed = true; });
        await page.waitForFunction(() => ghostGame.sim.player.dashCooldown > 0, null, { timeout: 2000 });
        return now.x > start.x + 20 && now.shots > 0 || JSON.stringify({ start, now });
    },

    async 'ghost: clearing a sector saves the score and unlocks the next'({ page, base }) {
        await page.goto(`${base}ghost-protocol/index.html`);
        await page.click('#play-btn');
        await page.evaluate(() => ghostGame.sim.nodes.forEach(n => ghostGame.sim.damageNode(n, 999)));
        await page.waitForSelector('#dialog:not(.hidden)');
        await page.reload();
        const saved = await page.evaluate(() => [ghostGame.save.unlocked, ghostGame.save.best[0].rank, ghostGame.totalScore > 1000]);
        const open = await page.locator('#sectors button:not([disabled])').count();
        return JSON.stringify([...saved, open]) === '[1,"S",true,2]' || JSON.stringify([saved, open]);
    },

    async 'ghost: a damaged save does not break the menu'({ page, base }) {
        await page.goto(`${base}ghost-protocol/index.html`);
        for (const bad of ['{', 'null', '[]', '{"unlocked":99,"best":{"0":{"score":"x"}}}', '{"best":7}']) {
            await page.evaluate(v => localStorage.setItem('iteration_ghost_protocol', v), bad);
            await page.reload();
            if (!await page.evaluate(() => window.ghostGame && ghostGame.mode === 'menu')) return bad;
            await page.goto(`${base}?from=ghost-protocol`);
            if (await page.locator('.cabinet').count() !== 2) return `arcade: ${bad}`;
            await page.goto(`${base}ghost-protocol/index.html`);
        }
        await page.evaluate(() => localStorage.clear());
        return true;
    }
};

async function touchTest(browser, base, watch) {
    const context = await browser.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });
    const page = watch(await context.newPage());
    await page.goto(`${base}ghost-protocol/index.html`);
    await page.tap('#play-btn');
    const start = await state(page);
    const client = await context.newCDPSession(page);
    const touch = (type, points) => client.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([id, x, y]) => ({ id, x, y })) });
    await touch('touchStart', [[1, 200, 250]]);
    await touch('touchStart', [[1, 200, 250], [2, 650, 250]]);
    await touch('touchMove', [[1, 250, 250], [2, 650, 200]]);
    await page.waitForTimeout(400);
    const now = await state(page);
    await touch('touchEnd', []);
    await page.tap('#touch-dash');
    await page.waitForFunction(() => ghostGame.sim.player.dashCooldown > 0, null, { timeout: 2000 });
    const sticks = await page.evaluate(() => Object.keys(ghostGame.input.sticks).length);
    await context.close();
    return now.x > start.x + 20 && now.shots > 0 && sticks === 0 || JSON.stringify({ start, now, sticks });
}

(async () => {
    let failed = 0;
    const report = (name, result) => {
        if (result !== true) failed++;
        console.log(`${result === true ? 'PASS' : 'FAIL'}  ${name}${result === true ? '' : `: ${result}`}`);
    };
    const only = process.argv[2] || '';
    const attempt = async (name, test) => {
        if (!name.includes(only)) return;
        try {
            report(name, await test());
        } catch (e) {
            report(name, e.message.split('\n')[0]);
        }
    };
    for (const [name, test] of Object.entries(ruleTests)) await attempt(name, test);

    const server = await new Promise(resolve => {
        const s = http.createServer((req, res) => {
            const file = decodeURIComponent(req.url.split('?')[0]).replace(/\/$/, '/index.html');
            fs.readFile(path.join(ROOT, file), (err, data) => {
                res.writeHead(err ? 404 : 200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
                res.end(data);
            });
        }).listen(0, () => resolve(s));
    });
    const base = `http://localhost:${server.address().port}/`;
    const browser = await chromium.launch({ args: ['--mute-audio'] });
    const errors = [];
    const watch = page => {
        page.on('pageerror', e => errors.push(e.stack));
        page.on('console', m => m.type() === 'error' && errors.push(m.text()));
        return page;
    };
    const page = watch(await browser.newPage({ viewport: { width: 1280, height: 720 } }));
    for (const [name, test] of Object.entries(browserTests)) await attempt(name, () => test({ page, base, browser, watch }));
    await attempt('ghost: two thumbs move and fire on a phone', () => touchTest(browser, base, watch));
    report('no console errors', errors.length === 0 || errors.slice(0, 5).join('\n'));

    await browser.close();
    server.close();
    process.exit(failed ? 1 : 0);
})();
