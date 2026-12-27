/**
 * ITERATION - Operative Passives
 *
 * Every operative's card promises a unique passive. This is the one place
 * that makes those promises true. Game code asks questions here
 * ("how much does moving cost?") instead of checking operative names.
 */

class PassiveSystem {
    constructor(game) {
        this.game = game;
        this.legacy = this.loadLegacy();
        this.reset();
    }

    reset() {
        this.extraPassives = [];   // ITERATION-0 borrows other operatives' passives
        this.firstHitReady = true; // PHANTOM: first hit in each room crits
        this.lastAttackKind = null;
        this.repeatCount = 0;
    }

    /** Pool ITERATION-0 draws from: passives that work in every room */
    static get BORROWABLE() {
        return ['momentum', 'fortified', 'backstab', 'overcharge', 'bloodRage', 'optimized'];
    }

    static get LABELS() {
        return {
            momentum: 'MOMENTUM',
            fortified: 'FORTIFIED',
            backstab: 'BACKSTAB PROTOCOL',
            overcharge: 'OVERCHARGE',
            bloodRage: 'BLOOD RAGE',
            optimized: 'OPTIMIZED'
        };
    }

    has(passive) {
        const special = this.game.player && this.game.player.characterSpecial;
        return (!!special && special.passive === passive) || this.extraPassives.includes(passive);
    }

    /* ---------- Lifecycle ---------- */

    onRunStart() {
        this.reset();
        if (this.has('primeDirective')) this.grantRandomPassive();

        // MARTYR: every death since the last win carries forward
        if (this.has('legacy') && this.legacy > 0) {
            const player = this.game.player;
            player.maxHealth += 5 * this.legacy;
            player.health = player.maxHealth;
            this.game.cycles.gain(50 * this.legacy);
            this.game.hud.addMessage(`LEGACY x${this.legacy}`, 'evolution');
        }
    }

    onRoomStart() {
        this.firstHitReady = true;
    }

    onBossKilled() {
        if (this.has('primeDirective')) this.grantRandomPassive();
    }

    onDeath() {
        if (this.has('legacy')) this.saveLegacy(Math.min(5, this.legacy + 1));
    }

    onVictory() {
        if (this.has('legacy')) this.saveLegacy(0);
    }

    grantRandomPassive() {
        if (this.extraPassives.length >= 4) return;
        const pool = PassiveSystem.BORROWABLE.filter(p => !this.extraPassives.includes(p));
        const pick = pool[Utils.randomInt(0, pool.length - 1)];
        this.extraPassives.push(pick);
        this.game.hud.addMessage(`PASSIVE ACQUIRED: ${PassiveSystem.LABELS[pick]}`, 'evolution');
    }

    loadLegacy() {
        try {
            return Math.min(5, parseInt(localStorage.getItem('iteration_legacy'), 10) || 0);
        } catch (e) {
            return 0;
        }
    }

    saveLegacy(stacks) {
        this.legacy = stacks;
        try {
            localStorage.setItem('iteration_legacy', String(stacks));
        } catch (e) {}
    }

    /* ---------- Cycles economy ---------- */

    getActionCostMultiplier() {
        return this.has('optimized') ? 0.8 : 1;
    }

    getMoveCostMultiplier() {
        const player = this.game.player;
        if (this.has('momentum') && player.health > player.maxHealth * 0.5) return 0;
        return this.getActionCostMultiplier();
    }

    getDamagePenaltyMultiplier() {
        return this.has('fortified') ? 0.5 : 1;
    }

    getPickupMultiplier() {
        return this.has('optimized') ? 1.5 : 1;
    }

    /**
     * NEON: called once per swing. Returns the cost multiplier for it.
     */
    onSwing(kind) {
        if (!this.has('stylePoints')) return 1;
        if (kind === this.lastAttackKind) {
            this.repeatCount++;
        } else {
            if (this.lastAttackKind !== null) this.game.cycles.gain(10);
            this.repeatCount = 1;
            this.lastAttackKind = kind;
        }
        return this.repeatCount >= 3 ? 2 : 1;
    }

    /* ---------- Combat ---------- */

    getDamageMultiplier() {
        const player = this.game.player;
        let mult = 1;
        if (this.has('bloodRage')) {
            const missing = Math.max(0, player.maxHealth - player.health);
            mult *= player.health <= 1 ? 1.5 : 1 + Math.min(0.5, Math.floor(missing / 10) * 0.05);
        }
        if (this.has('legacy')) mult *= 1 + 0.05 * this.legacy;
        return mult;
    }

    getXpMultiplier() {
        return this.has('overcharge') ? 2 : 1;
    }

    /** PHANTOM: consumes the guaranteed crit for this room's first hit */
    consumeFirstHitCrit() {
        if (!this.has('backstab') || !this.firstHitReady) return false;
        this.firstHitReady = false;
        return true;
    }

    /** PHANTOM: from behind, or straight out of a dash */
    getTargetMultiplier(target) {
        if (!this.has('backstab')) return 1;
        const player = this.game.player;
        const playerIsRight = player.x + player.width / 2 > target.x + target.width / 2;
        const behind = target.facingRight !== playerIsRight;
        const outOfDash = player.dashCooldown > player.dashCooldownMax - 25;
        return behind || outOfDash ? 3 : 1;
    }

    /** Runs on every hit the player actually takes */
    onPlayerDamaged() {
        if (this.has('overcharge')) this.game.bladeEvolution.loseProgress(0.10);
    }

    /* ---------- Rooms and ghosts ---------- */

    /** PARADOX: rooms remember what you did in them */
    getEnemyCountMultiplier(roomId) {
        if (!this.has('dejaVu')) return 1;
        const stats = this.game.characterSystem.stats;
        if (stats.roomDeaths && stats.roomDeaths[roomId]) return 0.7;
        if (stats.roomClears && stats.roomClears[roomId]) return 1.2;
        return 1;
    }

    /**
     * How fast enemies scale with depth. SAGE slows the simulation's
     * adaptation, AXIOM speeds it up.
     */
    getAdaptationMultiplier() {
        if (this.has('patternRecognition')) return 0.8;
        if (this.has('omniscience')) return 1.25;
        return 1;
    }

    /** Extra warning frames before enemy attacks (SAGE: half a second) */
    getTelegraphBonusFrames() {
        return this.has('patternRecognition') ? 30 : 0;
    }

    /** REVENANT and VOID draw ghosts from every past death, not just this level */
    usesAllGhosts() {
        return this.has('deathEcho') || this.has('consume');
    }
}

if (typeof window !== 'undefined') {
    window.PassiveSystem = PassiveSystem;
}
