/**
 * AXIOM ARCADE - Game select
 * Sits in front of ITERATION on the same page, so old links and saved
 * progress keep working. Other games live in their own folders.
 *
 *   ?play=iteration        skip this menu
 *   ?from=ghost-protocol   open it with that cabinet selected
 *
 * To add a game: add an entry to CABINETS with an address and an attract
 * animation (the little demo that plays on an arcade machine nobody is using).
 */
(function () {
    const read = (key, fallback) => {
        try {
            return JSON.parse(localStorage.getItem(key)) || fallback;
        } catch (e) {
            return fallback;
        }
    };

    const CABINETS = [
        {
            id: 'iteration',
            name: 'ITERATION',
            light: '#00f0ff',
            about: 'Side-scrolling combat roguelike. Fight, die, upgrade, and reach the Core.',
            record() {
                const deaths = read('iteration_achievement_counters', {}).deaths;
                return deaths ? `${deaths} iterations so far` : 'PRESS START';
            },
            attract: drawIteration
        },
        {
            id: 'ghost-protocol',
            name: 'GHOST PROTOCOL',
            light: '#ff5cc8',
            about: 'Top-down shooter in 20-second loops. Your past selves fight beside you.',
            address: 'ghost-protocol/index.html',
            record() {
                const { total } = read('iteration_ghost_protocol', {});
                return total ? `Best total ${total}` : 'PRESS START';
            },
            attract: drawGhostProtocol
        }
    ];

    const screen = document.getElementById('arcade-screen');
    const list = document.getElementById('arcade-cabinets');
    const params = new URLSearchParams(location.search);
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let selected = Math.max(0, CABINETS.findIndex(c => c.id === params.get('from')));
    let animation = null;

    const buttons = CABINETS.map((cabinet, i) => {
        const button = document.createElement('button');
        button.className = 'cabinet';
        button.dataset.game = cabinet.id;
        button.style.setProperty('--light', cabinet.light);
        const part = (tag, className, text) => {
            const el = document.createElement(tag);
            el.className = className;
            if (text) el.textContent = text;
            button.append(el);
            return el;
        };
        part('span', 'cabinet-sign', cabinet.name);
        const canvas = part('canvas', '');
        canvas.width = 480;
        canvas.height = 360;
        canvas.setAttribute('aria-hidden', 'true');
        part('span', 'cabinet-about', cabinet.about);
        cabinet.deck = part('span', 'cabinet-deck');
        cabinet.context = canvas.getContext('2d');
        button.addEventListener('focus', () => { selected = i; });
        button.addEventListener('click', () => choose(cabinet));
        list.append(button);
        return button;
    });

    function isOpen() {
        return !screen.classList.contains('hidden');
    }

    function open() {
        for (const cabinet of CABINETS) cabinet.deck.textContent = cabinet.record();
        screen.classList.remove('hidden');
        // Wait for the fade-in to begin: a hidden button cannot take focus
        requestAnimationFrame(() => buttons[selected].focus());
        if (!animation) animation = requestAnimationFrame(animate);
    }

    function close() {
        screen.classList.add('hidden');
        if (document.activeElement) document.activeElement.blur();
        cancelAnimationFrame(animation);
        animation = null;
    }

    function choose(cabinet) {
        if (!isOpen()) return;
        if (cabinet.address) {
            location.href = cabinet.address;
            return;
        }
        close();
        // This click already allows sound, so go straight to the title screen
        // when the splash is ready and waiting
        const loaded = document.getElementById('loading-screen').classList.contains('hidden');
        const splash = document.getElementById('splash-screen');
        if (loaded && !splash.classList.contains('hidden')) document.getElementById('splash-enter-btn').click();
    }

    // Captured first, so the game behind the menu never sees these keys
    window.addEventListener('keydown', e => {
        if (!isOpen()) return;
        e.stopImmediatePropagation();
        const move = { ArrowLeft: -1, KeyA: -1, ArrowRight: 1, KeyD: 1 }[e.code];
        if (move) {
            e.preventDefault();
            selected = (selected + move + CABINETS.length) % CABINETS.length;
            buttons[selected].focus();
        } else if (e.code === 'Enter' || e.code === 'Space') {
            e.preventDefault();
            if (!e.repeat) choose(CABINETS[selected]);
        }
    }, true);

    document.getElementById('arcade-btn').addEventListener('click', open);
    // Coming back with the browser's back button can restore the page as it was left
    window.addEventListener('pageshow', e => {
        if (e.persisted && isOpen()) open();
    });
    if (params.get('play') !== 'iteration') open();

    // ---- Attract animations: 480 x 360, t in seconds ----

    function animate(now) {
        const t = still ? 3 : now / 1000;
        for (const cabinet of CABINETS) cabinet.attract(cabinet.context, t);
        animation = still ? null : requestAnimationFrame(animate);
    }

    function drawIteration(g, t) {
        g.fillStyle = '#071019';
        g.fillRect(0, 0, 480, 360);
        const scroll = t * 90;
        g.fillStyle = '#0d2230';
        for (let i = 0; i < 9; i++) {
            const x = ((i * 70 - scroll * 0.35) % 630 + 630) % 630 - 70;
            const h = 90 + (i * 53) % 120;
            g.fillRect(x, 300 - h, 46, h);
        }
        g.fillStyle = '#00f0ff';
        g.fillRect(0, 300, 480, 4);
        g.fillStyle = '#0c3a48';
        g.fillRect(0, 304, 480, 56);
        g.fillStyle = '#ff6b35';
        for (let i = 0; i < 3; i++) g.fillRect(((i * 210 - scroll) % 630 + 630) % 630 - 120, 215 - (i % 2) * 50, 110, 10);

        // Runner: jump, then cut down a drone as it arrives
        const beat = t % 2.4;
        const jump = beat < 0.9 ? Math.sin(beat / 0.9 * Math.PI) * 90 : 0;
        const y = 300 - 46 - jump;
        const stride = jump ? 6 : Math.sin(t * 16) * 9;
        g.fillStyle = '#eaffff';
        g.fillRect(140, y, 22, 28);
        g.fillRect(144, y - 15, 15, 13);
        g.fillRect(142 + stride, y + 28, 7, 18);
        g.fillRect(153 - stride, y + 28, 7, 18);
        const droneX = 480 - (beat - 0.4) * 200;
        if (beat > 0.4 && beat < 1.75) {
            g.fillStyle = '#ff3b4e';
            g.fillRect(droneX, 258, 26, 20);
        }
        if (beat > 1.6 && beat < 1.9) {
            g.strokeStyle = '#ffffff';
            g.lineWidth = 7;
            g.beginPath();
            g.arc(158, y + 12, 48, -1.2 + (beat - 1.6) * 3, 0.4 + (beat - 1.6) * 4);
            g.stroke();
        }
        if (beat > 1.75) {
            g.fillStyle = '#ff3b4e';
            for (let i = 0; i < 7; i++) {
                const d = (beat - 1.75) * 150;
                g.fillRect(222 + Math.cos(i * 0.9) * d, 266 + Math.sin(i * 0.9) * d, 5, 5);
            }
        }
    }

    function drawGhostProtocol(g, t) {
        g.fillStyle = '#0b0a16';
        g.fillRect(0, 0, 480, 360);
        g.strokeStyle = 'rgba(255, 92, 200, 0.12)';
        g.lineWidth = 1;
        g.beginPath();
        for (let i = 0; i <= 480; i += 40) { g.moveTo(i, 0); g.lineTo(i, 360); g.moveTo(0, i); g.lineTo(480, i); }
        g.stroke();

        // Four loops of two seconds; each one adds the past self from the last
        const loop = Math.floor(t / 2) % 4;
        const at = t % 2;
        const paths = [[60, 300, 130, 90], [420, 310, 360, 110], [70, 60, 150, 250], [410, 50, 330, 270]];
        const colors = ['#00f0ff', '#ffaa33', '#b388ff', '#ffffff'];
        const hit = (loop + 1) / 4 * at / 2;
        g.fillStyle = '#ff3b4e';
        g.beginPath();
        g.arc(240, 180, 34 + Math.sin(t * 9) * 3, 0, Math.PI * 2);
        g.fill();
        g.strokeStyle = '#ffffff';
        g.lineWidth = 6;
        g.beginPath();
        g.arc(240, 180, 50, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (1 - hit));
        g.stroke();
        for (let i = 0; i <= loop; i++) {
            const [x1, y1, x2, y2] = paths[i];
            const x = x1 + (x2 - x1) * at / 2;
            const y = y1 + (y2 - y1) * at / 2;
            const angle = Math.atan2(180 - y, 240 - x);
            const color = i === loop ? '#ffffff' : colors[i];
            g.globalAlpha = i === loop ? 1 : 0.6;
            g.fillStyle = g.strokeStyle = color;
            g.lineWidth = 4;
            for (let s = 0; s < 3; s++) {
                const d = 20 + ((at * 260 + s * 45) % 130);
                g.beginPath();
                g.moveTo(x + Math.cos(angle) * d, y + Math.sin(angle) * d);
                g.lineTo(x + Math.cos(angle) * (d + 12), y + Math.sin(angle) * (d + 12));
                g.stroke();
            }
            g.save();
            g.translate(x, y);
            g.rotate(angle);
            g.beginPath();
            g.moveTo(20, 0);
            g.lineTo(-13, 13);
            g.lineTo(-6, 0);
            g.lineTo(-13, -13);
            g.fill();
            g.restore();
        }
        g.globalAlpha = 1;
        g.fillStyle = '#ffffff';
        g.fillRect(140, 18, 200 * (1 - at / 2), 6);
    }
})();
