/**
 * ITERATION - Enemy Entity
 * Basic enemy that patrols and attacks player
 */

class Enemy extends Entity {
    constructor(x, y, type = 'drone') {
        super(x, y, 36, 36);

        this.type = type;

        // Visual variant (random appearance)
        this.variant = Math.floor(Math.random() * 4); // 0-3 different looks
        this.colorVariant = this.getColorVariant();

        // Stats
        this.health = 50;
        this.maxHealth = 50;
        this.damage = 10;
        this.speed = 1.5;

        // AI State
        this.aiState = 'patrol'; // patrol, chase, attack, hurt
        this.patrolDirection = Math.random() > 0.5 ? 1 : -1;
        this.patrolTimer = 0;
        this.patrolDuration = Utils.randomInt(60, 180);

        // Detection
        this.detectionRange = 200;
        this.attackRange = 50;
        this.target = null;

        // Combat
        this.invincibilityFrames = 0;
        this.hitFlash = 0;
        this.attackCooldown = 0;
        this.hitstunFrames = 0;   // AI is suspended while reeling from a hit
        this.lastSwingId = 0;     // Last player swing that connected
        this.telegraph = 0;       // 0-1 progress of the current attack warning

        // Animation
        this.animFrame = 0;
        this.animTimer = 0;
        this.pulsePhase = Math.random() * Math.PI * 2;

        // Death
        this.deathTimer = 0;
        this.particles = [];

        // Status effects (DoT)
        this.statusEffects = [];

        // Slow effect from cold imbue
        this.slowDuration = 0;
        this.slowMultiplier = 1.0;

        // Random hop/dodge behavior
        this.hopCooldown = Utils.randomInt(60, 180);
        this.hopTimer = 0;

        // Elite modifier (set by game.makeElite): corrupted/volatile/splitter
        this.elite = null;
        this.eliteAura = null;

        // Archetype-specific setup (drone, wasp, arc, aegis)
        this.flying = false;
        this.shieldHealth = 0;
        this.shieldMax = 0;
        this.projectiles = [];
        this.setupArchetype();
    }

    /**
     * Configure stats and behavior per archetype:
     *  - drone: baseline melee patroller
     *  - wasp:  fast flyer that hovers above and dive-bombs
     *  - arc:   ranged sniper that keeps distance and fires plasma bolts
     *  - aegis: slow heavy with an energy shield that must be broken first
     */
    setupArchetype() {
        switch (this.type) {
            case 'wasp':
                this.width = 34;
                this.height = 28;
                this.health = 30;
                this.maxHealth = 30;
                this.damage = 8;
                this.speed = 2.6;
                this.flying = true;
                this.detectionRange = 300;
                this.attackRange = 44;
                this.hoverPhase = Math.random() * Math.PI * 2;
                this.hoverBaseY = this.y;
                this.swoopCooldown = Utils.randomInt(90, 150);
                this.swoopTimer = 0;
                this.isSwooping = false;
                this.swoopTarget = null;
                this.windupFrames = 0;
                break;
            case 'arc':
                this.width = 32;
                this.height = 40;
                this.health = 40;
                this.maxHealth = 40;
                this.damage = 9;
                this.speed = 1.2;
                this.detectionRange = 380;
                this.attackRange = 300; // Fires from range
                this.fireCooldown = Utils.randomInt(60, 120);
                this.fireTimer = 0;
                this.chargeUpFrames = 0; // Telegraph before firing
                break;
            case 'aegis':
                this.width = 44;
                this.height = 44;
                this.health = 70;
                this.maxHealth = 70;
                this.damage = 14;
                this.speed = 0.9;
                this.shieldHealth = 40;
                this.shieldMax = 40;
                this.attackRange = 56;
                break;
        }
    }

    /**
     * Get color variant for this enemy
     */
    getColorVariant() {
        const variants = [
            { main: GAME_CONFIG.COLORS.MAGENTA, core: '#ffffff', accent: '#ff71ce' },
            { main: '#b967ff', core: '#e0b0ff', accent: '#9932cc' },     // Purple
            { main: '#ff6b6b', core: '#ffaaaa', accent: '#cc0000' },     // Red
            { main: '#01cdfe', core: '#ffffff', accent: '#0088aa' },     // Cyan
        ];
        return variants[this.variant];
    }

    /**
     * Update enemy AI and state
     */
    update(deltaTime, player) {
        if (!this.active) return;

        this.target = player;

        // Update invincibility
        if (this.invincibilityFrames > 0) {
            this.invincibilityFrames--;
        }

        // Update hit flash
        if (this.hitFlash > 0) {
            this.hitFlash--;
        }

        // Update attack cooldown
        if (this.attackCooldown > 0) {
            this.attackCooldown--;
        }

        // Update animation
        this.animTimer++;
        if (this.animTimer >= 10) {
            this.animTimer = 0;
            this.animFrame = (this.animFrame + 1) % 4;
        }
        this.pulsePhase += 0.1;

        // AI behavior (hitstun hands control to the knockback)
        if (this.hitstunFrames > 0) {
            this.hitstunFrames--;
            this.velocityY += this.flying ? 0.15 : 0;
        } else {
            this.telegraph = 0;
            this.updateAI(player);
        }

        // Apply friction
        this.applyFriction();

        // Update position
        this.updatePosition();

        // Update particles
        this.updateParticles();

        // Update plasma bolts (arc archetype)
        this.updateProjectiles();

        // Update status effects (DoT)
        this.updateStatusEffects();

        // Update slow effect
        if (this.slowDuration > 0) {
            this.slowDuration--;
            if (this.slowDuration <= 0) {
                this.slowMultiplier = 1.0;
            }
        }
    }

    /**
     * Apply slow effect (Cold imbue)
     */
    applySlow(multiplier, duration) {
        this.slowMultiplier = multiplier;
        this.slowDuration = duration;
    }

    /**
     * Update AI behavior
     */
    updateAI(player) {
        if (!player || !player.active) {
            this.aiState = 'patrol';
            this.patrol();
            return;
        }

        const distToPlayer = Utils.distance(
            this.x + this.width / 2,
            this.y + this.height / 2,
            player.x + player.width / 2,
            player.y + player.height / 2
        );

        // State transitions
        if (distToPlayer < this.attackRange) {
            this.aiState = 'attack';
        } else if (distToPlayer < this.detectionRange) {
            this.aiState = 'chase';
        } else {
            this.aiState = 'patrol';
        }

        // Archetype-specific behavior
        if (this.type === 'wasp') {
            this.updateWasp(player, distToPlayer);
            return;
        }
        if (this.type === 'arc') {
            this.updateArc(player, distToPlayer);
            return;
        }

        // Random hop behavior (makes enemies less predictable).
        // Aegis units are too heavy to hop.
        if (this.type !== 'aegis') {
            this.updateHopBehavior();
        }

        // Execute behavior
        switch (this.aiState) {
            case 'patrol':
                this.patrol();
                break;
            case 'chase':
                this.chase(player);
                break;
            case 'attack':
                this.attack(player);
                break;
        }
    }

    /**
     * Wasp: hovers in a sine wave, stays above the player, periodically
     * dive-bombs toward their position
     */
    updateWasp(player, distToPlayer) {
        this.hoverPhase += 0.08;
        this.swoopTimer++;

        const px = player.x + player.width / 2;
        const py = player.y + player.height / 2;
        const cx = this.x + this.width / 2;
        const cy = this.y + this.height / 2;

        if (this.isSwooping) {
            // Committed dive toward the locked target point
            const dx = this.swoopTarget.x - cx;
            const dy = this.swoopTarget.y - cy;
            const dist = Math.sqrt(dx * dx + dy * dy);
            if (dist < 18 || this.swoopFrames <= 0) {
                this.isSwooping = false;
                this.swoopTimer = 0;
                this.swoopCooldown = Utils.randomInt(110, 180);
            } else {
                const sp = 7 * this.slowMultiplier;
                this.velocityX = (dx / dist) * sp;
                this.velocityY = (dy / dist) * sp;
                this.swoopFrames--;
            }
        } else if (this.aiState !== 'patrol') {
            // Hover toward a point above the player
            const targetX = px + Math.sin(this.hoverPhase * 0.6) * 70;
            const targetY = py - 110 + Math.sin(this.hoverPhase) * 16;
            this.velocityX = Utils.clamp((targetX - cx) * 0.05, -this.speed, this.speed) * this.slowMultiplier;
            this.velocityY = Utils.clamp((targetY - cy) * 0.05, -this.speed, this.speed) * this.slowMultiplier;
            this.facingRight = px > cx;

            // Wind up, then dive. The windup starts early so the dive itself
            // comes no sooner or later than swoopCooldown says.
            const windup = this.getWindup();
            const windupLeft = this.swoopCooldown - this.swoopTimer;
            if (this.windupFrames > 0 || (windupLeft <= windup && distToPlayer < 260)) {
                if (this.windupFrames === 0) this.announceAttack();
                this.windupFrames++;
                this.telegraph = Math.min(1, this.windupFrames / windup);

                // Hang still and rear back away from the target
                // (SAGE's early warning plays while it still hovers as usual)
                if (windup - this.windupFrames < Enemy.WASP_WINDUP) {
                    this.velocityX = -Math.sign(px - cx) * 0.8;
                    this.velocityY = -0.8;
                }

                // Lock the target shortly before diving so it can be dodged
                if (this.windupFrames <= windup - 6 || !this.swoopTarget) {
                    this.swoopTarget = { x: px, y: py };
                }
                if (this.windupFrames >= windup) {
                    this.windupFrames = 0;
                    this.isSwooping = true;
                    this.swoopFrames = 40;
                }
            }
        } else {
            // Idle drift
            this.windupFrames = 0;
            this.velocityX = Math.sin(this.hoverPhase * 0.5) * 0.8;
            this.velocityY = Math.cos(this.hoverPhase) * 0.6;
        }
    }

    /**
     * Arc: keeps its distance and snipes with plasma bolts after a
     * visible charge-up telegraph
     */
    updateArc(player, distToPlayer) {
        const px = player.x + player.width / 2;
        const cx = this.x + this.width / 2;
        this.facingRight = px > cx;
        this.fireTimer++;

        if (this.aiState === 'patrol') {
            this.patrol();
            this.chargeUpFrames = 0;
            return;
        }

        // Maintain standoff distance
        if (distToPlayer < 150) {
            this.velocityX = -Math.sign(px - cx) * this.speed * 1.4 * this.slowMultiplier;
        } else if (distToPlayer > 340) {
            this.velocityX = Math.sign(px - cx) * this.speed * this.slowMultiplier;
        } else {
            this.velocityX *= 0.8;
        }

        const windup = this.getWindup();

        // Fire sequence: charge telegraph, then shoot
        if (this.fireTimer >= this.fireCooldown - (windup - Enemy.ARC_WINDUP) && distToPlayer < 360) {
            if (this.chargeUpFrames === 0) this.announceAttack();
            this.chargeUpFrames++;
            this.telegraph = Math.min(1, this.chargeUpFrames / windup);
            if (this.chargeUpFrames >= windup) {
                this.fireBolt(player);
                this.fireTimer = 0;
                this.chargeUpFrames = 0;
                this.fireCooldown = Utils.randomInt(120, 180);
            }
        } else {
            this.chargeUpFrames = 0;
        }
    }

    /**
     * Fire a plasma bolt at the player
     */
    fireBolt(player) {
        const cx = this.x + this.width / 2;
        const cy = this.y + this.height / 3;
        const dx = (player.x + player.width / 2) - cx;
        const dy = (player.y + player.height / 2) - cy;
        const dist = Math.sqrt(dx * dx + dy * dy) || 1;
        const speed = 5;
        this.projectiles.push({
            x: cx,
            y: cy,
            vx: (dx / dist) * speed,
            vy: (dy / dist) * speed,
            size: 6,
            life: 240,
            damage: this.damage,
            color: this.colorVariant.main,
            active: true
        });
    }

    /**
     * Update plasma bolts in flight
     */
    updateProjectiles() {
        for (let i = this.projectiles.length - 1; i >= 0; i--) {
            const p = this.projectiles[i];
            p.x += p.vx;
            p.y += p.vy;
            p.life--;
            if (p.life <= 0 || !p.active) {
                this.projectiles.splice(i, 1);
            }
        }
    }

    /**
     * Random hop/dodge behavior to make enemies less linear
     */
    updateHopBehavior() {
        this.hopTimer++;

        if (this.hopTimer >= this.hopCooldown && this.isGrounded) {
            // Random chance to hop
            if (Math.random() < 0.7) {  // 70% chance when timer ready
                this.velocityY = -8 - Math.random() * 4;  // Variable hop height
            }
            this.hopTimer = 0;
            this.hopCooldown = Utils.randomInt(60, 180);  // Reset cooldown
        }
    }

    /**
     * Patrol behavior
     */
    patrol() {
        this.patrolTimer++;

        if (this.patrolTimer >= this.patrolDuration) {
            this.patrolTimer = 0;
            this.patrolDuration = Utils.randomInt(60, 180);
            this.patrolDirection *= -1;
        }

        // Apply slow multiplier from cold imbue
        this.velocityX = this.patrolDirection * this.speed * 0.5 * this.slowMultiplier;
        this.facingRight = this.patrolDirection > 0;
    }

    /**
     * Chase player
     */
    chase(player) {
        const dx = (player.x + player.width / 2) - (this.x + this.width / 2);

        if (Math.abs(dx) > 10) {
            // Apply slow multiplier from cold imbue
            this.velocityX = Math.sign(dx) * this.speed * this.slowMultiplier;
            this.facingRight = dx > 0;
        }
    }

    /**
     * Attack behavior
     */
    attack(player) {
        // Stop moving when attacking
        this.velocityX *= 0.8;

        // Face player
        const dx = player.x - this.x;
        this.facingRight = dx > 0;
    }

    /**
     * Frames of warning before this enemy's attack. SAGE sees attacks coming
     * earlier than anyone else.
     */
    getWindup() {
        const base = this.type === 'wasp' ? Enemy.WASP_WINDUP : Enemy.ARC_WINDUP;
        const passives = window.game && window.game.passives;
        return base + (passives ? passives.getTelegraphBonusFrames() : 0);
    }

    /**
     * Audio half of an attack warning; `telegraph` drives the visual half
     */
    announceAttack() {
        if (window.game && window.game.audio) {
            window.game.audio.playTelegraph();
        }
    }

    /**
     * Break the current windup or dive (heavy hits only)
     */
    interruptAttack() {
        this.telegraph = 0;
        if (this.type === 'wasp') {
            this.isSwooping = false;
            this.windupFrames = 0;
            this.swoopTimer = 0;
        } else if (this.type === 'arc' && this.chargeUpFrames > 0) {
            this.chargeUpFrames = 0;
            this.fireTimer = Math.max(0, this.fireCooldown - 45);
        }
    }

    /**
     * Take damage
     * @param {object} hit - optional blade hit data: weight (0-3 from charge),
     *   iframes (invincibility granted) and dir (knockback direction)
     */
    takeDamage(amount, isCrit = false, hit = null) {
        if (this.invincibilityFrames > 0) return false;
        const weight = hit ? hit.weight : 0;

        // Aegis: the energy shield absorbs hits until it shatters
        if (this.shieldHealth > 0) {
            this.shieldHealth -= amount;
            this.invincibilityFrames = 12;
            this.hitFlash = 6;
            const knockDir = (hit && hit.dir) || (this.target && Math.sign(this.x - this.target.x)) || 1;
            this.velocityX = knockDir * 3;
            if (this.shieldHealth <= 0) {
                this.shieldHealth = 0;
                this.spawnShieldBreakParticles();
                if (window.game && window.game.achievements) {
                    window.game.achievements.count('shieldsBroken', window.game);
                }
                // Brief stagger once the shield pops
                this.velocityX = knockDir * 10;
                this.velocityY = -4;
                this.hitstunFrames = 24;
            }
            return false;
        }

        this.health -= amount;
        this.invincibilityFrames = hit && hit.iframes ? hit.iframes : 20;
        this.hitFlash = isCrit ? 15 : 10;

        // Knockback and hitstun grow with the weight of the hit. A light hit
        // leaves the enemy inside combo range; a full charge launches it.
        const knockbackDir = (hit && hit.dir) || (this.target && Math.sign(this.x - this.target.x)) || 1;
        const force = Math.min(4, weight + (isCrit ? 1 : 0));
        const mass = this.type === 'aegis' ? 0.6 : 1;
        this.velocityX = knockbackDir * (4.5 + force * 2.5) * mass;
        this.velocityY = -(1.5 + force * 1.25) * mass;
        this.hitstunFrames = 8 + force * 4;
        if (force >= 2) this.interruptAttack();

        // Spawn hit particles (dramatic for crits)
        this.spawnHitParticles(isCrit);

        if (this.health <= 0) {
            this.die();
            return true; // Enemy killed
        }

        return false;
    }

    /**
     * Handle death
     */
    die() {
        this.active = false;
        // Death particles are spawned and will be rendered by room
    }

    /**
     * Apply a status effect (bleed, burn, etc.)
     * @param {string} type - 'bleed', 'burn', 'freeze', etc.
     * @param {number} damage - damage per tick
     * @param {number} duration - total duration in frames
     * @param {boolean} isCrit - whether the original hit was a crit (DoT ticks inherit crit)
     */
    applyStatusEffect(type, damage, duration, isCrit = false) {
        // Check if already has this effect - refresh duration if so
        const existing = this.statusEffects.find(e => e.type === type);
        if (existing) {
            existing.duration = Math.max(existing.duration, duration);
            existing.damage = Math.max(existing.damage, damage);
            existing.isCrit = existing.isCrit || isCrit; // Keep crit if either was crit
            return;
        }

        this.statusEffects.push({
            type: type,
            damage: damage,
            duration: duration,
            maxDuration: duration,
            tickRate: 30, // Damage every 30 frames (0.5 seconds)
            tickTimer: 0,
            isCrit: isCrit
        });
    }

    /**
     * Update and process status effects
     * Returns total DoT damage dealt this frame
     */
    updateStatusEffects() {
        if (!this.active) return 0;

        let totalDotDamage = 0;

        for (let i = this.statusEffects.length - 1; i >= 0; i--) {
            const effect = this.statusEffects[i];

            effect.tickTimer++;
            effect.duration--;

            // Apply DoT damage on tick
            if (effect.tickTimer >= effect.tickRate) {
                effect.tickTimer = 0;

                // Calculate tick damage (crit applies to DoT ticks!)
                let tickDamage = effect.damage;
                if (effect.isCrit) {
                    tickDamage = Math.floor(tickDamage * 1.5); // Crit DoT bonus
                }

                this.health -= tickDamage;
                totalDotDamage += tickDamage;

                // Spawn status effect particles based on type
                this.spawnStatusParticles(effect.type, effect.isCrit);

                // Check for death from DoT
                if (this.health <= 0) {
                    this.die();
                    return totalDotDamage;
                }
            }

            // Remove expired effects
            if (effect.duration <= 0) {
                this.statusEffects.splice(i, 1);
            }
        }

        return totalDotDamage;
    }

    /**
     * Spawn particles for status effect ticks
     */
    spawnStatusParticles(type, isCrit) {
        let color = '#ff4444'; // Default red

        switch (type) {
            case 'bleed':
                color = isCrit ? '#ff0000' : '#ff4466';
                break;
            case 'burn':
                color = isCrit ? '#ffff00' : '#ff8800';
                break;
            case 'freeze':
                color = isCrit ? '#ffffff' : '#00ffff';
                break;
            case 'electric':
                color = isCrit ? '#ffffff' : '#ffff00';
                break;
        }

        // Spawn small DoT particles
        for (let i = 0; i < 3; i++) {
            this.particles.push({
                x: this.x + this.width / 2 + Utils.random(-10, 10),
                y: this.y + this.height / 2 + Utils.random(-10, 10),
                vx: Utils.random(-2, 2),
                vy: Utils.random(-3, -1),
                life: Utils.randomInt(10, 20),
                maxLife: 20,
                size: Utils.random(2, 4),
                color: color
            });
        }
    }

    /**
     * Check if enemy has a specific status effect
     */
    hasStatusEffect(type) {
        return this.statusEffects.some(e => e.type === type);
    }

    /**
     * Spawn particles on hit - DRAMATIC VERSION
     */
    spawnHitParticles(isCrit = false) {
        const centerX = this.x + this.width / 2;
        const centerY = this.y + this.height / 2;
        const particleCount = isCrit ? 20 : 12;
        const colors = isCrit
            ? ['#ffffff', '#ffff00', '#ff71ce', '#ffd700']
            : ['#ff71ce', '#01cdfe', '#b967ff', '#ffffff'];

        // Main burst particles
        for (let i = 0; i < particleCount; i++) {
            const angle = (i / particleCount) * Math.PI * 2;
            const speed = Utils.random(3, isCrit ? 8 : 6);
            this.particles.push({
                x: centerX,
                y: centerY,
                vx: Math.cos(angle) * speed + Utils.random(-1, 1),
                vy: Math.sin(angle) * speed + Utils.random(-2, 0),
                life: Utils.randomInt(20, 40),
                maxLife: 40,
                size: Utils.random(isCrit ? 4 : 2, isCrit ? 10 : 6),
                color: colors[Math.floor(Math.random() * colors.length)],
                type: 'burst'
            });
        }

        // Impact ring
        this.particles.push({
            x: centerX,
            y: centerY,
            vx: 0,
            vy: 0,
            life: 15,
            maxLife: 15,
            size: isCrit ? 30 : 20,
            color: isCrit ? '#ffd700' : '#ff71ce',
            type: 'ring'
        });

        // Sparkles for crits
        if (isCrit) {
            for (let i = 0; i < 8; i++) {
                this.particles.push({
                    x: centerX + Utils.random(-20, 20),
                    y: centerY + Utils.random(-20, 20),
                    vx: Utils.random(-1, 1),
                    vy: Utils.random(-3, -1),
                    life: Utils.randomInt(30, 50),
                    maxLife: 50,
                    size: Utils.random(2, 4),
                    color: '#ffffff',
                    type: 'sparkle'
                });
            }
        }
    }

    /**
     * Shield shatter burst (aegis)
     */
    spawnShieldBreakParticles() {
        const centerX = this.x + this.width / 2;
        const centerY = this.y + this.height / 2;
        for (let i = 0; i < 16; i++) {
            const angle = (i / 16) * Math.PI * 2;
            const speed = Utils.random(4, 8);
            this.particles.push({
                x: centerX + Math.cos(angle) * 24,
                y: centerY + Math.sin(angle) * 24,
                vx: Math.cos(angle) * speed,
                vy: Math.sin(angle) * speed - 2,
                life: Utils.randomInt(25, 45),
                maxLife: 45,
                size: Utils.random(3, 7),
                color: i % 2 === 0 ? '#88ddff' : '#ffffff',
                type: 'burst'
            });
        }
        this.particles.push({
            x: centerX, y: centerY, vx: 0, vy: 0,
            life: 18, maxLife: 18, size: 36,
            color: '#88ddff', type: 'ring'
        });
    }

    /**
     * Update particles
     */
    updateParticles() {
        for (let i = this.particles.length - 1; i >= 0; i--) {
            const p = this.particles[i];
            p.x += p.vx;
            p.y += p.vy;
            p.vy += 0.2; // gravity
            p.life--;

            if (p.life <= 0) {
                this.particles.splice(i, 1);
            }
        }
    }

    /**
     * Render enemy
     */
    render(ctx, camera) {
        if (!this.active && this.particles.length === 0) return;

        const screenPos = camera.worldToScreen(this.x, this.y);

        // Render particles
        this.renderParticles(ctx, camera);

        // Render plasma bolts in flight
        this.renderProjectiles(ctx, camera);

        if (!this.active) return;

        // Flash white when hit
        if (this.hitFlash > 0 && Math.floor(this.hitFlash / 2) % 2 === 0) {
            this.renderFlash(ctx, screenPos);
            return;
        }

        // Invincibility blink
        if (this.invincibilityFrames > 0 && Math.floor(this.invincibilityFrames / 3) % 2 === 0) {
            return;
        }

        ctx.save();

        // Elite aura ring under the body
        if (this.elite) {
            this.renderEliteAura(ctx, screenPos);
        }

        // Draw based on archetype
        switch (this.type) {
            case 'wasp':
                this.renderWasp(ctx, screenPos);
                break;
            case 'arc':
                this.renderArc(ctx, screenPos);
                break;
            case 'aegis':
                this.renderAegis(ctx, screenPos);
                break;
            default:
                this.renderDrone(ctx, screenPos);
        }

        if (this.telegraph > 0) {
            Utils.drawTelegraph(ctx, screenPos.x + this.width / 2, screenPos.y + this.height / 2,
                this.width * 0.7, this.telegraph);
        }

        // Health bar
        this.renderHealthBar(ctx, screenPos);

        // Status effect icons
        this.renderStatusEffects(ctx, screenPos);

        ctx.restore();
    }

    /**
     * Elite marker: pulsing aura ring + crown spikes in the modifier color
     */
    renderEliteAura(ctx, screenPos) {
        const centerX = screenPos.x + this.width / 2;
        const centerY = screenPos.y + this.height / 2;
        const pulse = Math.sin(this.pulsePhase * 1.5) * 0.25 + 0.75;
        const radius = Math.max(this.width, this.height) * 0.75;

        ctx.save();
        ctx.strokeStyle = this.eliteAura;
        ctx.shadowColor = this.eliteAura;
        ctx.shadowBlur = 16 * pulse;
        ctx.globalAlpha = 0.65 * pulse;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(centerX, centerY, radius, 0, Math.PI * 2);
        ctx.stroke();

        // Crown ticks orbiting the ring
        for (let i = 0; i < 4; i++) {
            const a = (i / 4) * Math.PI * 2 + this.pulsePhase * 0.5;
            const tx = centerX + Math.cos(a) * radius;
            const ty = centerY + Math.sin(a) * radius;
            ctx.beginPath();
            ctx.moveTo(tx, ty);
            ctx.lineTo(centerX + Math.cos(a) * (radius + 7), centerY + Math.sin(a) * (radius + 7));
            ctx.stroke();
        }
        ctx.restore();
    }

    /**
     * Render projectiles (called even while inactive so bolts finish)
     */
    renderProjectiles(ctx, camera) {
        for (const p of this.projectiles) {
            const sp = camera.worldToScreen(p.x, p.y);
            ctx.save();
            ctx.shadowColor = p.color;
            ctx.shadowBlur = 12;
            ctx.fillStyle = p.color;
            ctx.beginPath();
            ctx.arc(sp.x, sp.y, p.size, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#ffffff';
            ctx.beginPath();
            ctx.arc(sp.x, sp.y, p.size * 0.45, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
        }
    }

    /**
     * Wasp: winged dart with beating wings
     */
    renderWasp(ctx, screenPos) {
        const centerX = screenPos.x + this.width / 2;
        const centerY = screenPos.y + this.height / 2;
        const colors = this.colorVariant;
        const wingFlap = Math.sin(this.pulsePhase * 4) * 0.6;

        ctx.shadowColor = colors.main;
        ctx.shadowBlur = 12;

        // Wings (two beating triangles)
        ctx.fillStyle = colors.accent;
        ctx.globalAlpha = 0.7;
        for (const side of [-1, 1]) {
            ctx.beginPath();
            ctx.moveTo(centerX, centerY - 2);
            ctx.lineTo(centerX + side * 16, centerY - 12 - wingFlap * 8);
            ctx.lineTo(centerX + side * 8, centerY + 2);
            ctx.closePath();
            ctx.fill();
        }
        ctx.globalAlpha = 1;

        // Dart body pointing at travel direction
        ctx.fillStyle = colors.main;
        const dir = this.facingRight ? 1 : -1;
        ctx.beginPath();
        ctx.moveTo(centerX + dir * 14, centerY);
        ctx.lineTo(centerX - dir * 10, centerY - 7);
        ctx.lineTo(centerX - dir * 6, centerY);
        ctx.lineTo(centerX - dir * 10, centerY + 7);
        ctx.closePath();
        ctx.fill();

        // Eye
        ctx.fillStyle = colors.core;
        ctx.shadowBlur = 16;
        ctx.beginPath();
        ctx.arc(centerX + dir * 6, centerY, 3, 0, Math.PI * 2);
        ctx.fill();

        // Swoop warning glow
        if (this.isSwooping) {
            ctx.strokeStyle = '#ff4444';
            ctx.lineWidth = 2;
            ctx.shadowColor = '#ff4444';
            ctx.beginPath();
            ctx.arc(centerX, centerY, 18, 0, Math.PI * 2);
            ctx.stroke();
        }
    }

    /**
     * Arc: tall sniper unit with a charge-up telegraph
     */
    renderArc(ctx, screenPos) {
        const centerX = screenPos.x + this.width / 2;
        const centerY = screenPos.y + this.height / 2;
        const colors = this.colorVariant;
        const pulse = Math.sin(this.pulsePhase) * 0.2 + 0.8;

        ctx.shadowColor = colors.main;
        ctx.shadowBlur = 14 * pulse;

        // Tall diamond body
        ctx.fillStyle = colors.main;
        ctx.beginPath();
        ctx.moveTo(centerX, screenPos.y + 2);
        ctx.lineTo(screenPos.x + this.width - 4, centerY);
        ctx.lineTo(centerX, screenPos.y + this.height - 2);
        ctx.lineTo(screenPos.x + 4, centerY);
        ctx.closePath();
        ctx.fill();

        // Cannon barrel toward the player
        const dir = this.facingRight ? 1 : -1;
        ctx.strokeStyle = colors.accent;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(centerX, centerY - 4);
        ctx.lineTo(centerX + dir * 18, centerY - 4);
        ctx.stroke();

        // Charge-up telegraph: growing orb at the muzzle
        if (this.chargeUpFrames > 0) {
            const chargeSize = (this.chargeUpFrames / 35) * 8;
            ctx.fillStyle = '#ffffff';
            ctx.shadowColor = colors.core;
            ctx.shadowBlur = 20;
            ctx.beginPath();
            ctx.arc(centerX + dir * 20, centerY - 4, chargeSize, 0, Math.PI * 2);
            ctx.fill();
        }

        // Eye
        ctx.fillStyle = colors.core;
        ctx.beginPath();
        ctx.arc(centerX + dir * 4, centerY - 8, 3.5, 0, Math.PI * 2);
        ctx.fill();
    }

    /**
     * Aegis: heavy hexagon with a visible energy shield
     */
    renderAegis(ctx, screenPos) {
        const centerX = screenPos.x + this.width / 2;
        const centerY = screenPos.y + this.height / 2;
        const colors = this.colorVariant;
        const pulse = Math.sin(this.pulsePhase) * 0.2 + 0.8;

        ctx.shadowColor = colors.main;
        ctx.shadowBlur = 12 * pulse;

        // Heavy hex body
        ctx.fillStyle = colors.main;
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
            const angle = (i / 6) * Math.PI * 2 - Math.PI / 2;
            const px = centerX + Math.cos(angle) * 19;
            const py = centerY + Math.sin(angle) * 19;
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();

        // Core
        ctx.fillStyle = colors.core;
        ctx.shadowBlur = 18;
        ctx.beginPath();
        ctx.arc(centerX, centerY, 6, 0, Math.PI * 2);
        ctx.fill();

        // Energy shield bubble while it holds
        if (this.shieldHealth > 0) {
            const shieldAlpha = 0.25 + (this.shieldHealth / this.shieldMax) * 0.35;
            ctx.strokeStyle = `rgba(136, 221, 255, ${shieldAlpha + 0.3})`;
            ctx.fillStyle = `rgba(136, 221, 255, ${shieldAlpha * 0.3})`;
            ctx.lineWidth = 2.5;
            ctx.shadowColor = '#88ddff';
            ctx.shadowBlur = 14;
            ctx.beginPath();
            for (let i = 0; i < 6; i++) {
                const angle = (i / 6) * Math.PI * 2 - Math.PI / 2 + this.pulsePhase * 0.2;
                const px = centerX + Math.cos(angle) * 28;
                const py = centerY + Math.sin(angle) * 28;
                if (i === 0) ctx.moveTo(px, py);
                else ctx.lineTo(px, py);
            }
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
        }
    }

    /**
     * Render drone type enemy - WITH VARIANTS
     */
    renderDrone(ctx, screenPos) {
        const centerX = screenPos.x + this.width / 2;
        const centerY = screenPos.y + this.height / 2;
        const pulse = Math.sin(this.pulsePhase) * 0.2 + 0.8;
        const colors = this.colorVariant;

        // Glow
        ctx.shadowColor = colors.main;
        ctx.shadowBlur = 15 * pulse;

        // Body - different shapes based on variant
        ctx.fillStyle = colors.main;
        ctx.beginPath();

        switch (this.variant) {
            case 0: // Diamond (original)
                ctx.moveTo(centerX, screenPos.y + 4);
                ctx.lineTo(screenPos.x + this.width - 4, centerY);
                ctx.lineTo(centerX, screenPos.y + this.height - 4);
                ctx.lineTo(screenPos.x + 4, centerY);
                break;

            case 1: // Hexagon
                for (let i = 0; i < 6; i++) {
                    const angle = (i / 6) * Math.PI * 2 - Math.PI / 2;
                    const radius = 16;
                    const px = centerX + Math.cos(angle) * radius;
                    const py = centerY + Math.sin(angle) * radius;
                    if (i === 0) ctx.moveTo(px, py);
                    else ctx.lineTo(px, py);
                }
                break;

            case 2: // Triangle (pointing down)
                ctx.moveTo(centerX, screenPos.y + this.height - 4);
                ctx.lineTo(screenPos.x + 4, screenPos.y + 6);
                ctx.lineTo(screenPos.x + this.width - 4, screenPos.y + 6);
                break;

            case 3: // Circle with spikes
                ctx.arc(centerX, centerY, 14, 0, Math.PI * 2);
                ctx.fill();
                // Add spikes
                ctx.beginPath();
                for (let i = 0; i < 4; i++) {
                    const angle = (i / 4) * Math.PI * 2 + this.pulsePhase * 0.5;
                    ctx.moveTo(centerX, centerY);
                    ctx.lineTo(
                        centerX + Math.cos(angle) * 22,
                        centerY + Math.sin(angle) * 22
                    );
                }
                ctx.strokeStyle = colors.main;
                ctx.lineWidth = 3;
                ctx.stroke();
                break;

            default:
                ctx.moveTo(centerX, screenPos.y + 4);
                ctx.lineTo(screenPos.x + this.width - 4, centerY);
                ctx.lineTo(centerX, screenPos.y + this.height - 4);
                ctx.lineTo(screenPos.x + 4, centerY);
        }
        ctx.closePath();
        ctx.fill();

        // Inner core
        ctx.fillStyle = colors.core;
        ctx.shadowBlur = 20;
        ctx.beginPath();
        ctx.arc(centerX, centerY, this.variant === 3 ? 5 : 6, 0, Math.PI * 2);
        ctx.fill();

        // Eye indicator
        const eyeOffsetX = this.facingRight ? 4 : -4;
        ctx.fillStyle = colors.accent;
        ctx.shadowBlur = 5;
        ctx.beginPath();
        ctx.arc(centerX + eyeOffsetX, centerY - 2, 3, 0, Math.PI * 2);
        ctx.fill();

        // Animated "antenna" lines
        ctx.strokeStyle = colors.main;
        ctx.lineWidth = 2;
        ctx.shadowBlur = 10;

        const bobOffset = Math.sin(this.pulsePhase * 2) * 3;

        // Top antenna
        ctx.beginPath();
        ctx.moveTo(centerX, screenPos.y + 4);
        ctx.lineTo(centerX, screenPos.y - 8 + bobOffset);
        ctx.stroke();

        // Side accents
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(screenPos.x + 4, centerY);
        ctx.lineTo(screenPos.x - 4, centerY + bobOffset);
        ctx.moveTo(screenPos.x + this.width - 4, centerY);
        ctx.lineTo(screenPos.x + this.width + 4, centerY - bobOffset);
        ctx.stroke();
    }

    /**
     * Render flash effect when hit
     */
    renderFlash(ctx, screenPos) {
        const centerX = screenPos.x + this.width / 2;
        const centerY = screenPos.y + this.height / 2;

        ctx.save();
        ctx.fillStyle = '#ffffff';
        ctx.shadowColor = '#ffffff';
        ctx.shadowBlur = 20;

        ctx.beginPath();
        ctx.moveTo(centerX, screenPos.y + 4);
        ctx.lineTo(screenPos.x + this.width - 4, centerY);
        ctx.lineTo(centerX, screenPos.y + this.height - 4);
        ctx.lineTo(screenPos.x + 4, centerY);
        ctx.closePath();
        ctx.fill();

        ctx.restore();
    }

    /**
     * Render health bar
     */
    renderHealthBar(ctx, screenPos) {
        if (this.health >= this.maxHealth) return;

        const barWidth = this.width;
        const barHeight = 4;
        const barX = screenPos.x;
        const barY = screenPos.y - 10;

        const healthPercent = this.health / this.maxHealth;

        // Background
        ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
        ctx.fillRect(barX, barY, barWidth, barHeight);

        // Health fill
        ctx.fillStyle = GAME_CONFIG.COLORS.MAGENTA;
        ctx.shadowColor = GAME_CONFIG.COLORS.MAGENTA;
        ctx.shadowBlur = 5;
        ctx.fillRect(barX, barY, barWidth * healthPercent, barHeight);
    }

    /**
     * Render particles - ENHANCED VERSION
     */
    renderParticles(ctx, camera) {
        ctx.save();

        for (const p of this.particles) {
            const screenPos = camera.worldToScreen(p.x, p.y);
            const alpha = p.life / p.maxLife;
            const color = p.color || GAME_CONFIG.COLORS.MAGENTA;

            if (p.type === 'ring') {
                // Expanding impact ring
                const ringSize = p.size * (1 + (1 - alpha) * 2);
                ctx.strokeStyle = color;
                ctx.lineWidth = 3 * alpha;
                ctx.globalAlpha = alpha * 0.8;
                ctx.shadowColor = color;
                ctx.shadowBlur = 15;
                ctx.beginPath();
                ctx.arc(screenPos.x, screenPos.y, ringSize, 0, Math.PI * 2);
                ctx.stroke();
            } else if (p.type === 'sparkle') {
                // Twinkling sparkle (star shape)
                ctx.fillStyle = color;
                ctx.globalAlpha = alpha * (0.5 + Math.sin(p.life * 0.5) * 0.5);
                ctx.shadowColor = color;
                ctx.shadowBlur = 10;
                const size = p.size * (0.5 + alpha * 0.5);
                ctx.beginPath();
                for (let i = 0; i < 4; i++) {
                    const angle = (i * Math.PI / 2) + (p.life * 0.1);
                    const x = screenPos.x + Math.cos(angle) * size;
                    const y = screenPos.y + Math.sin(angle) * size;
                    if (i === 0) ctx.moveTo(x, y);
                    else ctx.lineTo(x, y);
                }
                ctx.closePath();
                ctx.fill();
            } else {
                // Regular burst particle
                ctx.fillStyle = color;
                ctx.globalAlpha = alpha;
                ctx.shadowColor = color;
                ctx.shadowBlur = 8;
                ctx.beginPath();
                ctx.arc(screenPos.x, screenPos.y, p.size * alpha, 0, Math.PI * 2);
                ctx.fill();
            }
        }

        ctx.restore();
    }

    /**
     * Render status effect indicators above enemy
     */
    renderStatusEffects(ctx, screenPos) {
        if (this.statusEffects.length === 0) return;

        let offsetX = 0;
        for (const effect of this.statusEffects) {
            let icon = '●';
            let color = '#ffffff';

            switch (effect.type) {
                case 'bleed':
                    icon = '💧';
                    color = '#ff4466';
                    break;
                case 'burn':
                    icon = '🔥';
                    color = '#ff8800';
                    break;
                case 'freeze':
                    icon = '❄';
                    color = '#00ffff';
                    break;
                case 'electric':
                    icon = '⚡';
                    color = '#ffff00';
                    break;
            }

            ctx.font = '10px monospace';
            ctx.fillStyle = color;
            ctx.fillText(icon, screenPos.x + offsetX, screenPos.y - 15);
            offsetX += 12;
        }
    }
}

// Frames of warning before a wasp dives
Enemy.WASP_WINDUP = 24;
Enemy.ARC_WINDUP = 35;
