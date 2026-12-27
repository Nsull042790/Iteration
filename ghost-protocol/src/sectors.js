/**
 * GHOST PROTOCOL - Sectors
 * Every sector plays out the same way each loop, so a plan made on one loop
 * still works on the next. Positions are in arena units (1280 x 720).
 *
 * Balance rule (checked by tests/ghost-protocol.js): the shields and health
 * in a sector must be more than one life can destroy, so ghosts are needed.
 *
 *   loops   how many tries before AXIOM purges your ghosts
 *   par     loops used for an S rank
 *   nodes   targets to destroy. plate: index of the pad that opens its shield.
 *           link: nodes sharing a letter must fall within 3 seconds
 *   spawns  [seconds into the loop, enemy type, x, y]
 */
const GHOST_SECTORS = [
    {
        name: 'BOOT SEQUENCE',
        idea: 'Destroy all 3 nodes in one loop. Alone, you do not have time.',
        loops: 5, par: 2,
        start: [640, 380],
        walls: [[400, 330, 60, 60], [820, 330, 60, 60]],
        pits: [],
        nodes: [
            { x: 170, y: 160, hp: 64 },
            { x: 1110, y: 160, hp: 64 },
            { x: 640, y: 610, hp: 64 }
        ],
        plates: [],
        spawns: [
            [3, 'drone', 640, 60], [6, 'drone', 60, 640], [6.5, 'drone', 1220, 640],
            [10, 'drone', 60, 60], [10.5, 'drone', 1220, 60],
            [14, 'drone', 640, 60], [14.5, 'drone', 60, 360], [15, 'drone', 1220, 360]
        ]
    },
    {
        name: 'HANDSHAKE',
        idea: 'Someone must stand on the pad to open the shield. Someone else must shoot.',
        loops: 5, par: 2,
        start: [300, 360],
        walls: [[600, 200, 50, 320], [900, 60, 40, 170]],
        pits: [[250, 90, 220, 90]],
        nodes: [
            { x: 1130, y: 150, hp: 74, plate: 0 },
            { x: 1130, y: 600, hp: 46 }
        ],
        plates: [{ x: 150, y: 600 }],
        spawns: [
            [1, 'sentry', 780, 360],
            [5, 'drone', 60, 60], [8, 'drone', 1220, 360], [9, 'drone', 60, 360],
            [13, 'drone', 640, 60], [13.5, 'drone', 640, 660], [16, 'drone', 60, 60]
        ]
    },
    {
        name: 'SYNC LOCK',
        idea: 'Linked nodes reboot unless both fall within 3 seconds. Be in two places at once.',
        loops: 6, par: 2,
        start: [640, 600],
        walls: [[290, 270, 40, 180], [950, 270, 40, 180]],
        pits: [[580, 40, 120, 190], [580, 330, 120, 160]],
        nodes: [
            { x: 170, y: 360, hp: 88, link: 'A' },
            { x: 1110, y: 360, hp: 88, link: 'A' }
        ],
        plates: [],
        spawns: [
            [2, 'charger', 640, 280],
            [5, 'drone', 60, 60], [5.5, 'drone', 1220, 60],
            [9, 'sentry', 430, 120], [9, 'sentry', 850, 120],
            [12, 'drone', 60, 660], [12.5, 'drone', 1220, 660],
            [15, 'charger', 640, 280]
        ]
    },
    {
        name: 'CROSSFIRE',
        idea: 'A pad, a shield and a linked pair. Give every past self a job.',
        loops: 7, par: 3,
        start: [640, 380],
        walls: [[430, 160, 40, 170], [810, 160, 40, 170], [560, 500, 160, 36]],
        pits: [[60, 330, 150, 80], [1070, 330, 150, 80]],
        nodes: [
            { x: 640, y: 120, hp: 90, plate: 0 },
            { x: 160, y: 150, hp: 62, link: 'A' },
            { x: 1120, y: 150, hp: 62, link: 'A' }
        ],
        plates: [{ x: 640, y: 630 }],
        spawns: [
            [1, 'sentry', 300, 420], [1, 'sentry', 980, 420],
            [4, 'drone', 60, 660], [4.5, 'drone', 1220, 660],
            [7, 'charger', 60, 480], [9, 'charger', 1220, 480],
            [11, 'drone', 640, 260], [13, 'drone', 60, 60], [13.5, 'drone', 1220, 60],
            [16, 'charger', 640, 300]
        ]
    },
    {
        name: 'SENTINEL PRIME',
        idea: 'A guardian built to beat one operative. Bring a squad.',
        loops: 8, par: 4,
        start: [640, 640],
        walls: [[300, 180, 50, 50], [930, 180, 50, 50], [300, 490, 50, 50], [930, 490, 50, 50]],
        pits: [[60, 320, 120, 80], [1100, 320, 120, 80]],
        nodes: [],
        boss: { x: 640, y: 330, hp: 620 },
        plates: [],
        spawns: [
            [5, 'drone', 60, 60], [5.5, 'drone', 1220, 60],
            [10, 'drone', 60, 660], [10.5, 'drone', 1220, 660],
            [15, 'charger', 60, 60], [15.5, 'charger', 1220, 60]
        ]
    }
];

if (typeof module !== 'undefined') module.exports = GHOST_SECTORS;
