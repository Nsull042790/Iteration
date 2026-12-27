/**
 * ITERATION - HUD (Heads-Up Display)
 * Renders game UI elements
 */

class HUD {
    constructor(canvas) {
        this.canvas = canvas;
        this.width = canvas.width;
        this.height = canvas.height;

        // UI element positions
        this.padding = 20;

        // Animation states
        this.cyclesPulse = 0;
        this.healthPulse = 0;
        this.progressPulse = 0;

        // Messages
        this.messages = [];
        this.messageTimeout = 300; // 5 seconds at 60fps (extended for better readability)

        // Boss warning
        this.bossWarningTimer = 0;
        this.bossWarningText = '';
    }

    /**
     * Add a temporary message
     */
    addMessage(text, type = 'info') {
        this.messages.push({
            text,
            type,
            timer: this.messageTimeout,
            alpha: 1
        });
    }

    /**
     * Show boss warning
     */
    showBossWarning(bossName) {
        this.bossWarningText = bossName;
        this.bossWarningTimer = 180; // 3 seconds
    }

    /**
     * Update HUD animations
     */
    update() {
        // Update pulses
        this.cyclesPulse += 0.1;
        this.healthPulse += 0.08;
        this.progressPulse += 0.15;

        // Update boss warning
        if (this.bossWarningTimer > 0) {
            this.bossWarningTimer--;
        }

        // Update messages
        for (let i = this.messages.length - 1; i >= 0; i--) {
            this.messages[i].timer--;
            if (this.messages[i].timer < 30) {
                this.messages[i].alpha = this.messages[i].timer / 30;
            }
            if (this.messages[i].timer <= 0) {
                this.messages.splice(i, 1);
            }
        }
    }

    /**
     * Render the entire HUD
     */
    render(ctx, gameState) {
        ctx.save();

        // Render cycle counter (top center)
        this.renderCycles(ctx, gameState.cycles);

        // Render health bar (top left)
        this.renderHealth(ctx, gameState.player);

        // Render special meter (under health)
        this.renderSpecialMeter(ctx, gameState.player);

        // Render blade indicator (top left, under health)
        this.renderBladeIndicator(ctx, gameState.player, gameState.bladeEvolution);

        // Render zone/room indicator (top right)
        this.renderZoneIndicator(ctx, gameState.currentZone, gameState.currentRoom);

        // Render ghost counter (under zone indicator)
        this.renderGhostCounter(ctx, gameState.ghostCount || 0, gameState.totalDeaths || 0);

        // Render progression bar (bottom center)
        this.renderProgressBar(ctx, gameState);

        // Render boss health bar if boss exists and is alive
        if (gameState.boss && (gameState.boss.active || gameState.boss.health > 0)) {
            this.renderBossHealth(ctx, gameState.boss);
        }

        // Render boss warning
        if (this.bossWarningTimer > 0) {
            this.renderBossWarning(ctx);
        }

        // Render combo counter (right side, above weapon slots area)
        if (gameState.comboCount >= 2) {
            this.renderCombo(ctx, gameState);
        }

        // Dash readiness + render-mode indicators
        this.renderDashIndicator(ctx, gameState.player);
        if (gameState.renderMode) {
            this.renderModeTag(ctx, gameState.renderMode);
        }

        // Achievement unlock toast (queued by the achievement system)
        if (gameState.achievementToast) {
            this.renderAchievementToast(ctx, gameState.achievementToast);
        }

        // Boss Rush progress + timer
        if (gameState.bossRush && gameState.bossRush.active) {
            this.renderBossRushStatus(ctx, gameState.bossRush);
        }

        // One-time tutorial hint banner
        this.updateAndRenderHint(ctx);

        // Render messages (center)
        this.renderMessages(ctx);

        // Render controls hint (bottom)
        if (gameState.showControls) {
            this.renderControlsHint(ctx);
        }

        ctx.restore();
    }

    /**
     * Gold achievement toast, top-center under the cycle counter.
     */
    renderAchievementToast(ctx, toast) {
        const fade = Math.min(1, toast.timer / 40, (300 - toast.timer) / 20 + 1);
        const cx = this.width / 2;
        const y = 96;

        ctx.save();
        ctx.globalAlpha = Math.max(0, Math.min(1, fade));

        const text = `${toast.icon}  ACHIEVEMENT: ${toast.name}  +${toast.cores}◆`;
        ctx.font = 'bold 15px "Share Tech Mono", monospace';
        const w = ctx.measureText(text).width + 36;

        ctx.fillStyle = 'rgba(20, 16, 0, 0.85)';
        ctx.strokeStyle = '#ffd700';
        ctx.lineWidth = 1.5;
        ctx.shadowColor = '#ffd700';
        ctx.shadowBlur = 14;
        ctx.beginPath();
        ctx.roundRect(cx - w / 2, y - 18, w, 30, 4);
        ctx.fill();
        ctx.stroke();

        ctx.shadowBlur = 8;
        ctx.fillStyle = '#ffd700';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'alphabetic';
        ctx.fillText(text, cx, y + 3);
        ctx.restore();
    }

    /**
     * Boss Rush: gauntlet progress + live timer, top-center.
     */
    renderBossRushStatus(ctx, rush) {
        const cx = this.width / 2;
        const y = 128;
        const elapsed = ((Date.now() - rush.startTime) / 1000).toFixed(1);
        const pips = rush.sequence.map((_, i) =>
            i < rush.index ? '◆' : (i === rush.index ? '◈' : '◇')
        ).join(' ');

        ctx.save();
        ctx.textAlign = 'center';
        ctx.font = 'bold 14px "Share Tech Mono", monospace';
        ctx.fillStyle = '#ffd700';
        ctx.shadowColor = '#ffd700';
        ctx.shadowBlur = 8;
        ctx.fillText(`BOSS RUSH  ${pips}  ${elapsed}s`, cx, y);
        ctx.restore();
    }

    /**
     * Queue a one-time tutorial hint (called via game.showHintOnce).
     */
    showHint(text) {
        this.activeHint = { text, timer: 330 }; // ~5.5s
    }

    updateAndRenderHint(ctx) {
        if (!this.activeHint) return;
        const hint = this.activeHint;
        hint.timer--;
        if (hint.timer <= 0) {
            this.activeHint = null;
            return;
        }

        const fade = Math.min(1, hint.timer / 30, (330 - hint.timer) / 15 + 0.2);
        const cx = this.width / 2;
        const y = this.height - 120;

        ctx.save();
        ctx.globalAlpha = Math.max(0, Math.min(1, fade));

        ctx.font = 'bold 16px "Share Tech Mono", monospace';
        const w = ctx.measureText(hint.text).width + 44;

        ctx.fillStyle = 'rgba(0, 12, 18, 0.88)';
        ctx.strokeStyle = '#00f0ff';
        ctx.lineWidth = 1.5;
        ctx.shadowColor = '#00f0ff';
        ctx.shadowBlur = 16;
        ctx.beginPath();
        ctx.roundRect(cx - w / 2, y - 20, w, 34, 5);
        ctx.fill();
        ctx.stroke();

        ctx.shadowBlur = 10;
        ctx.fillStyle = '#00f0ff';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'alphabetic';
        ctx.fillText(hint.text, cx, y + 4);
        ctx.restore();
    }

    /**
     * Dash availability indicator with a cooldown bar and key hint.
     * Cyan + glowing when ready, dimmed with a refilling bar on cooldown.
     */
    renderDashIndicator(ctx, player) {
        if (!player) return;
        const ready = (player.dashCooldown || 0) <= 0;
        const x = 24;
        const y = this.height - 104;
        const barW = 60;
        const color = ready ? '#00f0ff' : 'rgba(120,140,160,0.75)';

        ctx.save();
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
        ctx.font = 'bold 13px "Share Tech Mono", monospace';
        ctx.fillStyle = color;
        if (ready) {
            ctx.shadowColor = '#00f0ff';
            ctx.shadowBlur = 8;
        }
        ctx.fillText('⟫ DASH', x, y);
        ctx.shadowBlur = 0;

        // Cooldown bar (full when ready)
        const max = player.dashCooldownMax || 45;
        const ratio = ready ? 1 : 1 - (player.dashCooldown / max);
        ctx.fillStyle = 'rgba(0,0,0,0.5)';
        ctx.fillRect(x, y + 6, barW, 4);
        ctx.fillStyle = color;
        ctx.fillRect(x, y + 6, barW * ratio, 4);

        // Key hint
        ctx.fillStyle = 'rgba(200,220,240,0.55)';
        ctx.font = '10px "Share Tech Mono", monospace';
        ctx.fillText('[SHIFT]', x + barW + 8, y);
        ctx.restore();
    }

    /**
     * Small corner tag showing the active render mode (3D / classic 2D)
     * so the V toggle is never a mystery.
     */
    renderModeTag(ctx, mode) {
        ctx.save();
        ctx.textAlign = 'right';
        ctx.textBaseline = 'alphabetic';
        ctx.font = '10px "Share Tech Mono", monospace';
        ctx.fillStyle = mode === '3D' ? 'rgba(0,240,255,0.55)' : 'rgba(255,170,0,0.65)';
        ctx.fillText(`RENDER ${mode}  [V]`, this.width - 16, this.height - 14);
        ctx.restore();
    }

    /**
     * Render the kill combo counter with its decay bar.
     * Escalates in size and color as the chain grows.
     */
    renderCombo(ctx, gameState) {
        const combo = gameState.comboCount;
        const ratio = gameState.comboTimer / gameState.comboWindow;
        const x = this.width - this.padding - 60;
        const y = 150;

        // Color tiers: cyan -> green -> yellow -> magenta -> white-hot
        let color = '#00f0ff';
        if (combo >= 30) color = '#ffffff';
        else if (combo >= 20) color = '#ff00aa';
        else if (combo >= 10) color = '#ffdd00';
        else if (combo >= 5) color = '#00ff88';

        const scale = 1 + Math.min(combo, 30) * 0.02;
        const shake = combo >= 20 ? (Math.random() - 0.5) * 2 : 0;

        ctx.save();
        ctx.textAlign = 'center';

        // Combo number
        ctx.font = `bold ${Math.floor(26 * scale)}px "Share Tech Mono", monospace`;
        ctx.fillStyle = color;
        ctx.shadowColor = color;
        ctx.shadowBlur = 14;
        ctx.fillText(`${combo}x`, x + shake, y);

        // Label + multiplier
        ctx.font = '11px "Share Tech Mono", monospace';
        ctx.shadowBlur = 6;
        ctx.fillText(`COMBO  +${Math.round(Math.min(combo, 50) * 2)}%`, x, y + 16);

        // Decay bar
        const barWidth = 70;
        ctx.shadowBlur = 0;
        ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
        ctx.fillRect(x - barWidth / 2, y + 22, barWidth, 4);
        ctx.fillStyle = color;
        ctx.fillRect(x - barWidth / 2, y + 22, barWidth * ratio, 4);

        ctx.restore();
    }

    /**
     * Render cycle counter
     */
    renderCycles(ctx, cyclesSystem) {
        const cycles = cyclesSystem.getCycles();
        const color = cyclesSystem.getColor();
        const flash = cyclesSystem.shouldFlash();

        // Position (top center)
        const x = this.width / 2;
        const y = 66; // below the zone banner

        ctx.save();
        ctx.textAlign = 'center';
        ctx.font = 'bold 28px "Courier New", monospace';

        // Glow effect
        ctx.shadowColor = color;
        ctx.shadowBlur = flash ? 20 : 10;

        // Flash effect
        if (flash) {
            ctx.globalAlpha = 0.5 + Math.sin(Date.now() / 50) * 0.5;
        }

        // Label
        ctx.font = '12px "Courier New", monospace';
        ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
        ctx.fillText('PROCESSING CYCLES', x, y + 16);

        // Value
        ctx.font = 'bold 32px "Courier New", monospace';
        ctx.fillStyle = color;
        ctx.fillText(Utils.padNumber(cycles, 4), x, y);

        // Change indicator
        if (cyclesSystem.changeDisplayTimer > 0) {
            const changeAlpha = cyclesSystem.changeDisplayTimer / 60;
            const changeColor = cyclesSystem.lastChangeAmount > 0 ? '#00ff88' : '#ff4444';
            const changeText = cyclesSystem.lastChangeAmount > 0
                ? '+' + Math.floor(cyclesSystem.lastChangeAmount)
                : Math.floor(cyclesSystem.lastChangeAmount);

            ctx.font = '16px "Courier New", monospace';
            ctx.fillStyle = changeColor;
            ctx.globalAlpha = changeAlpha;
            ctx.fillText(changeText, x + 80, y);
        }

        ctx.restore();
    }

    /**
     * Render health bar
     */
    renderHealth(ctx, player) {
        if (!player) return;

        const x = this.padding;
        const y = this.padding;
        const barWidth = 150;
        const barHeight = 12;

        const healthPercent = player.health / player.maxHealth;
        const healthColor = healthPercent > 0.3
            ? GAME_CONFIG.COLORS.HEALTH
            : GAME_CONFIG.COLORS.HEALTH_LOW;

        ctx.save();

        // Background
        ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
        ctx.fillRect(x, y, barWidth, barHeight);

        // Health fill
        ctx.fillStyle = healthColor;
        ctx.shadowColor = healthColor;
        ctx.shadowBlur = 8;
        ctx.fillRect(x, y, barWidth * healthPercent, barHeight);

        // Border
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.3)';
        ctx.lineWidth = 1;
        ctx.strokeRect(x, y, barWidth, barHeight);

        // Label
        ctx.font = '10px "Courier New", monospace';
        ctx.fillStyle = 'rgba(255, 255, 255, 0.7)';
        ctx.textAlign = 'left';
        ctx.shadowBlur = 0;
        ctx.fillText('INTEGRITY', x, y + barHeight + 12);

        ctx.restore();
    }

    /**
     * Render special ability meter
     */
    renderSpecialMeter(ctx, player) {
        if (!player) return;

        const x = this.padding;
        const y = this.padding + 32;
        const barWidth = 100;
        const barHeight = 6;

        const specialPercent = player.specialMeter / player.specialMeterMax;
        const isReady = specialPercent >= 1;
        const meterColor = isReady ? '#ffdd00' : '#aa00ff';

        ctx.save();

        // Background
        ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
        ctx.fillRect(x, y, barWidth, barHeight);

        // Special fill
        ctx.fillStyle = meterColor;
        ctx.shadowColor = meterColor;
        ctx.shadowBlur = isReady ? 12 : 4;
        ctx.fillRect(x, y, barWidth * specialPercent, barHeight);

        // Pulse when ready
        if (isReady) {
            ctx.globalAlpha = 0.5 + Math.sin(Date.now() / 100) * 0.3;
            ctx.fillRect(x, y, barWidth, barHeight);
        }

        // Border
        ctx.globalAlpha = 1;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.3)';
        ctx.lineWidth = 1;
        ctx.strokeRect(x, y, barWidth, barHeight);

        // Label
        ctx.font = '8px "Courier New", monospace';
        ctx.fillStyle = isReady ? '#ffdd00' : 'rgba(255, 255, 255, 0.5)';
        ctx.textAlign = 'left';
        ctx.shadowBlur = 0;
        ctx.fillText(isReady ? 'SPECIAL READY [↓]' : 'SPECIAL', x, y + barHeight + 8);

        ctx.restore();
    }

    /**
     * Render blade type indicator with evolution progress
     */
    renderBladeIndicator(ctx, player, bladeEvolution) {
        if (!player) return;

        const x = this.padding;
        const y = this.padding + 50;

        // Get blade color from evolution system or default
        const bladeColor = bladeEvolution ? bladeEvolution.getBladeColor() : GAME_CONFIG.COLORS.BLADE;
        const bladeName = bladeEvolution ? bladeEvolution.getBladeName() : player.bladeType;

        ctx.save();

        // Blade icon (simplified sword shape) - uses evolution color
        ctx.strokeStyle = bladeColor;
        ctx.shadowColor = bladeColor;
        ctx.shadowBlur = 10;
        ctx.lineWidth = 2;

        ctx.beginPath();
        ctx.moveTo(x, y + 10);
        ctx.lineTo(x + 30, y + 10);
        ctx.lineTo(x + 35, y + 8);
        ctx.lineTo(x + 30, y + 10);
        ctx.lineTo(x + 35, y + 12);
        ctx.stroke();

        // Handle
        ctx.fillStyle = bladeColor;
        ctx.globalAlpha = 0.5;
        ctx.fillRect(x - 5, y + 7, 8, 6);
        ctx.globalAlpha = 1;

        // Label - show blade tier name
        ctx.font = '10px "Courier New", monospace';
        ctx.fillStyle = bladeColor;
        ctx.textAlign = 'left';
        ctx.shadowBlur = 5;
        ctx.fillText('BLADE: ' + bladeName, x + 45, y + 14);

        // Evolution progress bar
        if (bladeEvolution) {
            const barX = x + 45;
            const barY = y + 20;
            const barWidth = 80;
            const barHeight = 4;
            const progress = bladeEvolution.getProgress();

            // Background
            ctx.shadowBlur = 0;
            ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
            ctx.fillRect(barX, barY, barWidth, barHeight);

            // Progress fill with blade color
            ctx.fillStyle = bladeColor;
            ctx.shadowColor = bladeColor;
            ctx.shadowBlur = 5;
            ctx.fillRect(barX, barY, barWidth * progress, barHeight);

            // XP text if not max tier
            if (!bladeEvolution.isMaxTier()) {
                ctx.font = '8px "Courier New", monospace';
                ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
                ctx.shadowBlur = 0;
                const xpToNext = bladeEvolution.getXPToNextTier();
                ctx.fillText(`${xpToNext} XP TO NEXT`, barX, barY + 12);
            } else {
                ctx.font = '8px "Courier New", monospace';
                ctx.fillStyle = bladeColor;
                ctx.fillText('MAX EVOLUTION', barX, barY + 12);
            }
        }

        ctx.restore();
    }

    /**
     * Render zone and room indicator - prominent top center display
     */
    renderZoneIndicator(ctx, zone, room) {
        const centerX = this.width / 2;
        const y = 8;

        ctx.save();
        ctx.textAlign = 'center';

        // Background bar
        const barWidth = 200;
        const barHeight = 28;
        ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';
        ctx.fillRect(centerX - barWidth/2, y, barWidth, barHeight);

        // Border
        ctx.strokeStyle = GAME_CONFIG.COLORS.CYAN;
        ctx.lineWidth = 1;
        ctx.strokeRect(centerX - barWidth/2, y, barWidth, barHeight);

        // Zone name - large and glowing
        ctx.font = 'bold 14px "Courier New", monospace';
        ctx.fillStyle = GAME_CONFIG.COLORS.CYAN;
        ctx.shadowColor = GAME_CONFIG.COLORS.CYAN;
        ctx.shadowBlur = 10;
        ctx.fillText(zone || 'ZONE 1', centerX, y + 13);

        // Room indicator - smaller below
        ctx.shadowBlur = 0;
        ctx.font = '10px "Courier New", monospace';
        ctx.fillStyle = 'rgba(255, 255, 255, 0.6)';
        ctx.fillText(room || 'SECTOR A-1', centerX, y + 24);

        // Side decorations
        ctx.fillStyle = GAME_CONFIG.COLORS.CYAN;
        ctx.fillText('◄', centerX - barWidth/2 + 12, y + 17);
        ctx.fillText('►', centerX + barWidth/2 - 12, y + 17);

        ctx.restore();
    }

    /**
     * Render ghost counter
     */
    renderGhostCounter(ctx, ghostCount, totalDeaths) {
        const x = this.width - this.padding;
        const y = this.padding + 60;

        ctx.save();
        ctx.textAlign = 'right';
        ctx.font = '11px "Courier New", monospace';

        // Ghost icon and count
        const ghostColor = ghostCount > 0 ? GAME_CONFIG.COLORS.GHOST : 'rgba(255, 255, 255, 0.3)';
        ctx.fillStyle = ghostColor;

        if (ghostCount > 0) {
            ctx.shadowColor = ghostColor;
            ctx.shadowBlur = 8;
        }

        ctx.fillText(`GHOSTS: ${ghostCount}`, x, y);

        // Total deaths (smaller, dimmer)
        ctx.shadowBlur = 0;
        ctx.font = '9px "Courier New", monospace';
        ctx.fillStyle = 'rgba(255, 255, 255, 0.2)';
        ctx.fillText(`TOTAL DEATHS: ${totalDeaths}`, x, y + 14);

        ctx.restore();
    }

    /**
     * Render room progression bar
     */
    renderProgressBar(ctx, gameState) {
        const barWidth = 300;
        const barHeight = 8;
        const x = (this.width - barWidth) / 2;
        const y = this.height - 60;

        const enemiesKilled = gameState.enemiesKilled || 0;
        const totalEnemies = gameState.totalEnemies || 1;
        const levelComplete = gameState.levelComplete || false;
        const bossActive = gameState.boss && gameState.boss.active;
        const bossSpawned = gameState.bossSpawned || false;

        // Calculate progress
        let progress = enemiesKilled / totalEnemies;
        let label = `TARGETS: ${enemiesKilled}/${totalEnemies}`;
        let color = GAME_CONFIG.COLORS.CYAN;

        if (progress >= 1 && !levelComplete) {
            if (bossActive) {
                label = 'DEFEAT THE BOSS';
                color = GAME_CONFIG.COLORS.MAGENTA;
                progress = 1;
            } else if (bossSpawned) {
                label = 'BOSS INCOMING...';
                color = GAME_CONFIG.COLORS.MAGENTA;
            }
        } else if (levelComplete) {
            label = 'LEVEL CLEARED - GRAB YOUR LOOT';
            color = GAME_CONFIG.COLORS.HEALTH;
            progress = 1;
        }

        ctx.save();

        // Pulse effect when full
        const pulse = progress >= 1 ? Math.sin(this.progressPulse) * 0.3 + 0.7 : 1;

        // Background
        ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
        ctx.fillRect(x, y, barWidth, barHeight);

        // Progress fill
        ctx.fillStyle = color;
        ctx.shadowColor = color;
        ctx.shadowBlur = 10 * pulse;
        ctx.globalAlpha = pulse;
        ctx.fillRect(x, y, barWidth * Math.min(progress, 1), barHeight);

        // Segment markers
        ctx.globalAlpha = 0.3;
        ctx.fillStyle = '#ffffff';
        for (let i = 1; i < totalEnemies; i++) {
            const segX = x + (barWidth / totalEnemies) * i;
            ctx.fillRect(segX - 1, y, 2, barHeight);
        }

        // Border
        ctx.globalAlpha = 1;
        ctx.strokeStyle = color;
        ctx.lineWidth = 1;
        ctx.shadowBlur = 5;
        ctx.strokeRect(x, y, barWidth, barHeight);

        // Label
        ctx.font = '10px "Courier New", monospace';
        ctx.fillStyle = 'rgba(255, 255, 255, 0.8)';
        ctx.textAlign = 'center';
        ctx.shadowBlur = 0;
        ctx.fillText(label, this.width / 2, y + barHeight + 14);

        ctx.restore();
    }

    /**
     * Render boss health bar
     */
    renderBossHealth(ctx, boss) {
        const barWidth = 400;
        const barHeight = 16;
        const x = (this.width - barWidth) / 2;
        const y = 110; // Moved down to avoid overlapping with cycles display

        const healthPercent = boss.health / boss.maxHealth;

        ctx.save();

        // Boss name
        ctx.font = 'bold 14px "Courier New", monospace';
        ctx.fillStyle = GAME_CONFIG.COLORS.MAGENTA;
        ctx.textAlign = 'center';
        ctx.shadowColor = GAME_CONFIG.COLORS.MAGENTA;
        ctx.shadowBlur = 10;
        ctx.fillText(boss.name || 'SYSTEM GUARDIAN', this.width / 2, y - 10);

        // Background
        ctx.fillStyle = 'rgba(0, 0, 0, 0.7)';
        ctx.fillRect(x, y, barWidth, barHeight);

        // Health fill with gradient
        const gradient = ctx.createLinearGradient(x, y, x + barWidth, y);
        gradient.addColorStop(0, GAME_CONFIG.COLORS.MAGENTA);
        gradient.addColorStop(1, '#ff4466');

        ctx.fillStyle = gradient;
        ctx.shadowBlur = 15;
        ctx.fillRect(x, y, barWidth * healthPercent, barHeight);

        // Damage flash effect
        if (boss.hitFlash > 0) {
            ctx.fillStyle = '#ffffff';
            ctx.globalAlpha = boss.hitFlash / 10;
            ctx.fillRect(x, y, barWidth * healthPercent, barHeight);
        }

        // Border
        ctx.globalAlpha = 1;
        ctx.strokeStyle = GAME_CONFIG.COLORS.MAGENTA;
        ctx.lineWidth = 2;
        ctx.strokeRect(x, y, barWidth, barHeight);

        // Health text
        ctx.font = '10px "Courier New", monospace';
        ctx.fillStyle = '#ffffff';
        ctx.shadowBlur = 0;
        ctx.fillText(`${Math.ceil(boss.health)} / ${boss.maxHealth}`, this.width / 2, y + barHeight + 12);

        ctx.restore();
    }

    /**
     * Render boss warning overlay
     */
    renderBossWarning(ctx) {
        const alpha = Math.min(this.bossWarningTimer / 60, 1);
        const flash = Math.sin(this.bossWarningTimer * 0.3) > 0;

        ctx.save();

        // Dark overlay
        ctx.fillStyle = `rgba(0, 0, 0, ${alpha * 0.5})`;
        ctx.fillRect(0, 0, this.width, this.height);

        // Warning text
        ctx.textAlign = 'center';
        ctx.font = 'bold 48px "Courier New", monospace';
        ctx.fillStyle = flash ? GAME_CONFIG.COLORS.MAGENTA : '#ffffff';
        ctx.shadowColor = GAME_CONFIG.COLORS.MAGENTA;
        ctx.shadowBlur = 30;
        ctx.globalAlpha = alpha;

        ctx.fillText('WARNING', this.width / 2, this.height / 2 - 30);

        ctx.font = 'bold 24px "Courier New", monospace';
        ctx.fillText(this.bossWarningText, this.width / 2, this.height / 2 + 20);

        ctx.restore();
    }

    /**
     * Render temporary messages
     */
    renderMessages(ctx) {
        const centerX = this.width / 2;
        let y = this.height / 3;

        ctx.save();
        ctx.textAlign = 'center';

        for (const msg of this.messages) {
            ctx.globalAlpha = msg.alpha;

            // Style based on type
            switch (msg.type) {
                case 'warning':
                    ctx.font = 'bold 24px "Courier New", monospace';
                    ctx.fillStyle = GAME_CONFIG.COLORS.MAGENTA;
                    ctx.shadowColor = GAME_CONFIG.COLORS.MAGENTA;
                    break;
                case 'success':
                    ctx.font = 'bold 20px "Courier New", monospace';
                    ctx.fillStyle = GAME_CONFIG.COLORS.HEALTH;
                    ctx.shadowColor = GAME_CONFIG.COLORS.HEALTH;
                    break;
                case 'system':
                    ctx.font = 'bold 18px "Courier New", monospace';
                    ctx.fillStyle = GAME_CONFIG.COLORS.CYAN;
                    ctx.shadowColor = GAME_CONFIG.COLORS.CYAN;
                    break;
                case 'evolution':
                    ctx.font = 'bold 22px "Courier New", monospace';
                    ctx.fillStyle = '#ffaa00';
                    ctx.shadowColor = '#ffaa00';
                    break;
                case 'lore':
                    ctx.font = 'italic 14px "Courier New", monospace';
                    ctx.fillStyle = '#8888ff';
                    ctx.shadowColor = '#8888ff';
                    break;
                default:
                    ctx.font = '16px "Courier New", monospace';
                    ctx.fillStyle = '#ffffff';
                    ctx.shadowColor = '#ffffff';
            }

            ctx.shadowBlur = 10;
            ctx.fillText(msg.text, centerX, y);
            y += 35;
        }

        ctx.restore();
    }

    /**
     * Render controls hint
     */
    renderControlsHint(ctx) {
        const y = this.height - this.padding - 20;

        ctx.save();
        ctx.textAlign = 'center';
        ctx.font = '12px "Courier New", monospace';
        ctx.fillStyle = 'rgba(255, 255, 255, 0.4)';

        ctx.fillText(
            '[A/D] MOVE   [SPACE] JUMP   [↑→/CLICK] ATTACK (HOLD=CHARGE)   [SHIFT] DASH   [↓] LIMIT BREAK   [E/←] INTERACT   [ESC] PAUSE',
            this.width / 2,
            y
        );

        ctx.restore();
    }

    /**
     * Render scanline effect
     */
    renderScanlines(ctx) {
        ctx.save();
        ctx.fillStyle = 'rgba(0, 0, 0, 0.03)';

        for (let y = 0; y < this.height; y += 2) {
            ctx.fillRect(0, y, this.width, 1);
        }

        ctx.restore();
    }

    /**
     * Resize HUD
     */
    resize(width, height) {
        this.width = width;
        this.height = height;
    }
}
