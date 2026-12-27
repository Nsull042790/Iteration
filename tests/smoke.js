/**
 * ITERATION - Smoke tests
 * Plays the real game in headless Chromium and checks the rules that are
 * easy to break by accident.
 *
 * Run from the repository root:  node tests/smoke.js
 * Needs Playwright with Chromium (npm install playwright, outside this repo
 * or without saving, since the game itself has no dependencies).
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };

function serve() {
    return new Promise(resolve => {
        const server = http.createServer((req, res) => {
            const file = decodeURIComponent(req.url.split('?')[0]).replace(/\/$/, '/index.html');
            fs.readFile(path.join(ROOT, file), (err, data) => {
                if (err) {
                    res.writeHead(404);
                    return res.end();
                }
                res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
                res.end(data);
            });
        }).listen(0, () => resolve(server));
    });
}

/**
 * Runs inside the page: takes over the clock so tests step frame by frame
 */
function installHelpers() {
    game.loop = () => {};
    window.step = (frames = 1) => {
        for (let i = 0; i < frames; i++) game.update(1000 / 60);
    };
    window.hold = (code, frames) => {
        game.input.keys[code] = true;
        step(frames);
        game.input.keys[code] = false;
    };
    window.newRun = (characterId = 'echo') => {
        document.querySelectorAll('.screen').forEach(s => s.classList.add('hidden'));
        localStorage.setItem('iteration_skip_controls', 'true');
        if (game.state !== 'title') game.returnToMainMenu();
        document.getElementById('title-screen').classList.add('hidden');
        game.state = 'character_select';
        game.selectCharacter(characterId);
        if (game.state !== 'playing') throw new Error(`${characterId}: run did not start (${game.state})`);
    };
    // An empty room with only the platforms a test asks for
    window.emptyRoom = (platforms = []) => {
        const room = game.currentRoom;
        room.platforms = room.platforms.filter(p => p.x < 0 || p.x >= room.width || (p.y === room.floorY));
        for (const [x, y, w, h, options] of platforms) room.createPlatform(x, y, w, h, options);
        game.enemies = [];
        game.interactables = [];
        game.bossSpawned = true;
        Object.assign(game.player, { x: 600, y: room.floorY - 48, velocityX: 0, velocityY: 0 });
        step(5);
    };
}

const tests = {
    'every character plays 10 seconds without errors'() {
        for (const { id } of game.characterSystem.characters) {
            newRun(id);
            for (let t = 0; t < 600 && game.state === 'playing'; t++) {
                const keys = game.input.keys;
                keys.KeyD = t % 240 < 120;
                keys.KeyA = !keys.KeyD;
                keys.Space = t % 50 < 15;
                keys.ArrowRight = t % 20 < 3;
                keys.ShiftLeft = t % 90 === 0;
                step();
            }
            game.input.keys = {};
            if (!Number.isFinite(game.player.x + game.player.health + game.cycles.cycles)) return `${id}: NaN`;
        }
        return true;
    },

    'every platform can be reached by jumping'() {
        for (let level = 1; level <= 12; level++) {
            for (let i = 0; i < 100; i++) {
                const stranded = findUnreachablePlatforms(generateRandomRoom(level, Math.floor((level - 1) / 3)));
                if (stranded.length) return `level ${level}: ${stranded.length} stranded`;
            }
        }
        return true;
    },

    'thin platforms: jump up through, stand on, drop down with S'() {
        newRun();
        emptyRoom([[500, 560, 250, 20, { oneWay: true }]]);
        hold('Space', 25);
        step(40);
        const stoodOn = Math.abs(game.player.y + 48 - 560) <= 1 && game.player.isGrounded;
        hold('KeyS', 3);
        step(40);
        const dropped = Math.abs(game.player.y + 48 - game.currentRoom.floorY) <= 1;
        return stoodOn && dropped || JSON.stringify({ stoodOn, dropped, y: game.player.y });
    },

    'moving platforms carry the player'() {
        newRun();
        emptyRoom([[550, 560, 160, 20, { oneWay: true, moving: true, moveEndX: 850, moveEndY: 560, moveSpeed: 1.5 }]]);
        const platform = game.currentRoom.platforms.find(p => p.moving);
        Object.assign(game.player, { x: platform.x + 60, y: 510, velocityX: 0, velocityY: 0 });
        step(10);
        const offset = game.player.x - platform.x;
        const start = platform.x;
        step(60);
        const moved = Math.abs(platform.x - start) > 20;
        return moved && Math.abs(game.player.x - platform.x - offset) < 2 ||
            JSON.stringify({ moved, offset, now: game.player.x - platform.x });
    },

    'electrified strips hurt but do not block'() {
        newRun();
        emptyRoom([[680, 682, 120, 10, { deadly: true }]]);
        const strip = game.currentRoom.getHazards()[0];
        strip.y = game.currentRoom.floorY - 6;
        const health = game.player.health;
        hold('KeyD', 90);
        return game.player.health < health && game.player.x > 800 ||
            JSON.stringify({ health: game.player.health, x: game.player.x });
    },

    'speed does not grow from one run to the next'() {
        newRun();
        const first = game.player.speed;
        for (let i = 0; i < 3; i++) newRun();
        return game.player.speed === first || `${first} became ${game.player.speed}`;
    },

    'cycles: purchases need the full price, actions stop at zero'() {
        newRun();
        game.cycles.cycles = 50;
        const bought = game.cycles.spend(100, 'purchase');
        return !bought && game.cycles.cycles === 50 || `bought=${bought}, left ${game.cycles.cycles}`;
    },

    'a tap shorter than one frame still counts'() {
        newRun();
        emptyRoom();
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ShiftLeft' }));
        window.dispatchEvent(new KeyboardEvent('keyup', { code: 'ShiftLeft' }));
        step(1);
        return game.player.isDashing;
    },

    'one swing hits an enemy once and rewards the kill once'() {
        newRun();
        emptyRoom();
        const enemy = new Enemy(640, game.player.y, 'drone');
        enemy.health = 1;
        game.enemies.push(enemy);
        const kills = game.totalKills;
        game.player.facingRight = true;
        hold('ArrowRight', 2);
        step(40);
        return game.totalKills === kills + 1 || `${game.totalKills - kills} kills`;
    },

    'Boss Rush runs through all five guardians'() {
        newRun();
        game.returnToMainMenu();
        game.bossRushPending = true;
        document.getElementById('title-screen').classList.add('hidden');
        game.state = 'character_select';
        game.selectCharacter('echo');
        game.godMode = true;
        const seen = [];
        for (let t = 0; t < 3000 && game.state === 'playing'; t++) {
            step();
            if (game.boss && game.boss.active && !game.boss.isEntering) {
                seen.push(game.boss.name);
                game.boss.die();
            }
        }
        game.godMode = false;
        return seen.length === 5 && game.state === 'title' || JSON.stringify({ seen, state: game.state });
    }
};

(async () => {
    const server = await serve();
    const browser = await chromium.launch({ args: ['--mute-audio'] });
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.stack));
    page.on('console', m => {
        if (m.type() === 'error') errors.push(m.text());
    });

    await page.goto(`http://localhost:${server.address().port}/?play=iteration`);
    await page.waitForFunction(() => window.game);
    await page.waitForTimeout(1500);
    await page.click('#splash-enter-btn');
    await page.waitForFunction(() => game.state === 'title');
    await page.evaluate(installHelpers);

    let failed = 0;
    for (const [name, test] of Object.entries(tests)) {
        let result;
        try {
            result = await page.evaluate(`(${test.toString().replace(/^'.*?'\(/, 'function (')})()`);
        } catch (e) {
            result = e.message.split('\n')[0];
        }
        const ok = result === true;
        if (!ok) failed++;
        console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `: ${result}`}`);
    }

    const clean = errors.length === 0;
    if (!clean) failed++;
    console.log(`${clean ? 'PASS' : 'FAIL'}  no console errors`, clean ? '' : errors.slice(0, 5));

    await browser.close();
    server.close();
    process.exit(failed ? 1 : 0);
})();
