/**
 * ITERATION - Main Game Class
 * Coordinates all game systems and runs the game loop
 */

class Game {
    constructor(canvas) {
        this.canvas = canvas;

        // Core systems
        this.renderer = new Renderer(canvas);

        // 3D world renderer (WebGL behind the 2D HUD overlay).
        // Falls back to the classic 2D renderer if WebGL is unavailable.
        this.renderer3d = null;
        try {
            if (typeof Renderer3D !== 'undefined' && Renderer3D.isSupported()) {
                this.renderer3d = new Renderer3D(canvas);
            }
        } catch (e) {
            console.warn('3D renderer unavailable, using 2D renderer:', e);
            this.renderer3d = null;
        }

        // Toggle render mode with V
        window.addEventListener('keydown', (e) => {
            if (e.code === 'KeyV' && this.renderer3d && this.state === 'playing') {
                this.renderer3d.setEnabled(!this.renderer3d.enabled);
                this.hud.addMessage(
                    this.renderer3d.enabled
                        ? 'RENDER MODE: 3D'
                        : 'RENDER MODE: CLASSIC 2D (this session only)',
                    'info'
                );
            }
        });
        this.input = new InputHandler();
        this.input.initTouchControls(); // Initialize mobile touch controls
        // Hide touch controls initially - only show during gameplay
        if (this.input.touchControls) {
            this.input.touchControls.hide();
        }
        this.physics = new Physics();
        this.camera = new Camera(GAME_CONFIG.CANVAS_WIDTH, GAME_CONFIG.CANVAS_HEIGHT);
        this.hud = new HUD(canvas);

        // Mobile touch support - resume audio on any touch
        this.setupMobileSupport();

        // Game state
        this.state = 'loading'; // loading, title, controls, playing, paused, gameover, victory
        this.isPaused = false;
        this.showingFAQ = false;
        this.victoryActive = false;
        this.victoryWaiting = false; // True during 3-second window after beating final boss

        // Timing
        this.lastTime = 0;
        this.deltaTime = 0;
        this.accumulator = 0;
        this.fixedTimeStep = 1000 / GAME_CONFIG.TARGET_FPS;

        // FPS tracking
        this.fps = 0;
        this.fpsCounter = 0;
        this.fpsTime = 0;

        // Hit-stop (impact freeze frames)
        this.hitStopFrames = 0;

        // Delayed gameplay events. Counted in game frames, so they wait while
        // the game is paused and are dropped when the run ends.
        this.runTimers = [];
        this.runId = 0;

        // True from the level-complete screen until the next room starts
        this.levelTransition = false;
        this.pendingBossOnly = false;
        this.runBossKills = 0;
        this.rerollCount = 0;

        // Per-zone challenge tracking (no-hit / speedrun achievements)
        this.damageTakenInZone = false;
        this.zoneStartTime = null;

        // Boss Rush mode state
        this.bossRush = null;
        this.bossRushPending = false;

        // One-time tutorial hints (persisted per profile)
        this.hintsSeen = this.loadHintsSeen();
        this.activeHintCooldown = 0;

        // Game objects
        this.player = null;
        this.currentRoom = null;
        this.enemies = [];
        this.boss = null;
        this.interactables = [];
        this.cycles = new CyclesSystem();
        this.bladeEvolution = new BladeEvolution();
        this.upgradeSystem = new UpgradeSystem();
        this.dropSystem = new DropSystem();
        this.characterSystem = new CharacterSystem();
        this.weaponSystem = new WeaponSystem();
        this.cosmeticsSystem = new CosmeticsSystem();
        this.metaProgression = new MetaProgressionSystem();
        this.leaderboard = new LeaderboardSystem();
        this.runStats = new RunStatsSystem();
        this.ghostSystem = new GhostSystem();
        this.achievements = new AchievementSystem();
        this.passives = new PassiveSystem(this);
        this.cycles.passives = this.passives;
        this.audio = window.audioSystem;
        this.voiceSystem = new VoiceSystem(this.audio);
        this.cutsceneSystem = new CutsceneSystem(this.canvas, this); // Initialize cutscene system

        // Laser projectiles from weapons
        this.laserProjectiles = [];

        // Temp buffs from drops
        this.tempBuffs = {
            damageBoost: 1.0,
            speedBoost: 1.0,
            xpMultiplier: 1.0,
            shield: false,
            shieldHits: 0,
            invincible: false,
            magnetRange: 60
        };

        // Active magic imbue (Cold/Fire/Electric/Teleport)
        this.activeImbue = null;

        // Permanent buffs from legendary drops
        this.permanentBuffs = {
            damage: 1.0
        };

        // Upgrade selection state
        this.showingUpgrades = false;
        this.currentUpgradeChoices = [];

        // Character selection state
        this.showingCharacterSelect = false;

        // Level progression
        this.currentLevel = 1;
        this.maxEnemiesInLevel = 5;
        this.enemiesKilledInLevel = 0;
        this.bossSpawned = false;
        this.levelComplete = false;

        // Level rewards tracking (for end-of-level summary)
        this.levelRewards = this.createEmptyLevelRewards();

        // Zone progression
        this.zones = ['TRAINING GRID', 'COMBAT SIMULATION', 'ADAPTATION CHAMBER', 'THE CORE'];
        this.currentZoneIndex = 0;

        // Run data
        this.currentZone = 'TRAINING GRID';
        this.roomNumber = 1;
        this.showControls = true;
        this.killCount = 0;
        this.totalKills = 0;
        this.currentKillStreak = 0;
        this.highestKillStreak = 0;
        this.runStartTime = null;

        // Combo system: chained kills inside the window build a
        // multiplier on cycles and blade XP; taking damage breaks it
        this.comboCount = 0;
        this.comboTimer = 0;
        this.comboWindow = 240; // 4 seconds between kills to keep the chain
        this.comboBest = 0;
        this.comboMilestone = 0;

        // God mode for testing
        this.godMode = false;

        // All characters unlocked (for testing)
        this.allUnlocked = false;

        // Initialize
        this.init();
    }

    /**
     * Initialize game
     */
    init() {
        // Setup resize handler
        window.addEventListener('resize', () => this.handleResize());
        this.handleResize();

        // Setup pause handler
        window.addEventListener('keydown', (e) => {
            if (e.code === 'Escape' || e.code === 'KeyP') {
                // Don't allow pause during victory sequence or victory wait
                if (this.canTogglePause()) {
                    this.togglePause();
                }
            }
            // O key opens settings when paused
            if (e.code === 'KeyO' && this.isPaused && !this.showingFAQ && this.canTogglePause()) {
                this.showAudioModal();
            }
            // M key to go to main menu when paused
            if (e.code === 'KeyM' && this.isPaused && this.canTogglePause()) {
                this.returnToMainMenu();
            }
        });

        // Pause audio when tab is hidden
        document.addEventListener('visibilitychange', () => {
            if (document.hidden) {
                // Tab hidden - pause audio
                if (this.audio && this.audio.context) {
                    this.audio.context.suspend();
                }
            } else {
                // Tab visible - resume audio
                if (this.audio && this.audio.context) {
                    this.audio.context.resume();
                }
            }
        });

        // Setup in-game mute button
        const gameMuteBtn = document.getElementById('game-mute-btn');
        if (gameMuteBtn) {
            gameMuteBtn.onclick = () => {
                this.audio.toggleMute();
                this.updateMuteButton(gameMuteBtn);
                // Also update title screen mute button if visible
                const titleMuteBtn = document.getElementById('mute-btn');
                if (titleMuteBtn) this.updateMuteButton(titleMuteBtn);
            };
        }

        // Create player
        this.player = new Player(100, 100);

        // Create test room
        this.currentRoom = createTestRoom();

        // Set player spawn
        this.player.x = this.currentRoom.spawnPoint.x;
        this.player.y = this.currentRoom.spawnPoint.y;

        // Setup camera
        this.camera.setTarget(this.player);
        this.camera.setBounds(0, 0, this.currentRoom.width, this.currentRoom.height);

        // Spawn enemies and interactables
        this.spawnEnemies();
        this.spawnInteractables();

        // Hide loading screen and show splash screen
        setTimeout(() => {
            const loadingScreen = document.getElementById('loading-screen');
            if (loadingScreen) {
                loadingScreen.classList.add('hidden');
            }

            // Show splash screen (entry point)
            this.showSplashScreen();
        }, 1500);
    }

    /**
     * Show splash/entry screen
     */
    showSplashScreen() {
        const splashScreen = document.getElementById('splash-screen');
        const splashBtn = document.getElementById('splash-enter-btn');

        splashScreen.classList.remove('hidden');

        // Use flag to prevent double-fire from touch+click
        let splashClickHandled = false;
        const handleSplashClick = () => {
            if (splashClickHandled) {
                console.log('Splash click already handled, ignoring');
                return;
            }
            splashClickHandled = true;

            // Initialize audio on first user interaction
            this.audio.init();
            this.audio.resume();
            this.audio.startTitleMusic();

            // Hide splash screen
            splashScreen.classList.add('hidden');

            // Show title screen
            this.showTitleScreen();

            // Clean up
            splashBtn.removeEventListener('click', handleSplashClick);
            splashBtn.removeEventListener('touchend', handleSplashClick);
            window.removeEventListener('keydown', handleSplashKey);
        };

        splashBtn.addEventListener('click', handleSplashClick);
        splashBtn.addEventListener('touchend', handleSplashClick);

        // Also allow Enter/Space to proceed
        const handleSplashKey = (e) => {
            if (e.code === 'Space' || e.code === 'Enter') {
                e.preventDefault();
                handleSplashClick();
            }
        };
        window.addEventListener('keydown', handleSplashKey);
    }

    /**
     * Spawn enemies in the room based on level
     */
    spawnEnemies() {
        this.enemies = [];
        this.boss = null;
        this.bossSpawned = false;
        this.levelComplete = false;
        this.enemiesKilledInLevel = 0;

        // Spawn ghosts from past deaths
        const roomWidth = this.currentRoom ? this.currentRoom.width : 1600;
        this.ghostSystem.spawnGhostsForLevel(this.currentLevel, roomWidth, this.passives);

        // Calculate enemy count based on level
        this.maxEnemiesInLevel = Math.max(1, Math.round(
            (3 + Math.floor(this.currentLevel * 1.5)) *
            this.passives.getEnemyCountMultiplier(this.getRoomId())
        ));

        // Generate enemy positions spread across the room
        const startX = 300;
        const spacing = (roomWidth - 400) / this.maxEnemiesInLevel;

        // Get platforms for vertical enemy placement
        const validPlatforms = this.currentRoom
            ? this.currentRoom.getPerches().filter(p => p.y > 200 && p.x > 250)
            : [];

        for (let i = 0; i < this.maxEnemiesInLevel; i++) {
            let x = startX + i * spacing + Utils.random(-50, 50);
            let y;

            // 40% chance to spawn on a platform for verticality (if platforms exist)
            if (validPlatforms.length > 0 && Math.random() < 0.4) {
                const platform = validPlatforms[Utils.randomInt(0, validPlatforms.length - 1)];
                x = platform.x + Utils.random(20, platform.width - 20);
                y = platform.y - 40; // Spawn on top of platform
            } else {
                // Ground level spawns with some variation
                y = Utils.random(480, 520);
            }

            // Pick archetype: drones are the backbone, specialists mix in
            // as the simulation adapts (wasp lv3+, arc lv4+, aegis lv6+)
            const unlocked = [];
            if (this.currentLevel >= 3) unlocked.push('wasp');
            if (this.currentLevel >= 4) unlocked.push('arc');
            if (this.currentLevel >= 6) unlocked.push('aegis');
            let archetype = 'drone';
            if (unlocked.length > 0 && Math.random() < 0.45) {
                archetype = unlocked[Utils.randomInt(0, unlocked.length - 1)];
            }

            // Wasps spawn airborne
            if (archetype === 'wasp') {
                y = Utils.random(180, 380);
            }

            const enemy = new Enemy(x, y, archetype);

            // Scale enemy stats with level
            // Health climbs fastest (it has to keep up with weapon tiers,
            // blade tiers and protocols), damage steadily, speed only gently
            const depth = (this.currentLevel - 1) * this.passives.getAdaptationMultiplier();
            const levelMultiplier = 1 + depth * 0.25 + depth * depth * 0.045;
            enemy.health = Math.floor(enemy.health * levelMultiplier);
            enemy.maxHealth = enemy.health;
            enemy.damage = Math.floor(enemy.damage * (1 + depth * 0.14));
            enemy.speed = enemy.speed * (1 + depth * 0.05);
            if (enemy.shieldMax > 0) {
                enemy.shieldHealth = Math.floor(enemy.shieldHealth * levelMultiplier);
                enemy.shieldMax = enemy.shieldHealth;
            }

            this.enemies.push(enemy);
        }

        // Elites: one likely per room from level 4, a possible second from level 8
        if (this.currentLevel >= 4 && this.enemies.length > 0) {
            if (Math.random() < 0.6) {
                this.makeElite(this.enemies[Utils.randomInt(0, this.enemies.length - 1)]);
            }
            if (this.currentLevel >= 8 && Math.random() < 0.35) {
                const candidates = this.enemies.filter(e => !e.elite);
                if (candidates.length > 0) {
                    this.makeElite(candidates[Utils.randomInt(0, candidates.length - 1)]);
                }
            }
        }
    }

    /**
     * Spawn interactable objects in the room
     */
    spawnInteractables() {
        this.interactables = [];

        const roomWidth = this.currentRoom ? this.currentRoom.width : 1600;
        const floorY = this.currentRoom ? this.currentRoom.floorY : 688;
        const placedPositions = []; // Track placed interactables to prevent overlap
        const minSpacing = 80; // Minimum spacing between interactables

        // Helper to find non-overlapping X position
        const findValidX = (minX, maxX, y, itemWidth = 48) => {
            let attempts = 0;
            let x;
            do {
                x = this.currentRoom
                    ? this.currentRoom.findFloorX(minX, maxX, itemWidth)
                    : Utils.random(minX, maxX);
                const overlaps = placedPositions.some(pos =>
                    Math.abs(pos.x - x) < minSpacing && Math.abs(pos.y - y) < 50
                );
                if (!overlaps) {
                    placedPositions.push({ x, y });
                    return x;
                }
                attempts++;
            } while (attempts < 15);
            // If no valid position found, return anyway (rare edge case)
            placedPositions.push({ x, y });
            return x;
        };

        // Spawn ground level chests
        const chestCount = Utils.randomInt(1, 2);
        for (let i = 0; i < chestCount; i++) {
            const y = floorY - 36;
            const x = findValidX(250, roomWidth - 200, y);
            const chest = new Interactable(x, y, 'chest');
            this.interactables.push(chest);
        }

        // Spawn elevated chests on platforms (better drops to incentivize platforming)
        const elevatedChestCount = Utils.randomInt(1, 2);
        const perches = this.currentRoom
            ? this.currentRoom.getPerches(70).filter(p => p.y < 450)
            : [];
        for (let i = 0; i < elevatedChestCount && perches.length > 0; i++) {
            const perch = perches.splice(Utils.randomInt(0, perches.length - 1), 1)[0];
            this.interactables.push(new Interactable(
                perch.x + perch.width / 2 - 24, perch.y - 36, 'elevated_chest'
            ));
        }

        // Spawn a terminal with lore
        if (Math.random() > 0.5) {
            const y = floorY - 48;
            const x = findValidX(400, roomWidth - 400, y);
            const terminal = new Interactable(x, y, 'terminal');
            this.interactables.push(terminal);
        }

        // Spawn a health station occasionally
        if (Math.random() > 0.7) {
            const y = floorY - 56;
            const x = findValidX(300, roomWidth - 300, y);
            const healthStation = new Interactable(x, y, 'health_station');
            this.interactables.push(healthStation);
        }

        // Spawn a cycle node
        if (Math.random() > 0.6) {
            const y = floorY - 36;
            const x = findValidX(500, roomWidth - 500, y);
            const cycleNode = new Interactable(x, y, 'cycle_node');
            this.interactables.push(cycleNode);
        }

        // Spawn health potions (2-4 per level)
        const potionCount = Utils.randomInt(2, 4);
        for (let i = 0; i < potionCount; i++) {
            const y = floorY - 28;
            const x = findValidX(250, roomWidth - 150, y);
            const potion = new Interactable(x, y, 'health_potion', { healAmount: 25 });
            this.interactables.push(potion);
        }
    }

    /**
     * Spawn boss for current level
     */
    spawnBoss() {
        if (this.bossSpawned) return;

        this.bossSpawned = true;

        // Get boss name from Boss class for consistency
        const bossName = Boss.getNameForLevel(this.currentLevel);

        // Special epic intro for final boss (level 12 - CORRUPTED CORE)
        if (this.currentLevel === 12) {
            this.spawnFinalBoss(bossName);
            return;
        }

        // Show boss warning and play warning sound
        this.hud.showBossWarning(bossName);
        this.audio.playBossWarning();

        // Switch to boss music
        this.audio.startBossMusic();

        // Trigger intense kanji rain effect
        this.renderer.triggerBossKanjiRain(180); // 3 seconds of matrix rain

        // Camera shake
        this.camera.addShake(10, 60);
        this.renderer.flash(GAME_CONFIG.COLORS.MAGENTA, 0.5);

        // Spawn boss after warning animation
        this.later(() => {
            const roomWidth = this.currentRoom ? this.currentRoom.width : 1600;
            const bossX = roomWidth - 200;
            const bossY = 400;

            this.boss = new Boss(bossX, bossY, this.currentLevel);
            this.boss.name = bossName;
            this.bossStartTime = Date.now(); // Track when boss fight begins
            this.damageTakenDuringBoss = false; // Track for damageless boss kill
            this.hud.addMessage(`THREAT DETECTED: ${this.boss.name}`, 'warning');
            this.voiceSystem.onBossSpawn(false);
        }, 120);
    }

    /**
     * Epic intro sequence for the final boss - CORRUPTED CORE
     */
    spawnFinalBoss(bossName) {
        // Pause gameplay during intro
        this.isPaused = true;
        this.finalBossIntroActive = true;
        this.finalBossIntroPhase = 0;
        this.finalBossIntroTimer = 0;

        // Stop current music
        this.audio.stopMusic();

        // Trigger epic kanji rain for entire intro (longer duration)
        this.renderer.triggerBossKanjiRain(480); // 8 seconds of intense matrix rain

        // Phase 1: Screen goes dark with static
        this.renderer.glitch(3, 120);
        this.camera.addShake(5, 180);

        // Play ominous warning
        this.audio.playBossWarning();

        // Start the cinematic intro sequence
        this.finalBossIntroSequence = [
            { delay: 0, action: () => {
                this.hud.addMessage('◈ SYSTEM ALERT ◈', 'warning');
            }},
            { delay: 60, action: () => {
                this.renderer.flash('#ff0044', 0.8);
                this.camera.addShake(15, 30);
            }},
            { delay: 120, action: () => {
                this.hud.addMessage('CORE BREACH DETECTED', 'warning');
            }},
            { delay: 180, action: () => {
                this.renderer.glitch(5, 60);
                this.camera.addShake(20, 45);
            }},
            { delay: 240, action: () => {
                this.hud.addMessage('THE SIMULATION IS FIGHTING BACK', 'warning');
            }},
            { delay: 360, action: () => {
                this.renderer.flash('#ff0044', 1.0);
                this.camera.addShake(25, 60);
                this.audio.playBossWarning();
            }},
            { delay: 420, action: () => {
                // Show epic boss title
                this.finalBossIntroPhase = 1; // Show title card
            }},
            { delay: 600, action: () => {
                // Spawn the boss
                const roomWidth = this.currentRoom ? this.currentRoom.width : 1600;
                const bossX = roomWidth / 2 - 50;
                const bossY = 100;

                this.boss = new Boss(bossX, bossY, this.currentLevel);
                this.boss.name = bossName;
                this.boss.isFinalBoss = true;
                this.bossStartTime = Date.now(); // Track when final boss fight begins
                this.damageTakenDuringBoss = false; // Track for damageless boss kill

                // Play final boss voice lines
                this.voiceSystem.onBossSpawn(true);

                // Boss descends from above
                this.boss.isEntering = true;
                this.boss.entryTimer = 120;

                // Start boss music
                this.audio.startBossMusic();

                this.renderer.flash('#ff0044', 0.6);
                this.camera.addShake(30, 90);
            }},
            { delay: 720, action: () => {
                // End intro
                this.finalBossIntroActive = false;
                this.finalBossIntroPhase = 0;
                this.isPaused = false;
                this.hud.addMessage(`◈ ${bossName} ◈`, 'warning');
            }}
        ];

        this.finalBossIntroIndex = 0;
    }

    /**
     * Update final boss intro sequence
     */
    updateFinalBossIntro() {
        if (!this.finalBossIntroSequence) return;

        this.finalBossIntroTimer++;

        // Process sequence events
        while (this.finalBossIntroIndex < this.finalBossIntroSequence.length) {
            const event = this.finalBossIntroSequence[this.finalBossIntroIndex];
            if (this.finalBossIntroTimer >= event.delay) {
                event.action();
                this.finalBossIntroIndex++;
            } else {
                break;
            }
        }
    }

    /**
     * Render final boss intro overlay - BORDERLANDS STYLE
     */
    renderFinalBossIntro(ctx) {
        if (!this.finalBossIntroActive) return;

        ctx.save();

        const introProgress = Math.min(this.finalBossIntroTimer / 60, 1); // 0-1 over 1 second
        const titleCardProgress = Math.max(0, Math.min((this.finalBossIntroTimer - 30) / 90, 1));

        // === ZOOM EFFECT ON BOSS ===
        if (this.boss && this.finalBossIntroPhase >= 1) {
            // Calculate zoom center on boss
            const bossScreenPos = this.camera.worldToScreen(
                this.boss.x + this.boss.width / 2,
                this.boss.y + this.boss.height / 2
            );

            // Zoom factor (starts at 1, zooms to 1.5, then back)
            let zoomFactor = 1;
            if (this.finalBossIntroTimer < 60) {
                zoomFactor = 1 + (this.finalBossIntroTimer / 60) * 0.5;
            } else if (this.finalBossIntroTimer < 150) {
                zoomFactor = 1.5;
            } else {
                zoomFactor = 1.5 - ((this.finalBossIntroTimer - 150) / 60) * 0.5;
            }
            zoomFactor = Math.max(1, zoomFactor);

            // Apply zoom transform (stored for use by camera)
            this.bossIntroZoom = zoomFactor;
            this.bossIntroFocusX = bossScreenPos.x;
            this.bossIntroFocusY = bossScreenPos.y;
        }

        // === DARK VIGNETTE ===
        const vignetteGradient = ctx.createRadialGradient(
            this.canvas.width / 2, this.canvas.height / 2, 50,
            this.canvas.width / 2, this.canvas.height / 2, this.canvas.width * 0.7
        );
        vignetteGradient.addColorStop(0, 'rgba(0, 0, 0, 0)');
        vignetteGradient.addColorStop(0.5, 'rgba(10, 0, 0, 0.3)');
        vignetteGradient.addColorStop(1, 'rgba(20, 0, 0, 0.8)');
        ctx.fillStyle = vignetteGradient;
        ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

        // === GLITCH SCAN LINES ===
        if (Math.random() > 0.6) {
            ctx.fillStyle = `rgba(255, 0, 68, ${0.2 + Math.random() * 0.3})`;
            const lineY = Math.random() * this.canvas.height;
            ctx.fillRect(0, lineY, this.canvas.width, 1 + Math.random() * 4);
        }

        // === BORDERLANDS TITLE CARD (Upper Right) ===
        if (this.finalBossIntroPhase === 1 && titleCardProgress > 0) {
            const cardX = this.canvas.width - 50;
            const cardY = 80;

            // Slide-in effect
            const slideOffset = (1 - titleCardProgress) * 400;

            ctx.save();
            ctx.translate(slideOffset, 0);

            // === HORIZONTAL LINES (Borderlands style) ===
            const lineWidth = 350;

            // Top decorative line
            ctx.strokeStyle = '#ff0044';
            ctx.lineWidth = 3;
            ctx.shadowColor = '#ff0044';
            ctx.shadowBlur = 15;
            ctx.beginPath();
            ctx.moveTo(cardX - lineWidth, cardY - 40);
            ctx.lineTo(cardX + 20, cardY - 40);
            ctx.stroke();

            // Bottom decorative line
            ctx.beginPath();
            ctx.moveTo(cardX - lineWidth - 50, cardY + 80);
            ctx.lineTo(cardX + 20, cardY + 80);
            ctx.stroke();

            // === BOSS TYPE / CLASS ===
            ctx.textAlign = 'right';
            ctx.font = 'bold 14px "Courier New", monospace';
            ctx.fillStyle = '#ff0044';
            ctx.shadowColor = '#ff0044';
            ctx.shadowBlur = 10;
            ctx.fillText('◈ FINAL BOSS ◈', cardX, cardY - 20);

            // === MAIN BOSS NAME (BIG & BLOCKY) ===
            ctx.font = 'bold 52px "Courier New", monospace';
            ctx.fillStyle = '#ffffff';
            ctx.shadowColor = '#ff0044';
            ctx.shadowBlur = 30;

            // Glitch offset effect
            const glitchX = Math.random() > 0.9 ? (Math.random() - 0.5) * 6 : 0;
            const glitchY = Math.random() > 0.9 ? (Math.random() - 0.5) * 4 : 0;

            // Red shadow layer (offset)
            ctx.fillStyle = '#ff0044';
            ctx.fillText('CORRUPTED', cardX + 3 + glitchX, cardY + 25 + glitchY);
            ctx.fillText('CORE', cardX + 3 + glitchX, cardY + 75 + glitchY);

            // White main text
            ctx.fillStyle = '#ffffff';
            ctx.shadowBlur = 20;
            ctx.fillText('CORRUPTED', cardX, cardY + 22);
            ctx.fillText('CORE', cardX, cardY + 72);

            // === SUBTITLE / TITLE ===
            ctx.font = 'bold 16px "Courier New", monospace';
            ctx.fillStyle = '#ff00aa';
            ctx.shadowColor = '#ff00aa';
            ctx.shadowBlur = 15;
            ctx.fillText('THE HEART OF THE SIMULATION', cardX, cardY + 100);

            // === THREAT LEVEL BADGE ===
            const badgeY = cardY + 130;
            const badgeWidth = 200;

            // Badge background
            ctx.fillStyle = 'rgba(255, 0, 68, 0.3)';
            ctx.fillRect(cardX - badgeWidth, badgeY, badgeWidth, 25);

            // Badge border
            ctx.strokeStyle = '#ff0044';
            ctx.lineWidth = 2;
            ctx.strokeRect(cardX - badgeWidth, badgeY, badgeWidth, 25);

            // Badge text
            const warnPulse = Math.sin(this.finalBossIntroTimer / 8) > 0 ? 1 : 0.6;
            ctx.font = 'bold 12px "Courier New", monospace';
            ctx.fillStyle = `rgba(255, 255, 255, ${warnPulse})`;
            ctx.fillText('▲ THREAT LEVEL: MAXIMUM ▲', cardX - 10, badgeY + 17);

            ctx.restore();
        }

        // === DRAMATIC FLASH on phase transition ===
        if (this.finalBossIntroTimer > 25 && this.finalBossIntroTimer < 35) {
            const flashIntensity = 1 - Math.abs(this.finalBossIntroTimer - 30) / 5;
            ctx.fillStyle = `rgba(255, 0, 68, ${flashIntensity * 0.5})`;
            ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
        }

        // === CORNER BRACKETS (cinematic framing) ===
        ctx.strokeStyle = '#ff0044';
        ctx.lineWidth = 3;
        ctx.shadowColor = '#ff0044';
        ctx.shadowBlur = 10;
        const bracketSize = 40;
        const margin = 30;

        // Top-left
        ctx.beginPath();
        ctx.moveTo(margin, margin + bracketSize);
        ctx.lineTo(margin, margin);
        ctx.lineTo(margin + bracketSize, margin);
        ctx.stroke();

        // Top-right
        ctx.beginPath();
        ctx.moveTo(this.canvas.width - margin - bracketSize, margin);
        ctx.lineTo(this.canvas.width - margin, margin);
        ctx.lineTo(this.canvas.width - margin, margin + bracketSize);
        ctx.stroke();

        // Bottom-left
        ctx.beginPath();
        ctx.moveTo(margin, this.canvas.height - margin - bracketSize);
        ctx.lineTo(margin, this.canvas.height - margin);
        ctx.lineTo(margin + bracketSize, this.canvas.height - margin);
        ctx.stroke();

        // Bottom-right
        ctx.beginPath();
        ctx.moveTo(this.canvas.width - margin - bracketSize, this.canvas.height - margin);
        ctx.lineTo(this.canvas.width - margin, this.canvas.height - margin);
        ctx.lineTo(this.canvas.width - margin, this.canvas.height - margin - bracketSize);
        ctx.stroke();

        ctx.restore();
    }

    /**
     * Handle level completion
     */
    completeLevel() {
        if (this.levelComplete) return;

        this.levelComplete = true;

        // Store the level we just completed BEFORE incrementing
        const completedLevel = this.currentLevel;

        // Track level completion time in run stats
        if (this.runStats && this.levelStartTime) {
            this.runStats.recordLevelComplete(completedLevel, this.levelStartTime);
            this.levelStartTime = Date.now(); // Reset for next level
        }

        // Record room clear for PARADOX unlock tracking
        this.characterSystem.recordRoomClear(this.getRoomId());
        this.passives.onBossKilled();
        this.achievements.checkMeta(this);

        // Check for game victory (beat level 12 - CORRUPTED CORE)
        const FINAL_LEVEL = 12;
        if (completedLevel >= FINAL_LEVEL) {
            // Player beat the game! Enter victory wait state (prevents pausing)
            this.victoryWaiting = true;
            this.achievements.unlock('victory', this);
            this.hud.addMessage('◈ SIMULATION COLLAPSE IMMINENT ◈', 'warning');

            this.later(() => {
                try {
                    this.victoryWaiting = false;
                    this.showVictoryScreen(completedLevel);
                } catch (e) {
                    console.error('Victory screen error:', e);
                    // Fallback - at least return to menu
                    this.returnToMainMenu();
                }
            }, 180);
            return;
        }

        this.currentLevel++;
        this.roomNumber++;

        // Zone progression every 3 levels
        if (this.currentLevel % 3 === 1 && this.currentLevel > 1) {
            // Judge the zone just completed (no-hit / speedrun achievements)
            if (!this.damageTakenInZone) {
                this.achievements.unlock('no_hit_zone', this);
            }
            if (this.zoneStartTime && (Date.now() - this.zoneStartTime) < 240000) {
                this.achievements.unlock('speedrun_zone', this);
            }
            this.damageTakenInZone = false;
            this.zoneStartTime = Date.now();

            this.currentZoneIndex = Math.min(this.currentZoneIndex + 1, this.zones.length - 1);
            this.currentZone = this.zones[this.currentZoneIndex];
            // Voice line for entering new zone
            this.voiceSystem.onZoneEnter(this.currentZoneIndex);
            this.achievements.checkMeta(this);
        }

        // Bonus cycles for completing level (tracked for summary, no HUD spam)
        const levelBonus = 100 + completedLevel * 25;
        this.cycles.gain(levelBonus);
        this.trackReward('cycles', { amount: levelBonus });

        // Second Wind upgrade - heal after boss
        if (this.upgradeSystem.hasUpgrade('second_wind')) {
            const healAmount = Math.floor(this.player.maxHealth * 0.30);
            this.player.health = Math.min(this.player.health + healAmount, this.player.maxHealth);
        }

        // Show combined level complete + upgrade screen after delay for orb collection
        this.later(() => {
            this.showLevelCompleteWithUpgrades(completedLevel);
        }, 180);  // 3 seconds to collect boss drops
    }

    /**
     * Show combined level complete summary with weapon upgrade selection
     */
    showLevelCompleteWithUpgrades(completedLevel) {
        // Get weapon upgrade options
        this.currentWeaponChoices = this.weaponSystem.getUpgradeOptions();
        const allMaxed = this.currentWeaponChoices.every(opt => opt.isMaxed);

        this.showingUpgrades = !allMaxed;
        this.isPaused = true;
        this.levelTransition = true;
        const armedAt = performance.now() + 350; // ignore clicks still in flight from combat

        const modal = document.getElementById('upgrade-modal');
        const choicesContainer = document.getElementById('upgrade-choices');
        const title = modal.querySelector('.upgrade-title');
        const subtitle = modal.querySelector('.modal-subtitle');

        if (title) title.textContent = 'LEVEL COMPLETE';
        if (subtitle) subtitle.textContent = `// LEVEL ${completedLevel} CLEARED`;

        // Get current blade info
        const bladeTier = this.bladeEvolution.getCurrentTier();
        const rewards = this.levelRewards || this.createEmptyLevelRewards();

        // Build level rewards summary
        let rewardLines = [];
        if (rewards.killsThisLevel > 0) {
            rewardLines.push(`<span style="color: #ff00aa;">+${rewards.killsThisLevel} KILLS</span>`);
        }
        if (rewards.cyclesEarned > 0) {
            rewardLines.push(`<span style="color: #ffff00;">+${rewards.cyclesEarned} CYCLES</span>`);
        }
        if (rewards.xpGained > 0) {
            rewardLines.push(`<span style="color: #00f0ff;">+${rewards.xpGained} BLADE XP</span>`);
        }
        rewards.bladeEvolutions.forEach(tier => {
            rewardLines.push(`<span style="color: #00ff88;">BLADE EVOLVED: ${tier}</span>`);
        });
        rewards.abilitiesUnlocked.forEach(ability => {
            rewardLines.push(`<span style="color: #ff00aa;">NEW ABILITY: ${ability}</span>`);
        });

        const rewardsHtml = rewardLines.length > 0
            ? `<div style="background: rgba(0,0,0,0.3); border: 1px solid rgba(0,240,255,0.2); padding: 10px 15px; margin-bottom: 15px; text-align: center;">
                <div style="font-size: 10px; color: rgba(255,255,255,0.5); letter-spacing: 2px; margin-bottom: 8px;">LEVEL REWARDS</div>
                <div style="display: flex; flex-wrap: wrap; justify-content: center; gap: 10px 20px; font-size: 13px;">
                    ${rewardLines.join('')}
                </div>
               </div>`
            : '';

        // Build stats section
        const statsHtml = `
            <div class="level-stats-header" style="text-align: center; margin-bottom: 15px;">
                <div style="display: flex; justify-content: center; gap: 30px; margin-bottom: 10px;">
                    <div class="summary-stat">
                        <div style="font-size: 10px; color: rgba(255,255,255,0.5); letter-spacing: 2px;">LEVEL</div>
                        <div style="font-size: 22px; color: #00f0ff; font-weight: bold;">${completedLevel}</div>
                    </div>
                    <div class="summary-stat">
                        <div style="font-size: 10px; color: rgba(255,255,255,0.5); letter-spacing: 2px;">TOTAL KILLS</div>
                        <div style="font-size: 22px; color: #ff00aa; font-weight: bold;">${this.totalKills}</div>
                    </div>
                    <div class="summary-stat">
                        <div style="font-size: 10px; color: rgba(255,255,255,0.5); letter-spacing: 2px;">CYCLES</div>
                        <div style="font-size: 22px; color: #ffff00; font-weight: bold;">${this.cycles.getCycles()}</div>
                    </div>
                    <div class="summary-stat">
                        <div style="font-size: 10px; color: rgba(255,255,255,0.5); letter-spacing: 2px;">BLADE</div>
                        <div style="font-size: 13px; color: ${bladeTier.color}; font-weight: bold;">${bladeTier.name}</div>
                    </div>
                </div>
                ${rewardsHtml}
            </div>
        `;

        // Clear and add stats
        choicesContainer.innerHTML = statsHtml;

        if (allMaxed) {
            // All weapons maxed - just show continue button
            choicesContainer.innerHTML += `
                <div style="text-align: center; padding: 20px;">
                    <div style="font-size: 24px; color: #ffff00; margin-bottom: 10px;">ALL WEAPONS MAXED</div>
                    <div style="font-size: 14px; color: #00f0ff; margin-bottom: 20px;">Your arsenal is complete!</div>
                    <button id="continue-level-btn" class="start-btn" style="padding: 15px 40px;">
                        <span class="btn-text">CONTINUE</span>
                    </button>
                    <div style="margin-top: 10px; font-size: 11px; color: rgba(255,255,255,0.3);">Press SPACE to continue</div>
                </div>
            `;

            modal.classList.remove('hidden');

            const handleContinue = () => {
                if (performance.now() < armedAt) return;
                window.removeEventListener('keydown', handleContinueKey);
                this.showProtocolChoices();
            };

            const handleContinueKey = (e) => {
                if (e.repeat) return;
                if (e.code === 'Space' || e.code === 'Enter') {
                    e.preventDefault();
                    handleContinue();
                }
            };

            document.getElementById('continue-level-btn').addEventListener('click', handleContinue);
            window.addEventListener('keydown', handleContinueKey);
        } else {
            // Add upgrade selection header
            choicesContainer.innerHTML += `
                <div style="text-align: center; margin-bottom: 15px; padding-top: 10px; border-top: 1px solid rgba(0,240,255,0.2);">
                    <div style="font-size: 14px; color: #00f0ff; letter-spacing: 2px;">CHOOSE WEAPON TO UPGRADE</div>
                </div>
                <div id="weapon-choices" style="display: flex; gap: 15px; justify-content: center; flex-wrap: wrap;"></div>
            `;

            const weaponContainer = choicesContainer.querySelector('#weapon-choices');

            // Create weapon upgrade cards
            this.currentWeaponChoices.forEach((option, index) => {
                const card = document.createElement('div');
                card.className = 'upgrade-card weapon-upgrade';
                card.style.setProperty('--upgrade-color', option.color);

                if (option.isMaxed) {
                    card.innerHTML = `
                        <span class="upgrade-rarity legendary">MAX LEVEL</span>
                        <div class="upgrade-icon">⚔</div>
                        <div class="upgrade-name">${option.currentTier.name}</div>
                        <div class="upgrade-description">${option.weaponName} - MAXED</div>
                        <div class="upgrade-effects">
                            <div class="upgrade-positive">LASER UNLOCKED</div>
                        </div>
                    `;
                    card.classList.add('maxed');
                } else {
                    const isLaserNext = option.nextTier.isLaser;
                    card.innerHTML = `
                        <span class="upgrade-rarity ${isLaserNext ? 'legendary' : 'uncommon'}">LV${option.currentLevel} → LV${option.nextLevel}</span>
                        <div class="upgrade-icon">⚔</div>
                        <div class="upgrade-name">${option.nextTier.name}</div>
                        <div class="upgrade-description">${option.weaponName}</div>
                        <div class="upgrade-effects">
                            <div class="upgrade-positive">DMG: ${(option.currentTier.damage * 100).toFixed(0)}% → ${(option.nextTier.damage * 100).toFixed(0)}%</div>
                            <div class="upgrade-positive">SPD: ${(option.currentTier.speed * 100).toFixed(0)}% → ${(option.nextTier.speed * 100).toFixed(0)}%</div>
                            ${isLaserNext ? '<div class="upgrade-positive laser-unlock">LASER SWORD!</div>' : ''}
                        </div>
                        <span class="upgrade-key">${index + 1}</span>
                    `;
                    card.addEventListener('click', () => {
                        if (performance.now() >= armedAt) this.selectWeaponUpgrade(index);
                    });
                }

                weaponContainer.appendChild(card);
            });

            modal.classList.remove('hidden');

            // Setup keyboard listener
            this.upgradeKeyHandler = (e) => {
                if (!this.showingUpgrades || e.repeat || performance.now() < armedAt) return;
                if (e.key === '1' || e.key === '2' || e.key === '3') {
                    const index = parseInt(e.key) - 1;
                    if (index < this.currentWeaponChoices.length && !this.currentWeaponChoices[index].isMaxed) {
                        this.selectWeaponUpgrade(index);
                    }
                }
            };
            window.addEventListener('keydown', this.upgradeKeyHandler);
        }

        this.audio.playUIClick();
    }

    /**
     * Select a weapon upgrade
     */
    selectWeaponUpgrade(index) {
        // Guard against double selection or invalid state
        if (!this.showingUpgrades) return;
        if (index >= this.currentWeaponChoices.length) return;

        const option = this.currentWeaponChoices[index];

        // Ignore maxed weapons
        if (option.isMaxed) return;

        // Immediately mark as not showing to prevent double selection
        this.showingUpgrades = false;

        // Remove keyboard listener immediately
        if (this.upgradeKeyHandler) {
            window.removeEventListener('keydown', this.upgradeKeyHandler);
            this.upgradeKeyHandler = null;
        }

        // Apply the weapon upgrade
        const result = this.weaponSystem.upgradeWeapon(option.slotIndex);

        if (result.success) {
            // Flash effect
            this.renderer.flash(result.newTier.color, 0.5);
            this.camera.addShake(5, 15);

            // Check if weapon is now maxed (laser unlocked!)
            if (result.newTier.isLaser) {
                // Show celebration modal
                this.showWeaponMaxedCelebration(option.weaponName, result.newTier);
                return; // Don't proceed to next level yet - celebration will handle it
            }
        }

        // Then pick a protocol, which leads into the next level
        this.showProtocolChoices(result.success ? result.newTier.name : null);
    }

    /**
     * Protocol draft: pick one of three run-long upgrades (the build-defining
     * choice of each level), reroll for cycles, or skip for a repair.
     */
    showProtocolChoices(upgradedWeapon = null) {
        const modal = document.getElementById('upgrade-modal');
        const container = document.getElementById('upgrade-choices');
        const title = modal.querySelector('.upgrade-title');
        const subtitle = modal.querySelector('.modal-subtitle');
        const hint = modal.querySelector('.upgrade-hint');

        const armedAt = performance.now() + 250;
        const rerollCost = 100 + this.rerollCount * 75;
        const choices = this.upgradeSystem.getRandomChoices(3);
        let done = false;

        if (title) title.textContent = 'INSTALL PROTOCOL';
        if (subtitle) {
            subtitle.textContent = upgradedWeapon
                ? `// ${upgradedWeapon} READY — LEVEL ${this.currentLevel} NEXT`
                : `// LEVEL ${this.currentLevel} NEXT — ${this.currentZone}`;
        }
        if (hint) hint.textContent = 'Press 1, 2, 3 to install · R to reroll · X to skip';

        const line = (cls, text) => `<div class="${cls}">${text}</div>`;
        container.innerHTML = choices.map((u, i) => {
            const owned = this.upgradeSystem.getStacks(u.id);
            return `
                <div class="upgrade-card" data-choice="${i}" style="--upgrade-color: ${u.color}">
                    <span class="upgrade-rarity ${u.rarity}">${u.rarity}</span>
                    <div class="upgrade-icon">${u.icon}</div>
                    <div class="upgrade-name">${u.name}${owned ? ` (x${owned + 1})` : ''}</div>
                    <div class="upgrade-description">${u.description}</div>
                    <div class="upgrade-effects">
                        ${u.positive.map(t => line('upgrade-positive', t)).join('')}
                        ${u.negative.map(t => line('upgrade-negative', t)).join('')}
                    </div>
                    <span class="upgrade-key">${i + 1}</span>
                </div>`;
        }).join('') + `
            <div class="protocol-actions">
                <button class="protocol-btn" id="protocol-reroll" ${this.cycles.getCycles() > rerollCost ? '' : 'disabled'}>
                    REROLL — ${rerollCost} of ${this.cycles.getCycles()} CYCLES
                </button>
                <button class="protocol-btn" id="protocol-skip">SKIP — REPAIR 40%</button>
            </div>`;
        modal.classList.remove('hidden');

        const close = () => {
            done = true;
            window.removeEventListener('keydown', onKey);
        };
        const proceed = () => {
            close();
            modal.classList.add('hidden');
            if (hint) hint.textContent = 'Click to select or press 1, 2, 3';
            this.nextLevel();
        };
        const pick = (index) => {
            if (done || performance.now() < armedAt || !choices[index]) return;
            const upgrade = choices[index];
            this.upgradeSystem.applyUpgrade(upgrade, this);
            if (this.runStats) this.runStats.recordUpgrade();
            this.audio.playLevelUp();
            this.renderer.flash(upgrade.color, 0.5);
            this.hud.addMessage(`PROTOCOL INSTALLED: ${upgrade.name}`, 'evolution');
            proceed();
        };
        const reroll = () => {
            if (done || this.cycles.getCycles() <= rerollCost) return;
            this.cycles.spend(rerollCost, 'purchase');
            this.rerollCount++;
            this.audio.playUIClick();
            close();
            this.showProtocolChoices(upgradedWeapon);
        };
        const skip = () => {
            if (done || performance.now() < armedAt) return;
            const player = this.player;
            player.health = Math.min(player.maxHealth, player.health + player.maxHealth * 0.4);
            this.audio.playUIClick();
            proceed();
        };
        const onKey = (e) => {
            if (e.repeat) return;
            if (e.key === '1' || e.key === '2' || e.key === '3') pick(Number(e.key) - 1);
            else if (e.code === 'KeyR') reroll();
            else if (e.code === 'KeyX') skip();
        };

        container.querySelectorAll('[data-choice]').forEach(card => {
            card.addEventListener('click', () => pick(Number(card.dataset.choice)));
        });
        document.getElementById('protocol-reroll').addEventListener('click', reroll);
        document.getElementById('protocol-skip').addEventListener('click', skip);
        window.addEventListener('keydown', onKey);
        this.audio.playUIClick();
    }

    /**
     * Show victory screen - player beat the game!
     * EPIC Mario Party-style celebration!
     */
    showVictoryScreen(finalLevel) {
        console.log('=== VICTORY SCREEN START ===');
        console.log('Starting victory screen for level', finalLevel);

        this.state = 'victory';
        this.isPaused = false; // Don't pause during victory - let the celebration run!

        // Stop gameplay music
        try {
            this.audio.stopMusic();
        } catch (e) {
            console.warn('Could not stop music:', e);
        }

        // Calculate final stats with defensive defaults
        let totalTime = 0;
        let minutes = 0;
        let seconds = 0;
        let finalCycles = 0;
        let bladeTier = { name: 'BASIC', color: '#00f0ff' };
        let char = { name: 'UNKNOWN' };

        try {
            totalTime = Math.floor((Date.now() - (this.runStartTime || Date.now())) / 1000);
            minutes = Math.floor(totalTime / 60);
            seconds = totalTime % 60;
            finalCycles = this.cycles?.getCycles() || 0;
            bladeTier = this.bladeEvolution?.getCurrentTier() || bladeTier;
            char = this.characterSystem?.getSelected() || char;
        } catch (e) {
            console.warn('Error calculating stats:', e);
        }

        this.passives.onVictory();
        this.metaProgression.awardDataCores(finalLevel, this.totalKills, this.runBossKills);
        this.metaProgression.dataCores += 300; // escape bonus
        this.metaProgression.saveToStorage();

        // End run stats and submit to all applicable leaderboards
        let leaderboardResults = { submissions: [], newRecords: [] };
        try {
            // Set final cycles in stats
            this.finalizeRunStats();

            // End the run (completed = true)
            const runSummary = this.runStats.endRun(true, finalLevel);

            // Submit to all applicable leaderboards
            leaderboardResults = this.leaderboard.submitRun(runSummary);

            // Show new records
            if (leaderboardResults.newRecords.length > 0) {
                setTimeout(() => {
                    this.hud.addMessage(`NEW RECORD: ${leaderboardResults.newRecords[0]}!`, 'evolution');
                }, 1500);
            }

            console.log('[VICTORY] Leaderboard results:', leaderboardResults);
        } catch (e) {
            console.warn('Leaderboard submission failed:', e);
        }

        // Record win for character unlock tracking
        try {
            this.characterSystem.recordWin(char.id, totalTime);

            // Play victory voice lines (secret ending if playing as AXIOM)
            const isSecretEnding = char.id === 'axiom';
            this.voiceSystem.onVictory(isSecretEnding);
            if (isSecretEnding) this.achievements.unlock('secret_ending', this);

            // Also update cumulative stats
            const newUnlocks = this.characterSystem.updateStats({
                level: finalLevel,
                kills: this.totalKills,
                cyclesCollected: Math.floor(this.cycles.totalGained),
                killStreak: this.highestKillStreak,
                bossKills: this.runBossKills
            });

            // Notify about any new character unlocks
            if (newUnlocks && newUnlocks.length > 0) {
                setTimeout(() => {
                    for (const newChar of newUnlocks) {
                        this.hud.addMessage(`NEW CHARACTER UNLOCKED: ${newChar.name}!`, 'evolution');
                    }
                }, 2000);
            }
        } catch (e) {
            console.warn('Character win recording failed:', e);
        }

        // Store stats for rendering
        this.victoryStats = {
            finalLevel,
            totalKills: this.totalKills,
            finalCycles,
            time: `${minutes}:${seconds.toString().padStart(2, '0')}`,
            bladeTier,
            characterName: char.name,
            character: char
        };

        // Initialize EPIC victory sequence
        this.victoryPhase = 0;
        this.victoryTimer = 0;
        this.victoryActive = true;
        this.victoryTouchSkipUsed = false; // Prevent multiple touch skips

        // Confetti particles
        this.victoryConfetti = [];
        for (let i = 0; i < 150; i++) {
            this.victoryConfetti.push({
                x: Math.random() * this.canvas.width,
                y: -Math.random() * 500 - 50,
                vx: (Math.random() - 0.5) * 4,
                vy: Math.random() * 3 + 2,
                rotation: Math.random() * 360,
                rotationSpeed: (Math.random() - 0.5) * 10,
                size: Math.random() * 10 + 5,
                color: ['#ff71ce', '#01cdfe', '#b967ff', '#05ffa1', '#ffd700', '#ff6b6b', '#ffffff'][Math.floor(Math.random() * 7)]
            });
        }

        // Fireworks
        this.victoryFireworks = [];

        // Stars/sparkles
        this.victorySparkles = [];
        for (let i = 0; i < 30; i++) {
            this.victorySparkles.push({
                x: Math.random() * this.canvas.width,
                y: Math.random() * this.canvas.height,
                size: Math.random() * 4 + 2,
                alpha: 0,
                alphaSpeed: Math.random() * 0.05 + 0.02,
                maxAlpha: Math.random() * 0.5 + 0.5
            });
        }

        // Start celebration!
        this.startVictoryPhase(0);
    }

    /**
     * Start a victory sequence phase - CELEBRATION EDITION
     */
    startVictoryPhase(phase) {
        console.log('Victory phase:', phase);
        this.victoryPhase = phase;
        this.victoryTimer = 0;

        try {
            switch(phase) {
                case 0: // EXPLOSION - Core destroyed
                    this.camera?.addShake(40, 60);
                    this.audio?.playExplosion?.();
                    this.renderer?.flash('#ffffff', 1.0);
                    setTimeout(() => this.renderer?.flash('#ffd700', 0.8), 100);
                    setTimeout(() => this.renderer?.flash('#ff71ce', 0.6), 200);
                    // Launch initial fireworks
                    this.launchFirework();
                    this.launchFirework();
                    break;
                case 1: // YOU ARE THE CHAMPION
                    this.audio?.playLevelUp?.();
                    this.renderer?.flash('#ffd700', 0.5);
                    this.camera?.addShake(10, 30);
                    break;
                case 2: // Stats celebration
                    this.audio?.playLevelUp?.();
                    break;
                case 3: // Final - press to continue
                    break;
            }
        } catch (e) {
            console.error('Victory phase error:', e);
        }
    }

    /**
     * Launch a firework
     */
    launchFirework() {
        const x = Math.random() * this.canvas.width * 0.6 + this.canvas.width * 0.2;
        const targetY = Math.random() * this.canvas.height * 0.4 + 50;

        this.victoryFireworks.push({
            x: x,
            y: this.canvas.height + 10,
            targetY: targetY,
            vy: -12,
            exploded: false,
            particles: [],
            color: ['#ff71ce', '#01cdfe', '#ffd700', '#05ffa1', '#ff6b6b', '#b967ff'][Math.floor(Math.random() * 6)]
        });
    }

    /**
     * Update victory sequence - CELEBRATION EDITION
     */
    updateVictorySequence() {
        if (!this.victoryActive) return;

        this.victoryTimer++;

        // Debug log every 60 frames (1 second)
        if (this.victoryTimer % 60 === 0) {
            console.log(`Victory: phase=${this.victoryPhase}, timer=${this.victoryTimer}`);
        }

        // Update confetti
        this.victoryConfetti.forEach(c => {
            c.x += c.vx;
            c.y += c.vy;
            c.rotation += c.rotationSpeed;
            c.vy += 0.05; // gravity
            c.vx *= 0.99; // air resistance

            // Reset if off screen
            if (c.y > this.canvas.height + 50) {
                c.y = -20;
                c.x = Math.random() * this.canvas.width;
                c.vy = Math.random() * 3 + 2;
            }
        });

        // Update fireworks
        this.victoryFireworks.forEach(fw => {
            if (!fw.exploded) {
                fw.y += fw.vy;
                if (fw.y <= fw.targetY) {
                    fw.exploded = true;
                    this.audio?.playExplosion?.();
                    // Create explosion particles
                    for (let i = 0; i < 40; i++) {
                        const angle = (i / 40) * Math.PI * 2;
                        const speed = Math.random() * 5 + 3;
                        fw.particles.push({
                            x: fw.x,
                            y: fw.y,
                            vx: Math.cos(angle) * speed,
                            vy: Math.sin(angle) * speed,
                            life: 60 + Math.random() * 30,
                            maxLife: 90
                        });
                    }
                }
            } else {
                fw.particles.forEach(p => {
                    p.x += p.vx;
                    p.y += p.vy;
                    p.vy += 0.1; // gravity
                    p.life--;
                });
                fw.particles = fw.particles.filter(p => p.life > 0);
            }
        });

        // Remove dead fireworks
        this.victoryFireworks = this.victoryFireworks.filter(fw => !fw.exploded || fw.particles.length > 0);

        // Launch new fireworks periodically
        if (this.victoryTimer % 45 === 0 && this.victoryPhase >= 1) {
            this.launchFirework();
        }

        // Update sparkles
        this.victorySparkles.forEach(s => {
            s.alpha += s.alphaSpeed;
            if (s.alpha >= s.maxAlpha) {
                s.alphaSpeed = -Math.abs(s.alphaSpeed);
            } else if (s.alpha <= 0) {
                s.alphaSpeed = Math.abs(s.alphaSpeed);
                s.x = Math.random() * this.canvas.width;
                s.y = Math.random() * this.canvas.height;
            }
        });

        // Phase transitions
        switch(this.victoryPhase) {
            case 0: // Explosion -> Champion reveal
                if (this.victoryTimer > 90) {
                    this.startVictoryPhase(1);
                }
                break;
            case 1: // Champion -> Stats
                if (this.victoryTimer > 180) {
                    this.startVictoryPhase(2);
                }
                break;
            case 2: // Stats -> Final
                if (this.victoryTimer > 240) {
                    this.startVictoryPhase(3);
                }
                break;
            case 3: // Final -> Victory Cutscene (auto-transition after timeout)
                if (this.victoryTimer > 360) {
                    this.endVictorySequence();
                }
                break;
        }

        // Skip/continue - keyboard only (use JUST pressed to prevent repeat triggers)
        // Require longer wait and use justPressed to prevent accidental skips from boss fight inputs
        if (this.victoryTimer > 120 && (this.input.isKeyJustPressed('Space') || this.input.isKeyJustPressed('Enter'))) {
            if (this.victoryPhase < 3) {
                this.startVictoryPhase(3);
            } else {
                this.endVictorySequence();
            }
        }
        // Touch skip handled separately with debounce - only in phase 3
        if (this.victoryPhase === 3 && this.victoryTimer > 180) {
            const touchSkip = this.input.touchControls &&
                (this.input.touchControls.isAttackPressed() || this.input.touchControls.isJumpPressed());
            if (touchSkip && !this.victoryTouchSkipUsed) {
                this.victoryTouchSkipUsed = true;
                this.endVictorySequence();
            }
        }
    }

    /**
     * Render victory sequence - EPIC CELEBRATION
     */
    renderVictorySequence(ctx) {
        if (!this.victoryActive) return;

        const w = this.canvas.width;
        const h = this.canvas.height;

        // Epic gradient background
        const bgGradient = ctx.createRadialGradient(w/2, h/2, 0, w/2, h/2, w);
        bgGradient.addColorStop(0, '#1a0a2e');
        bgGradient.addColorStop(0.5, '#0d0015');
        bgGradient.addColorStop(1, '#000000');
        ctx.fillStyle = bgGradient;
        ctx.fillRect(0, 0, w, h);

        // Render sparkles (behind everything)
        this.renderVictorySparkles(ctx);

        // Render fireworks
        this.renderVictoryFireworks(ctx);

        // Phase-specific content
        switch(this.victoryPhase) {
            case 0:
                this.renderExplosionPhase(ctx);
                break;
            case 1:
            case 2:
            case 3:
                this.renderChampionPhase(ctx);
                break;
        }

        // Render confetti (on top)
        this.renderVictoryConfetti(ctx);

        // Continue prompt (phase 3)
        if (this.victoryPhase === 3) {
            const pulse = Math.sin(this.victoryTimer * 0.1) * 0.3 + 0.7;
            ctx.globalAlpha = pulse;
            ctx.font = 'bold 20px "Share Tech Mono", monospace';
            ctx.fillStyle = '#ffd700';
            ctx.textAlign = 'center';
            const isMobile = this.input.touchControls && this.input.touchControls.isEnabled();
            const promptText = isMobile ? '[ TAP TO CONTINUE ]' : '[ PRESS SPACE TO CONTINUE ]';
            ctx.fillText(promptText, w / 2, h - 50);
            ctx.globalAlpha = 1;
        }
    }

    /**
     * Render explosion phase
     */
    renderExplosionPhase(ctx) {
        const w = this.canvas.width;
        const h = this.canvas.height;
        const progress = this.victoryTimer / 90;

        // Expanding ring
        ctx.save();
        ctx.strokeStyle = '#ffd700';
        ctx.lineWidth = 5;
        ctx.globalAlpha = 1 - progress;
        ctx.beginPath();
        ctx.arc(w/2, h/2, progress * 400, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();

        // "CORE DESTROYED" text
        if (this.victoryTimer > 30) {
            const textProgress = Math.min((this.victoryTimer - 30) / 30, 1);
            ctx.save();
            ctx.globalAlpha = textProgress;
            ctx.font = 'bold 64px "Share Tech Mono", monospace';
            ctx.textAlign = 'center';
            ctx.fillStyle = '#ff0000';
            ctx.shadowColor = '#ff0000';
            ctx.shadowBlur = 30;
            ctx.fillText('CORE DESTROYED', w/2, h/2);
            ctx.restore();
        }
    }

    /**
     * Render champion celebration phase
     */
    renderChampionPhase(ctx) {
        const w = this.canvas.width;
        const h = this.canvas.height;
        const stats = this.victoryStats;

        // Glowing rays from center
        ctx.save();
        const rayCount = 12;
        const rayRotation = this.victoryTimer * 0.005;
        ctx.translate(w/2, h * 0.35);
        ctx.rotate(rayRotation);
        for (let i = 0; i < rayCount; i++) {
            const angle = (i / rayCount) * Math.PI * 2;
            ctx.rotate(Math.PI * 2 / rayCount);
            const gradient = ctx.createLinearGradient(0, 0, 300, 0);
            gradient.addColorStop(0, 'rgba(255, 215, 0, 0.3)');
            gradient.addColorStop(1, 'rgba(255, 215, 0, 0)');
            ctx.fillStyle = gradient;
            ctx.beginPath();
            ctx.moveTo(0, 0);
            ctx.lineTo(300, -20);
            ctx.lineTo(300, 20);
            ctx.closePath();
            ctx.fill();
        }
        ctx.restore();

        // Crown/trophy emoji
        ctx.font = '80px serif';
        ctx.textAlign = 'center';
        ctx.fillText('👑', w/2, 100);

        // "SIMULATION CHAMPION" title
        ctx.save();
        ctx.shadowColor = '#ffd700';
        ctx.shadowBlur = 30 + Math.sin(this.victoryTimer * 0.1) * 10;
        ctx.font = 'bold 56px "Share Tech Mono", monospace';
        ctx.textAlign = 'center';

        // Gold gradient text
        const textGradient = ctx.createLinearGradient(w/2 - 250, 0, w/2 + 250, 0);
        textGradient.addColorStop(0, '#ffd700');
        textGradient.addColorStop(0.5, '#fff8dc');
        textGradient.addColorStop(1, '#ffd700');
        ctx.fillStyle = textGradient;
        ctx.fillText('★ SIMULATION CHAMPION ★', w/2, 180);
        ctx.restore();

        // Character name
        ctx.font = 'bold 32px "Share Tech Mono", monospace';
        ctx.fillStyle = '#ff71ce';
        ctx.shadowColor = '#ff71ce';
        ctx.shadowBlur = 15;
        ctx.fillText(`[ ${stats.characterName} ]`, w/2, 230);
        ctx.shadowBlur = 0;

        // Stats box
        if (this.victoryPhase >= 2) {
            this.renderVictoryStats(ctx, w, h, stats);
        }

        // Subtitle
        ctx.font = '18px "Share Tech Mono", monospace';
        ctx.fillStyle = '#01cdfe';
        ctx.fillText('THE CYCLE HAS BEEN BROKEN', w/2, 270);
    }

    /**
     * Render victory stats with celebration style
     */
    renderVictoryStats(ctx, w, h, stats) {
        const boxY = 300;
        const boxH = 220;
        const statReveal = Math.min((this.victoryTimer - (this.victoryPhase === 2 ? 0 : 180)) / 60, 1);

        // Stats container with glow
        ctx.save();
        ctx.shadowColor = '#ffd700';
        ctx.shadowBlur = 20;
        ctx.strokeStyle = '#ffd700';
        ctx.lineWidth = 3;
        ctx.strokeRect(w/2 - 250, boxY, 500, boxH);
        ctx.shadowBlur = 0;

        ctx.fillStyle = 'rgba(0, 0, 0, 0.7)';
        ctx.fillRect(w/2 - 250, boxY, 500, boxH);
        ctx.restore();

        // Stats with animated reveal
        const statItems = [
            { label: '🏆 LEVELS', value: stats.finalLevel, color: '#01cdfe' },
            { label: '💀 KILLS', value: stats.totalKills, color: '#ff71ce' },
            { label: '⚡ CYCLES', value: stats.finalCycles, color: '#ffd700' },
            { label: '⏱ TIME', value: stats.time, color: '#05ffa1' }
        ];

        ctx.textAlign = 'center';
        statItems.forEach((stat, i) => {
            const itemProgress = Math.max(0, (statReveal - i * 0.2) / 0.3);
            if (itemProgress > 0) {
                const x = w/2 - 125 + (i % 2) * 250;
                const y = boxY + 60 + Math.floor(i / 2) * 90;

                ctx.globalAlpha = Math.min(itemProgress, 1);

                ctx.font = '14px "Share Tech Mono", monospace';
                ctx.fillStyle = 'rgba(255, 255, 255, 0.7)';
                ctx.fillText(stat.label, x, y);

                ctx.font = 'bold 36px "Share Tech Mono", monospace';
                ctx.fillStyle = stat.color;
                ctx.shadowColor = stat.color;
                ctx.shadowBlur = 10;
                ctx.fillText(stat.value.toString(), x, y + 40);
                ctx.shadowBlur = 0;

                ctx.globalAlpha = 1;
            }
        });

        // Final blade
        if (statReveal > 0.8) {
            ctx.globalAlpha = (statReveal - 0.8) / 0.2;
            ctx.font = '12px "Share Tech Mono", monospace';
            ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
            ctx.fillText('FINAL BLADE', w/2, boxY + boxH - 40);
            ctx.font = 'bold 20px "Share Tech Mono", monospace';
            ctx.fillStyle = stats.bladeTier.color;
            ctx.fillText(stats.bladeTier.name, w/2, boxY + boxH - 15);
            ctx.globalAlpha = 1;
        }
    }

    /**
     * Render confetti
     */
    renderVictoryConfetti(ctx) {
        ctx.save();
        this.victoryConfetti.forEach(c => {
            ctx.save();
            ctx.translate(c.x, c.y);
            ctx.rotate(c.rotation * Math.PI / 180);
            ctx.fillStyle = c.color;
            ctx.fillRect(-c.size/2, -c.size/4, c.size, c.size/2);
            ctx.restore();
        });
        ctx.restore();
    }

    /**
     * Render fireworks
     */
    renderVictoryFireworks(ctx) {
        this.victoryFireworks.forEach(fw => {
            if (!fw.exploded) {
                // Rising trail
                ctx.save();
                ctx.fillStyle = fw.color;
                ctx.shadowColor = fw.color;
                ctx.shadowBlur = 10;
                ctx.beginPath();
                ctx.arc(fw.x, fw.y, 4, 0, Math.PI * 2);
                ctx.fill();
                ctx.restore();
            } else {
                // Explosion particles
                fw.particles.forEach(p => {
                    const alpha = p.life / p.maxLife;
                    ctx.save();
                    ctx.globalAlpha = alpha;
                    ctx.fillStyle = fw.color;
                    ctx.shadowColor = fw.color;
                    ctx.shadowBlur = 5;
                    ctx.beginPath();
                    ctx.arc(p.x, p.y, 3, 0, Math.PI * 2);
                    ctx.fill();
                    ctx.restore();
                });
            }
        });
    }

    /**
     * Render sparkles
     */
    renderVictorySparkles(ctx) {
        this.victorySparkles.forEach(s => {
            ctx.save();
            ctx.globalAlpha = Math.max(0, s.alpha);
            ctx.fillStyle = '#ffffff';
            ctx.shadowColor = '#ffd700';
            ctx.shadowBlur = 10;

            // Star shape
            ctx.beginPath();
            for (let i = 0; i < 5; i++) {
                const angle = (i * 4 * Math.PI / 5) - Math.PI / 2;
                const x = s.x + Math.cos(angle) * s.size;
                const y = s.y + Math.sin(angle) * s.size;
                if (i === 0) ctx.moveTo(x, y);
                else ctx.lineTo(x, y);
            }
            ctx.closePath();
            ctx.fill();
            ctx.restore();
        });
    }

    /**
     * Draw corner bracket decorations
     */
    drawVictoryCornerBrackets(ctx, w, h, color, progress) {
        const size = 60 * progress;
        const offset = 30;

        ctx.strokeStyle = color;
        ctx.lineWidth = 3;
        ctx.globalAlpha = 0.8;

        // Top-left
        ctx.beginPath();
        ctx.moveTo(offset, offset + size);
        ctx.lineTo(offset, offset);
        ctx.lineTo(offset + size, offset);
        ctx.stroke();

        // Top-right
        ctx.beginPath();
        ctx.moveTo(w - offset - size, offset);
        ctx.lineTo(w - offset, offset);
        ctx.lineTo(w - offset, offset + size);
        ctx.stroke();

        // Bottom-left
        ctx.beginPath();
        ctx.moveTo(offset, h - offset - size);
        ctx.lineTo(offset, h - offset);
        ctx.lineTo(offset + size, h - offset);
        ctx.stroke();

        // Bottom-right
        ctx.beginPath();
        ctx.moveTo(w - offset - size, h - offset);
        ctx.lineTo(w - offset, h - offset);
        ctx.lineTo(w - offset, h - offset - size);
        ctx.stroke();

        ctx.globalAlpha = 1;
    }

    /**
     * Render visual effects during victory waiting period
     * Shows the simulation collapsing before full victory sequence
     */
    renderVictoryWaitingEffects(ctx) {
        const w = this.canvas.width;
        const h = this.canvas.height;

        // Build up effects over 3 seconds (180 frames)
        if (!this.victoryWaitStartTime) {
            this.victoryWaitStartTime = Date.now();
        }
        const elapsed = (Date.now() - this.victoryWaitStartTime) / 3000; // 0 to 1
        const intensity = Math.min(elapsed, 1);

        // Increasing red vignette
        const gradient = ctx.createRadialGradient(w/2, h/2, 0, w/2, h/2, w * 0.7);
        gradient.addColorStop(0, 'rgba(0, 0, 0, 0)');
        gradient.addColorStop(0.7, `rgba(255, 0, 0, ${intensity * 0.1})`);
        gradient.addColorStop(1, `rgba(255, 0, 0, ${intensity * 0.4})`);
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, w, h);

        // Glitch lines
        const numGlitches = Math.floor(intensity * 15);
        for (let i = 0; i < numGlitches; i++) {
            if (Math.random() < 0.5) {
                const y = Math.random() * h;
                const glitchW = Math.random() * (100 + intensity * 200);
                ctx.fillStyle = `rgba(255, 0, 50, ${Math.random() * 0.3 * intensity})`;
                ctx.fillRect(Math.random() * w, y, glitchW, 2);
            }
        }

        // Warning text building up
        if (intensity > 0.3) {
            ctx.save();
            ctx.font = 'bold 24px "Share Tech Mono", monospace';
            ctx.textAlign = 'center';

            const pulse = Math.sin(Date.now() / 100) > 0;
            if (pulse) {
                ctx.fillStyle = `rgba(255, 0, 0, ${0.5 + intensity * 0.5})`;
                ctx.fillText('⚠ SIMULATION COLLAPSE IMMINENT ⚠', w / 2, 80);
            }

            // Countdown text
            const remaining = Math.max(0, 3 - Math.floor((Date.now() - this.victoryWaitStartTime) / 1000));
            if (intensity > 0.5) {
                ctx.font = 'bold 48px "Share Tech Mono", monospace';
                ctx.fillStyle = `rgba(255, 255, 255, ${intensity})`;
                ctx.fillText(remaining.toString(), w / 2, h / 2);
            }

            ctx.restore();
        }

        // Screen shake effect (applied via camera in update)
        if (Math.random() < intensity * 0.3) {
            this.camera.addShake(intensity * 5, 5);
        }
    }

    /**
     * End victory sequence and show escape confirmation
     */
    endVictorySequence() {
        console.log('=== END VICTORY SEQUENCE ===');
        this.victoryActive = false;
        this.victoryWaitStartTime = null;

        // Show the escape confirmation modal instead of immediately playing cutscene
        this.showEscapeModal();
    }

    /**
     * Show the escape confirmation modal
     */
    showEscapeModal() {
        console.log('=== SHOW ESCAPE MODAL ===');
        this.state = 'escape';

        const modal = document.getElementById('escape-modal');
        const escapeBtn = document.getElementById('escape-button');
        const timeDisplay = document.getElementById('escape-time');
        const killsDisplay = document.getElementById('escape-kills');

        // Safety check - if modal doesn't exist, go straight to cutscene
        if (!modal || !escapeBtn) {
            console.error('Escape modal elements not found, playing cutscene directly');
            this.playVictoryCutscene();
            return;
        }

        // Update stats
        try {
            if (this.victoryStats && timeDisplay) {
                timeDisplay.textContent = this.victoryStats.time || '00:00';
            }
            if (this.victoryStats && killsDisplay) {
                killsDisplay.textContent = this.victoryStats.totalKills || '0';
            }
        } catch (e) {
            console.warn('Error updating escape modal stats:', e);
        }

        // Show modal
        modal.classList.remove('hidden');
        console.log('Escape modal shown, button disabled for 1 second');

        // Disable button initially to prevent accidental taps
        escapeBtn.disabled = true;
        escapeBtn.style.opacity = '0.5';

        // Store reference for cleanup
        const self = this;

        // Enable button after 1 second delay
        setTimeout(() => {
            if (!escapeBtn) return;

            escapeBtn.disabled = false;
            escapeBtn.style.opacity = '1';
            console.log('Escape button now enabled');

            // Handle escape button click (only add listeners after delay)
            let escapeHandled = false; // Prevent double-triggering
            const handleEscape = (e) => {
                if (escapeHandled) return; // Already handled
                escapeHandled = true;

                e.preventDefault();
                e.stopPropagation();
                e.stopImmediatePropagation();
                console.log('Escape button pressed!');

                try {
                    self.audio.playUIClick();
                } catch (err) {
                    console.warn('Audio error:', err);
                }

                // Remove listeners immediately
                escapeBtn.removeEventListener('click', handleEscape);
                escapeBtn.removeEventListener('touchend', handleEscape);
                escapeBtn.removeEventListener('touchstart', handleEscape);

                // Hide modal
                modal.classList.add('hidden');

                // Delay cutscene start slightly to prevent touch from bubbling
                setTimeout(() => {
                    self.playVictoryCutscene();
                }, 100);
            };

            escapeBtn.addEventListener('click', handleEscape);
            escapeBtn.addEventListener('touchend', handleEscape);
            escapeBtn.addEventListener('touchstart', handleEscape); // Catch touch early
        }, 1000);
    }

    /**
     * Play the victory/escape cutscene
     */
    playVictoryCutscene() {
        console.log('=== PLAY VICTORY CUTSCENE ===');
        console.log('CutsceneSystem exists:', !!this.cutsceneSystem);

        if (this.cutsceneSystem) {
            this.state = 'cutscene';
            this.cutsceneSystem.playVictory(() => {
                console.log('Victory cutscene complete, returning to menu');
                this.returnToMainMenu();
            }, this.victoryStats);
        } else {
            console.warn('No cutscene system, returning to menu');
            this.returnToMainMenu();
        }
    }

    /**
     * Show weapon maxed celebration
     */
    showWeaponMaxedCelebration(weaponName, tier) {
        const modal = document.getElementById('upgrade-modal');
        const choicesContainer = document.getElementById('upgrade-choices');
        const title = modal.querySelector('.upgrade-title');
        const subtitle = modal.querySelector('.modal-subtitle');

        if (title) title.textContent = 'DAMNNNNN!';
        if (subtitle) subtitle.textContent = '// MAXIMUM POWER ACHIEVED';

        // Clear and show celebration content
        choicesContainer.innerHTML = `
            <div class="celebration-content" style="text-align: center; padding: 20px;">
                <div style="font-size: 64px; margin-bottom: 20px; animation: pulse 0.5s infinite;">⚔️</div>
                <div style="font-size: 24px; color: #ffff00; text-shadow: 0 0 20px #ffff00; margin-bottom: 10px; letter-spacing: 4px;">
                    YOU MAXED OUT
                </div>
                <div style="font-size: 32px; color: ${tier.color}; text-shadow: 0 0 30px ${tier.color}; margin-bottom: 20px; font-weight: bold;">
                    ${weaponName}
                </div>
                <div style="font-size: 18px; color: #00f0ff; margin-bottom: 15px;">
                    ${tier.name} UNLOCKED
                </div>
                <div style="font-size: 14px; color: #ff00aa; text-shadow: 0 0 10px #ff00aa; animation: pulse 1s infinite;">
                    🔥 LASER SWORD ACTIVATED 🔥
                </div>
                <div style="margin-top: 30px; font-size: 12px; color: rgba(255,255,255,0.5);">
                    Tap anywhere to continue
                </div>
            </div>
        `;

        modal.classList.remove('hidden');

        // Epic effects
        this.renderer.flash('#ffff00', 0.8);
        this.camera.addShake(15, 40);

        // Multiple flash effects
        setTimeout(() => this.renderer.flash(tier.color, 0.6), 200);
        setTimeout(() => this.renderer.flash('#ff00aa', 0.4), 400);

        // Handle dismissal
        const handleDismiss = () => {
            modal.removeEventListener('click', handleDismiss);
            window.removeEventListener('keydown', handleDismissKey);
            this.showProtocolChoices(tier.name);
        };

        const handleDismissKey = (e) => {
            if (e.code === 'Space' || e.code === 'Enter' || e.key === '1' || e.key === '2' || e.key === '3') {
                handleDismiss();
            }
        };

        // Add slight delay before allowing dismissal to prevent accidental skip
        setTimeout(() => {
            modal.addEventListener('click', handleDismiss);
            window.addEventListener('keydown', handleDismissKey);
        }, 500);
    }

    /**
     * Progress to next level
     */
    nextLevel() {
        // Reset level state - keep paused until enemies spawn to prevent boss race condition
        this.levelComplete = false;
        this.boss = null;
        this.bossSpawned = true;  // Temporarily true to prevent premature boss spawn
        this.enemies = [];  // Clear old enemies

        // Reset level rewards tracking for new level
        this.levelRewards = this.createEmptyLevelRewards();

        this.renderer.flash('#ffffff', 0.5);

        const runId = this.runId;
        setTimeout(() => {
            if (this.runId !== runId) return; // the run ended meanwhile
            this.enterRoom();
            this.levelStartTime = Date.now();
            // NOW unpause - enemies are spawned, safe to start
            this.levelTransition = false;
            this.isPaused = false;
        }, 500);
    }

    /**
     * Build and populate the room for the current level
     */
    enterRoom(bossOnly = false) {
        this.currentRoom = generateRandomRoom(this.currentLevel, this.currentZoneIndex);
        this.camera.setBounds(0, 0, this.currentRoom.width, this.currentRoom.height);
        this.dropSystem.groundDrops = [];
        this.laserProjectiles = [];
        this.bladeWaves = [];
        this.passives.onRoomStart();

        this.spawnEnemies();
        this.spawnInteractables();
        if (bossOnly) this.enemies = []; // an empty room summons the boss

        this.player.x = this.currentRoom.spawnPoint.x;
        this.player.y = this.currentRoom.spawnPoint.y;
        this.player.velocityX = 0;
        this.player.velocityY = 0;
        this.player.groundPlatform = null;
        this.camera.setTarget(this.player);
    }

    /**
     * Stable name for the current room, used for unlock tracking
     */
    getRoomId(level = this.currentLevel) {
        return `level_${level}_room_${level}`;
    }

    /**
     * Run `fn` after `frames` frames of actual play (pauses don't count).
     * Dropped automatically if the run ends first.
     */
    later(fn, frames) {
        this.runTimers.push({ fn, frames });
    }

    updateRunTimers() {
        if (this.runTimers.length === 0) return;
        const due = [];
        this.runTimers = this.runTimers.filter(t => {
            if (--t.frames > 0) return true;
            due.push(t.fn);
            return false;
        });
        for (const fn of due) fn();
    }

    /**
     * Create empty level rewards tracking object
     */
    createEmptyLevelRewards() {
        return {
            cyclesEarned: 0,
            xpGained: 0,
            killsThisLevel: 0,
            itemsCollected: [],
            bladeEvolutions: [],
            abilitiesUnlocked: []
        };
    }

    /**
     * Track a reward for end-of-level summary
     */
    trackReward(type, data) {
        if (!this.levelRewards) return;

        switch (type) {
            case 'cycles':
                this.levelRewards.cyclesEarned += data.amount;
                break;
            case 'xp':
                this.levelRewards.xpGained += data.amount;
                break;
            case 'kill':
                this.levelRewards.killsThisLevel++;
                break;
            case 'item':
                this.levelRewards.itemsCollected.push(data.name);
                break;
            case 'evolution':
                this.levelRewards.bladeEvolutions.push(data.tier);
                break;
            case 'ability':
                this.levelRewards.abilitiesUnlocked.push(data.name);
                break;
        }
    }

    /**
     * Show title screen
     */
    /**
     * Returns true if the player can currently afford at least one
     * non-maxed meta upgrade with their Data Cores.
     */
    hasAffordableMetaUpgrade() {
        const cores = this.metaProgression.dataCores;
        return this.metaProgression.upgrades.some(u => {
            const lvl = this.metaProgression.getUpgradeLevel(u.id);
            if (lvl >= u.maxLevel) return false;
            return cores >= u.cost[lvl];
        });
    }

    /**
     * Refresh the title-screen Data Cores / deaths / ghosts counters and the
     * "upgrade available" notification dots on the PROGRESSION menu.
     */
    updateTitleProgression() {
        const coresEl = document.getElementById('title-cores');
        if (coresEl) coresEl.textContent = this.metaProgression.dataCores;
        const deathsEl = document.getElementById('title-deaths');
        if (deathsEl) deathsEl.textContent = this.ghostSystem.getTotalDeaths();
        const ghostsEl = document.getElementById('title-ghosts');
        if (ghostsEl) ghostsEl.textContent = this.ghostSystem.getGhostCount();

        const canUpgrade = this.hasAffordableMetaUpgrade();
        const upgDot = document.getElementById('upgrades-dot');
        const progDot = document.getElementById('progression-dot');
        if (upgDot) upgDot.classList.toggle('hidden', !canUpgrade);
        if (progDot) progDot.classList.toggle('hidden', !canUpgrade);
    }

    showTitleScreen() {
        this.state = 'title';

        // Initialize cutscene system if not already done
        if (!this.cutsceneSystem) {
            this.cutsceneSystem = new CutsceneSystem(this.canvas, this);
        }

        const titleScreen = document.getElementById('title-screen');
        const titleBtn = document.getElementById('title-start-btn');
        const codexBtn = document.getElementById('codex-btn');
        const leaderboardBtn = document.getElementById('leaderboard-btn');
        const loadoutBtn = document.getElementById('loadout-btn');
        const godmodeBtn = document.getElementById('godmode-btn');
        const levelselectBtn = document.getElementById('levelselect-btn');

        titleScreen.classList.remove('hidden');

        // Update live counters + "upgrade available" indicators
        this.updateTitleProgression();

        // Update god mode button appearance
        this.updateGodModeButton(godmodeBtn);

        // Handle button click/touch - use flag to prevent double-fire from touch+click
        const handleTitleClick = (e) => {
            e.preventDefault();
            e.stopPropagation();
            // Touch fires both touchend and click; only the first one counts
            if (this.state !== 'title') return;

            // Audio already initialized by splash screen
            this.audio.playUIClick();

            titleScreen.classList.add('hidden');

            // Play intro cutscene before character select
            this.state = 'cutscene';
            this.cutsceneSystem.playIntro(() => {
                this.showCharacterSelect();
            });
        };

        // Assigned (not added), so returning to the title never stacks handlers
        titleBtn.onclick = handleTitleClick;
        titleBtn.ontouchend = handleTitleClick;

        // Codex button
        codexBtn.onclick = () => this.showCodex();

        // Leaderboard button
        leaderboardBtn.onclick = () => this.showLeaderboardModal();

        // Loadout button
        loadoutBtn.onclick = () => this.showLoadoutModal();

        // Upgrades button (meta progression store)
        const upgradesBtn = document.getElementById('upgrades-btn');
        if (upgradesBtn) {
            upgradesBtn.onclick = () => this.showMetaUpgradesModal();
        }

        // Character store button
        const charStoreBtn = document.getElementById('char-store-btn');
        if (charStoreBtn) {
            charStoreBtn.onclick = () => this.showCharacterStoreModal();
        }

        // Achievements button
        const bossRushBtn = document.getElementById('boss-rush-btn');
        if (bossRushBtn) {
            bossRushBtn.onclick = () => {
                this.audio.playUIClick();
                // Close the title screen the same way the start button does
                document.getElementById('title-screen').classList.add('hidden');
                this.startBossRushFromTitle();
            };
        }

        const achievementsBtn = document.getElementById('achievements-btn');
        if (achievementsBtn) {
            achievementsBtn.onclick = () => this.showAchievementsModal();
        }

        // Audio settings button
        const audioBtn = document.getElementById('audio-btn');
        if (audioBtn) {
            audioBtn.onclick = () => this.showAudioModal();
        }

        // God mode button
        godmodeBtn.onclick = () => this.toggleGodMode(godmodeBtn);

        // Unlock all characters button
        const unlockAllBtn = document.getElementById('unlock-all-btn');
        if (unlockAllBtn) {
            unlockAllBtn.onclick = () => this.toggleUnlockAll(unlockAllBtn);
        }

        // Level select button
        levelselectBtn.onclick = () => this.showLevelSelectModal();

        // Mute button
        const muteBtn = document.getElementById('mute-btn');
        if (muteBtn) {
            // Update button state based on current mute status
            this.updateMuteButton(muteBtn);

            muteBtn.onclick = () => {
                this.audio.toggleMute();
                this.updateMuteButton(muteBtn);
            };
        }

        // Handle key press
        if (!this.titleKeyHandler) {
            this.titleKeyHandler = (e) => {
                if (this.state !== 'title' || (e.code !== 'Space' && e.code !== 'Enter')) return;
                // Not while a menu is open on top of the title screen
                if (document.querySelector('.screen:not(.hidden):not(#title-screen)')) return;
                e.preventDefault();
                titleBtn.click();
            };
            window.addEventListener('keydown', this.titleKeyHandler);
        }

        // Setup codex tabs
        this.setupCodexTabs();

        // Setup dropdown menus
        this.setupDropdownMenus();
    }

    /**
     * Setup dropdown menu functionality
     */
    setupDropdownMenus() {
        // Once only: a second set of listeners would toggle each menu twice
        if (this.dropdownsReady) return;
        this.dropdownsReady = true;

        const dropdowns = document.querySelectorAll('.menu-dropdown');

        dropdowns.forEach(dropdown => {
            const toggle = dropdown.querySelector('.dropdown-toggle');

            toggle.addEventListener('click', (e) => {
                e.stopPropagation();

                // Close all other dropdowns
                dropdowns.forEach(d => {
                    if (d !== dropdown) {
                        d.classList.remove('open');
                    }
                });

                // Toggle this dropdown
                dropdown.classList.toggle('open');
                this.audio.playUIClick();
            });
        });

        // Close dropdowns when clicking outside
        document.addEventListener('click', () => {
            dropdowns.forEach(d => d.classList.remove('open'));
        });

        // Close dropdowns when pressing Escape
        document.addEventListener('keydown', (e) => {
            if (e.code === 'Escape') {
                dropdowns.forEach(d => d.classList.remove('open'));
            }
        });
    }

    /**
     * Update mute button appearance
     */
    updateMuteButton(btn) {
        const icon = btn.querySelector('.mute-icon');
        if (this.audio.isMuted()) {
            btn.classList.add('muted');
            icon.textContent = '🔇';
        } else {
            btn.classList.remove('muted');
            icon.textContent = '🔊';
        }
    }

    /**
     * Setup codex tab switching
     */
    setupCodexTabs() {
        const tabs = document.querySelectorAll('.codex-tab');
        const panels = document.querySelectorAll('.codex-panel');

        tabs.forEach(tab => {
            tab.onclick = () => {
                // Remove active from all
                tabs.forEach(t => t.classList.remove('active'));
                panels.forEach(p => p.classList.remove('active'));

                // Add active to clicked
                tab.classList.add('active');
                const panel = document.querySelector(`.codex-panel[data-panel="${tab.dataset.tab}"]`);
                if (panel) panel.classList.add('active');
            };
        });
    }

    /**
     * Show codex/FAQ modal
     */
    showCodex() {
        const modal = document.getElementById('faq-modal');
        const closeBtn = document.getElementById('faq-close-btn');

        modal.classList.remove('hidden');

        closeBtn.onclick = () => {
            modal.classList.add('hidden');
        };

        // ESC to close
        const handleEsc = (e) => {
            if (e.code === 'Escape' && !modal.classList.contains('hidden')) {
                modal.classList.add('hidden');
                window.removeEventListener('keydown', handleEsc);
            }
        };
        window.addEventListener('keydown', handleEsc);
    }

    /**
     * Show loadout (cosmetics) modal
     */
    showLoadoutModal() {
        const modal = document.getElementById('loadout-modal');
        const hatsGrid = document.getElementById('loadout-hats');
        const suitsGrid = document.getElementById('loadout-suits');
        const closeBtn = document.getElementById('loadout-close-btn');
        const previewCanvas = document.getElementById('loadout-preview-canvas');
        const previewCtx = previewCanvas.getContext('2d');

        // Clear grids
        hatsGrid.innerHTML = '';
        suitsGrid.innerHTML = '';

        // Render preview function
        const renderPreview = () => {
            previewCtx.clearRect(0, 0, previewCanvas.width, previewCanvas.height);

            const suit = this.cosmeticsSystem.getEquippedSuit();
            const hat = this.cosmeticsSystem.getEquippedHat();

            const centerX = previewCanvas.width / 2;
            const centerY = previewCanvas.height / 2 + 10;

            // Body color
            const bodyColor = suit.bodyColor || '#00f0ff';
            const coreColor = suit.coreColor || '#ffffff';

            // Draw body
            previewCtx.fillStyle = bodyColor;
            previewCtx.shadowColor = bodyColor;
            previewCtx.shadowBlur = 15;
            previewCtx.beginPath();
            previewCtx.ellipse(centerX, centerY, 20, 25, 0, 0, Math.PI * 2);
            previewCtx.fill();

            // Draw core/eye
            previewCtx.fillStyle = coreColor;
            previewCtx.shadowColor = coreColor;
            previewCtx.shadowBlur = 10;
            previewCtx.beginPath();
            previewCtx.ellipse(centerX + 5, centerY - 5, 6, 8, 0, 0, Math.PI * 2);
            previewCtx.fill();

            // Draw hat
            previewCtx.shadowBlur = 0;
            this.cosmeticsSystem.renderHat(previewCtx, centerX, centerY - 25, true);
        };

        // Populate hats
        this.cosmeticsSystem.hats.forEach(hat => {
            const item = document.createElement('div');
            item.className = 'loadout-item';
            item.dataset.rarity = hat.rarity;
            item.title = hat.name;

            const isUnlocked = this.cosmeticsSystem.unlockedHats.includes(hat.id);
            const isEquipped = this.cosmeticsSystem.equippedHat === hat.id;

            if (!isUnlocked) item.classList.add('locked');
            if (isEquipped) item.classList.add('equipped');

            // Icon or preview
            if (hat.id === 'none') {
                item.innerHTML = '<span class="item-icon">∅</span>';
            } else if (hat.icon) {
                item.innerHTML = `<span class="item-icon" style="color: ${hat.color || '#fff'}">${hat.icon}</span>`;
            } else {
                item.innerHTML = `<div class="item-preview" style="background: ${hat.color}"></div>`;
            }

            // Click handler
            item.onclick = () => {
                if (isUnlocked) {
                    this.cosmeticsSystem.equipHat(hat.id);
                    // Update UI
                    hatsGrid.querySelectorAll('.loadout-item').forEach(i => i.classList.remove('equipped'));
                    item.classList.add('equipped');
                    renderPreview();
                    this.audio.playUIClick();
                }
            };

            hatsGrid.appendChild(item);
        });

        // Populate suits
        this.cosmeticsSystem.suits.forEach(suit => {
            const item = document.createElement('div');
            item.className = 'loadout-item';
            item.dataset.rarity = suit.rarity;
            item.title = suit.name;

            const isUnlocked = this.cosmeticsSystem.unlockedSuits.includes(suit.id);
            const isEquipped = this.cosmeticsSystem.equippedSuit === suit.id;

            if (!isUnlocked) item.classList.add('locked');
            if (isEquipped) item.classList.add('equipped');

            // Preview color
            if (suit.id === 'none') {
                item.innerHTML = '<span class="item-icon">∅</span>';
            } else {
                item.innerHTML = `<div class="item-preview" style="background: linear-gradient(135deg, ${suit.bodyColor} 60%, ${suit.coreColor} 100%)"></div>`;
            }

            // Click handler
            item.onclick = () => {
                if (isUnlocked) {
                    this.cosmeticsSystem.equipSuit(suit.id);
                    // Update UI
                    suitsGrid.querySelectorAll('.loadout-item').forEach(i => i.classList.remove('equipped'));
                    item.classList.add('equipped');
                    renderPreview();
                    this.audio.playUIClick();
                }
            };

            suitsGrid.appendChild(item);
        });

        // Initial preview
        renderPreview();

        // Show modal
        modal.classList.remove('hidden');

        // Close button
        closeBtn.onclick = () => {
            modal.classList.add('hidden');
        };

        // ESC to close
        const handleEsc = (e) => {
            if (e.code === 'Escape' && !modal.classList.contains('hidden')) {
                modal.classList.add('hidden');
                window.removeEventListener('keydown', handleEsc);
            }
        };
        window.addEventListener('keydown', handleEsc);
    }

    /**
     * Show leaderboard modal - Comprehensive 18-board system
     */
    showLeaderboardModal() {
        const modal = document.getElementById('leaderboard-modal');
        const list = document.getElementById('leaderboard-list');
        const closeBtn = document.getElementById('leaderboard-close-btn');
        const boardName = document.getElementById('lb-board-name');
        const boardDesc = document.getElementById('lb-board-desc');
        const pbValue = document.getElementById('lb-pb-value');
        const steamStatus = document.getElementById('lb-steam-status');

        // Current selected board
        let currentBoard = 'speedrun';

        // Update Steam status indicator
        if (this.leaderboard.steamEnabled) {
            steamStatus.textContent = 'STEAM';
            steamStatus.className = 'lb-steam-indicator connected';
        } else {
            steamStatus.textContent = 'LOCAL';
            steamStatus.className = 'lb-steam-indicator local';
        }

        // Function to render a board's entries
        const renderBoard = (boardId) => {
            currentBoard = boardId;
            const definition = this.leaderboard.getBoardDefinition(boardId);
            if (!definition) return;

            // Update board info
            boardName.textContent = definition.name;
            boardDesc.textContent = definition.description;

            // Get entries
            const entries = this.leaderboard.getTopEntries(boardId, 10);

            if (entries.length === 0) {
                list.innerHTML = '<div class="leaderboard-empty">No entries yet. Be the first!</div>';
            } else {
                list.innerHTML = entries.map((entry, index) => {
                    let rankClass = '';
                    if (index === 0) rankClass = 'gold';
                    else if (index === 1) rankClass = 'silver';
                    else if (index === 2) rankClass = 'bronze';

                    return `
                        <div class="leaderboard-entry ${rankClass}">
                            <div class="leaderboard-rank">#${index + 1}</div>
                            <div class="leaderboard-info">
                                <div class="leaderboard-character">${entry.character}</div>
                                <div class="leaderboard-details entry-meta">${entry.date} • Level ${entry.finalLevel}</div>
                            </div>
                            <div class="entry-time">${entry.displayScore}</div>
                        </div>
                    `;
                }).join('');
            }

            // Update personal best
            const pb = this.leaderboard.getPersonalBest(boardId);
            if (pb) {
                pbValue.textContent = pb.displayScore;
            } else {
                pbValue.textContent = '--';
            }

            // Update active tab styling
            document.querySelectorAll('.lb-board-tab').forEach(tab => {
                tab.classList.toggle('active', tab.dataset.board === boardId);
            });
        };

        // Setup category tab switching
        const categoryTabs = document.querySelectorAll('.lb-cat-tab');
        const categoryPanels = document.querySelectorAll('.lb-category-panel');

        categoryTabs.forEach(tab => {
            tab.onclick = () => {
                const category = tab.dataset.category;

                // Update active category tab
                categoryTabs.forEach(t => t.classList.remove('active'));
                tab.classList.add('active');

                // Show corresponding panel
                categoryPanels.forEach(panel => {
                    panel.classList.toggle('active', panel.dataset.panel === category);
                });

                // Select first board in this category
                const firstBoardTab = document.querySelector(`.lb-category-panel[data-panel="${category}"] .lb-board-tab`);
                if (firstBoardTab) {
                    renderBoard(firstBoardTab.dataset.board);
                }
            };
        });

        // Setup board tab switching
        document.querySelectorAll('.lb-board-tab').forEach(tab => {
            tab.onclick = () => {
                renderBoard(tab.dataset.board);
            };
        });

        // Initial render
        renderBoard('speedrun');

        modal.classList.remove('hidden');

        closeBtn.onclick = () => {
            modal.classList.add('hidden');
        };

        const handleEsc = (e) => {
            if (e.code === 'Escape' && !modal.classList.contains('hidden')) {
                modal.classList.add('hidden');
                window.removeEventListener('keydown', handleEsc);
            }
        };
        window.addEventListener('keydown', handleEsc);
    }

    /**
     * Show level select modal for testing/debugging
     */
    showLevelSelectModal() {
        const modal = document.getElementById('upgrade-modal');
        const choicesContainer = document.getElementById('upgrade-choices');
        const title = modal.querySelector('.upgrade-title');
        const subtitle = modal.querySelector('.modal-subtitle');
        const hint = modal.querySelector('.upgrade-hint');

        if (hint) hint.style.display = 'none';
        if (title) title.textContent = 'LEVEL SELECT';
        if (subtitle) subtitle.textContent = '// DEBUG MODE - SELECT STARTING LEVEL';

        // Zone names for levels
        const levelZones = {
            1: 'DATA STREAM', 2: 'DATA STREAM', 3: 'DATA STREAM (BOSS)',
            4: 'NEURAL CORE', 5: 'NEURAL CORE', 6: 'NEURAL CORE (BOSS)',
            7: 'MEMORY BANK', 8: 'MEMORY BANK', 9: 'MEMORY BANK (BOSS)',
            10: 'FIREWALL', 11: 'FIREWALL', 12: 'CORRUPTED CORE (FINAL)'
        };

        choicesContainer.innerHTML = `
            <div style="text-align: center; padding: 10px;">
                <div style="font-size: 12px; color: rgba(255,255,255,0.5); margin-bottom: 20px;">
                    Select a level to start from. Boss fights occur at levels 3, 6, 9, and 12.
                </div>
                <div style="display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; max-width: 500px; margin: 0 auto;">
                    ${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(level => {
                        const isBoss = level % 3 === 0;
                        const isFinal = level === 12;
                        const color = isFinal ? '#ff0044' : isBoss ? '#ffff00' : '#00f0ff';
                        return `
                            <button class="level-select-btn" data-level="${level}" style="
                                padding: 15px 10px;
                                background: rgba(0,0,0,0.5);
                                border: 2px solid ${color};
                                color: ${color};
                                cursor: pointer;
                                font-family: 'Courier New', monospace;
                                font-size: 14px;
                                transition: all 0.2s;
                            ">
                                <div style="font-size: 20px; font-weight: bold;">L${level}</div>
                                <div style="font-size: 9px; margin-top: 5px; opacity: 0.7;">
                                    ${levelZones[level]}
                                </div>
                                ${isBoss ? '<div style="font-size: 8px; margin-top: 3px; color: #ff00aa;">BOSS</div>' : ''}
                            </button>
                        `;
                    }).join('')}
                </div>
                <button id="level-select-close" class="start-btn" style="margin-top: 20px; padding: 12px 30px;">
                    <span class="btn-text">CANCEL</span>
                </button>
            </div>
        `;

        modal.classList.remove('hidden');

        // Handle level selection (with touch support)
        choicesContainer.querySelectorAll('.level-select-btn').forEach(btn => {
            btn.onmouseover = () => {
                btn.style.background = 'rgba(0,240,255,0.2)';
                btn.style.transform = 'scale(1.05)';
            };
            btn.onmouseout = () => {
                btn.style.background = 'rgba(0,0,0,0.5)';
                btn.style.transform = 'scale(1)';
            };
            const handleLevelSelect = (e) => {
                e.preventDefault();
                e.stopPropagation();
                const level = parseInt(btn.dataset.level);
                modal.classList.add('hidden');
                if (hint) hint.style.display = '';
                if (title) title.textContent = 'EVOLUTION DETECTED';
                if (subtitle) subtitle.textContent = '// SELECT UPGRADE PROTOCOL';
                this.startFromLevel(level);
            };
            btn.onclick = handleLevelSelect;
            btn.ontouchend = handleLevelSelect;
        });

        // Handle close (with touch support)
        const closeBtn = document.getElementById('level-select-close');
        const handleClose = (e) => {
            e.preventDefault();
            e.stopPropagation();
            modal.classList.add('hidden');
            if (hint) hint.style.display = '';
            if (title) title.textContent = 'EVOLUTION DETECTED';
            if (subtitle) subtitle.textContent = '// SELECT UPGRADE PROTOCOL';
        };
        closeBtn.onclick = handleClose;
        closeBtn.ontouchend = handleClose;

        const handleEsc = (e) => {
            if (e.code === 'Escape' && !modal.classList.contains('hidden')) {
                modal.classList.add('hidden');
                if (hint) hint.style.display = '';
                if (title) title.textContent = 'EVOLUTION DETECTED';
                if (subtitle) subtitle.textContent = '// SELECT UPGRADE PROTOCOL';
                window.removeEventListener('keydown', handleEsc);
            }
        };
        window.addEventListener('keydown', handleEsc);
    }

    /**
     * Start game from a specific level (for testing)
     */
    startFromLevel(level) {
        // Initialize audio
        this.audio.init();
        this.audio.playUIClick();

        // Hide title screen
        const titleScreen = document.getElementById('title-screen');
        titleScreen.classList.add('hidden');

        // Set up the level
        this.currentLevel = level;
        this.roomNumber = level;
        this.currentZoneIndex = Math.min(Math.floor((level - 1) / 3), this.zones.length - 1);
        this.currentZone = this.zones[this.currentZoneIndex];

        // Every third level drops you straight at the boss
        this.pendingBossOnly = level % 3 === 0;

        // Show character select then start
        this.showCharacterSelect();
    }

    /**
     * Show meta upgrades modal
     */
    showMetaUpgradesModal() {
        const modal = document.getElementById('meta-modal');
        const grid = document.getElementById('meta-upgrades-grid');
        const coresDisplay = document.getElementById('meta-cores');
        const closeBtn = document.getElementById('meta-close-btn');

        const renderUpgrades = () => {
            const cores = this.metaProgression.dataCores;
            coresDisplay.textContent = cores;

            grid.innerHTML = this.metaProgression.upgrades.map(upgrade => {
                const currentLevel = this.metaProgression.getUpgradeLevel(upgrade.id);
                const isMaxed = currentLevel >= upgrade.maxLevel;
                const cost = isMaxed ? 0 : upgrade.cost[currentLevel];
                const canAfford = cores >= cost;

                return `
                    <div class="meta-upgrade-card ${isMaxed ? 'maxed' : ''} ${canAfford && !isMaxed ? 'affordable' : ''}"
                         data-upgrade="${upgrade.id}">
                        ${canAfford && !isMaxed ? '<div class="meta-upgrade-badge">▲ UPGRADE</div>' : ''}
                        <div class="meta-upgrade-name">${upgrade.name}</div>
                        <div class="meta-upgrade-level">Level ${currentLevel}/${upgrade.maxLevel}</div>
                        <div class="meta-upgrade-effect">${upgrade.description}</div>
                        <div class="meta-upgrade-cost">${isMaxed ? 'MAXED' : `Cost: ${cost} cores`}</div>
                    </div>
                `;
            }).join('');

            // Add click handlers
            grid.querySelectorAll('.meta-upgrade-card:not(.maxed)').forEach(card => {
                card.onclick = () => {
                    const upgradeId = card.dataset.upgrade;
                    const result = this.metaProgression.purchaseUpgrade(upgradeId);
                    if (result.success) {
                        this.audio.playUIClick();
                        renderUpgrades();
                    }
                };
            });
        };

        renderUpgrades();
        modal.classList.remove('hidden');

        closeBtn.onclick = () => {
            modal.classList.add('hidden');
            this.updateTitleProgression();
        };

        const handleEsc = (e) => {
            if (e.code === 'Escape' && !modal.classList.contains('hidden')) {
                modal.classList.add('hidden');
                this.updateTitleProgression();
                window.removeEventListener('keydown', handleEsc);
            }
        };
        window.addEventListener('keydown', handleEsc);
    }

    /**
     * Show character store modal for purchasing characters with data cores
     */
    showCharacterStoreModal() {
        const modal = document.getElementById('char-store-modal');
        const grid = document.getElementById('char-store-grid');
        const coresDisplay = document.getElementById('char-store-cores');
        const closeBtn = document.getElementById('char-store-close-btn');

        const renderCharacters = () => {
            const cores = this.metaProgression.dataCores;
            coresDisplay.textContent = cores;

            grid.innerHTML = this.characterSystem.characters.map(char => {
                const isUnlocked = this.characterSystem.isUnlocked(char.id);
                const unlockInfo = this.characterSystem.getUnlockInfo(char.id);
                const cost = unlockInfo.coreCost;
                const isSecret = unlockInfo.tier === 'secret';
                const canAfford = cost && cores >= cost;
                const canPurchase = !isUnlocked && cost && canAfford;

                // Secret characters show as ??? if not unlocked
                const displayName = isSecret && !isUnlocked ? '??????' : char.name;
                const displayTitle = isSecret && !isUnlocked ? '?????????' : char.title;
                const displayPassive = isSecret && !isUnlocked ? '???????????????' : (char.passive?.name || 'None');

                let costDisplay = '';
                if (isUnlocked) {
                    costDisplay = '✓ UNLOCKED';
                } else if (isSecret) {
                    costDisplay = '??? (Cannot Purchase)';
                } else if (cost) {
                    costDisplay = `${cost} CORES`;
                } else {
                    costDisplay = 'FREE';
                }

                let cardClass = 'char-store-card';
                if (isUnlocked) cardClass += ' owned';
                else if (isSecret) cardClass += ' secret-locked';
                else if (canAfford) cardClass += ' affordable';

                return `
                    <div class="${cardClass}" data-char="${char.id}" style="border-color: ${isUnlocked ? '#00ff88' : char.color}40;">
                        <div class="char-store-tier">${unlockInfo.tier}</div>
                        <div class="char-store-name" style="color: ${char.color};">${displayName}</div>
                        <div class="char-store-title">${displayTitle}</div>
                        <div class="char-store-passive">${displayPassive}</div>
                        <div class="char-store-unlock">${isSecret && !isUnlocked ? '???' : unlockInfo.condition}</div>
                        <div class="char-store-cost">${costDisplay}</div>
                    </div>
                `;
            }).join('');

            // Add click handlers for purchasable characters
            grid.querySelectorAll('.char-store-card:not(.owned):not(.secret-locked)').forEach(card => {
                card.onclick = () => {
                    const charId = card.dataset.char;
                    const unlockInfo = this.characterSystem.getUnlockInfo(charId);
                    const cost = unlockInfo.coreCost;

                    if (cost && this.metaProgression.dataCores >= cost) {
                        // Purchase the character
                        this.metaProgression.dataCores -= cost;
                        this.metaProgression.save();
                        this.characterSystem.unlockCharacter(charId);
                        this.audio.playUIClick();
                        this.hud.addMessage(`${charId.toUpperCase()} UNLOCKED!`, 'evolution');
                        renderCharacters();
                    }
                };
            });
        };

        renderCharacters();
        modal.classList.remove('hidden');

        closeBtn.onclick = () => {
            modal.classList.add('hidden');
        };

        const handleEsc = (e) => {
            if (e.code === 'Escape' && !modal.classList.contains('hidden')) {
                modal.classList.add('hidden');
                window.removeEventListener('keydown', handleEsc);
            }
        };
        window.addEventListener('keydown', handleEsc);
    }

    /**
     * Show achievements modal
     */
    showAchievementsModal() {
        const modal = document.getElementById('achievements-modal');
        const grid = document.getElementById('achievements-grid');
        const unlockedEl = document.getElementById('achievements-unlocked');
        const totalEl = document.getElementById('achievements-total');
        const percentEl = document.getElementById('achievements-percent');
        const closeBtn = document.getElementById('achievements-close-btn');

        const defs = this.achievements.definitions;
        const unlocked = defs.filter(d => this.achievements.isUnlocked(d.id)).length;
        const total = defs.length;

        unlockedEl.textContent = unlocked;
        totalEl.textContent = total;
        percentEl.textContent = `${Math.round((unlocked / total) * 100)}%`;

        grid.innerHTML = defs.map(ach => {
            const isUnlocked = this.achievements.isUnlocked(ach.id);
            const progress = this.achievements.getProgress(ach.id);
            const hideDetails = ach.secret && !isUnlocked;
            let progressHtml = '';
            if (!isUnlocked && progress) {
                const pct = Math.min(100, Math.round((progress[0] / progress[1]) * 100));
                progressHtml = `
                    <div class="achievement-progress">
                        <div class="achievement-progress-fill" style="width:${pct}%"></div>
                        <span class="achievement-progress-text">${Math.min(progress[0], progress[1])}/${progress[1]}</span>
                    </div>`;
            }
            return `
                <div class="achievement-card ${isUnlocked ? 'unlocked' : 'locked'}">
                    <div class="achievement-icon">${hideDetails ? '❓' : ach.icon}</div>
                    <div class="achievement-info">
                        <div class="achievement-name">${hideDetails ? '???' : ach.name}</div>
                        <div class="achievement-desc">${hideDetails ? 'Hidden — find it yourself' : ach.desc}</div>
                        ${progressHtml}
                    </div>
                    <div class="achievement-cores">${isUnlocked ? '✓' : '+' + ach.cores + '◆'}</div>
                </div>
            `;
        }).join('');

        modal.classList.remove('hidden');
        this.audio.playUIClick();

        closeBtn.onclick = () => {
            modal.classList.add('hidden');
        };

        const handleEsc = (e) => {
            if (e.code === 'Escape' && !modal.classList.contains('hidden')) {
                modal.classList.add('hidden');
                window.removeEventListener('keydown', handleEsc);
            }
        };
        window.addEventListener('keydown', handleEsc);
    }

    /**
     * Get unlocked achievements from storage
     */
    getUnlockedAchievements() {
        return this.achievements.unlocked;
    }

    /**
     * Unlock an achievement
     */
    unlockAchievement(id) {
        this.achievements.unlock(id, this);
    }

    /**
     * Show audio settings modal
     */
    showAudioModal() {
        const modal = document.getElementById('audio-modal');
        const closeBtn = document.getElementById('audio-close-btn');
        const musicSlider = document.getElementById('music-volume');
        const sfxSlider = document.getElementById('sfx-volume');
        const voiceSlider = document.getElementById('voice-volume');
        const musicValue = document.getElementById('music-volume-value');
        const sfxValue = document.getElementById('sfx-volume-value');
        const voiceValue = document.getElementById('voice-volume-value');
        const muteToggle = document.getElementById('mute-all');

        // Load current values
        const audioSettings = this.getAudioSettings();
        musicSlider.value = audioSettings.music;
        sfxSlider.value = audioSettings.sfx;
        voiceSlider.value = audioSettings.voice;
        musicValue.textContent = `${audioSettings.music}%`;
        sfxValue.textContent = `${audioSettings.sfx}%`;
        voiceValue.textContent = `${audioSettings.voice}%`;
        muteToggle.checked = this.audio.isMuted();

        // Music volume handler
        musicSlider.oninput = () => {
            const val = musicSlider.value;
            musicValue.textContent = `${val}%`;
            this.audio.setMusicVolume(val / 100);
            this.saveAudioSettings({ ...this.getAudioSettings(), music: parseInt(val) });
        };

        // SFX volume handler
        sfxSlider.oninput = () => {
            const val = sfxSlider.value;
            sfxValue.textContent = `${val}%`;
            this.audio.setSfxVolume(val / 100);
            this.saveAudioSettings({ ...this.getAudioSettings(), sfx: parseInt(val) });
        };

        // Voice volume handler
        voiceSlider.oninput = () => {
            const val = voiceSlider.value;
            voiceValue.textContent = `${val}%`;
            if (this.voiceSystem) {
                this.voiceSystem.setVolume(val / 100);
            }
            this.saveAudioSettings({ ...this.getAudioSettings(), voice: parseInt(val) });
        };

        // Mute toggle handler
        muteToggle.onchange = () => {
            if (muteToggle.checked) {
                this.audio.mute();
            } else {
                this.audio.unmute();
            }
            // Update mute button on title screen
            const muteBtn = document.getElementById('mute-btn');
            if (muteBtn) this.updateMuteButton(muteBtn);
        };

        // Comfort options
        const comfort = window.comfortSettings;
        const shakeSlider = document.getElementById('shake-strength');
        const shakeValue = document.getElementById('shake-strength-value');
        const flashToggle = document.getElementById('reduce-flashing');
        shakeSlider.value = comfort.shake;
        shakeValue.textContent = `${comfort.shake}%`;
        flashToggle.checked = comfort.reduceFlashing;
        shakeSlider.oninput = () => {
            shakeValue.textContent = `${shakeSlider.value}%`;
            comfort.set('shake', parseInt(shakeSlider.value));
        };
        flashToggle.onchange = () => comfort.set('reduceFlashing', flashToggle.checked);

        // Let arrows and Space drive the sliders and toggles, not the game
        modal.onkeydown = (e) => {
            if (e.target.tagName === 'INPUT' && e.code !== 'Escape') e.stopPropagation();
        };

        modal.classList.remove('hidden');
        this.audio.playUIClick();

        const close = () => {
            modal.classList.add('hidden');
            window.removeEventListener('keydown', handleEsc);
        };
        const handleEsc = (e) => {
            if (e.code === 'Escape') close();
        };
        closeBtn.onclick = close;
        window.addEventListener('keydown', handleEsc);
    }

    isSettingsOpen() {
        const modal = document.getElementById('audio-modal');
        return !!modal && !modal.classList.contains('hidden');
    }

    /**
     * Get audio settings from storage
     */
    getAudioSettings() {
        try {
            return JSON.parse(localStorage.getItem('iteration_audio_settings') || '{"music":70,"sfx":80,"voice":80}');
        } catch (e) {
            return { music: 70, sfx: 80, voice: 80 };
        }
    }

    /**
     * Save audio settings to storage
     */
    saveAudioSettings(settings) {
        try {
            localStorage.setItem('iteration_audio_settings', JSON.stringify(settings));
        } catch (e) {}
    }

    /**
     * Show cosmetic unlock celebration
     */
    showCosmeticUnlockCelebration(item) {
        const overlay = document.getElementById('unlock-celebration');
        const iconEl = document.getElementById('celebration-icon');
        const nameEl = document.getElementById('celebration-name');
        const rarityEl = document.getElementById('celebration-rarity');

        // Set item details
        iconEl.textContent = item.icon || (item.type === 'hat' ? '🎩' : '👔');
        nameEl.textContent = item.name.toUpperCase();

        // Set rarity class and text
        const rarity = item.rarity || 'common';
        rarityEl.textContent = rarity.toUpperCase();
        rarityEl.className = 'celebration-rarity ' + rarity;

        // Play celebration sound
        this.audio.playEvolutionSound();

        // Show overlay
        overlay.classList.remove('hidden');

        // Click to dismiss
        overlay.onclick = () => {
            overlay.classList.add('hidden');
            overlay.onclick = null;
        };

        // Also dismiss with any key
        const handleKey = (e) => {
            overlay.classList.add('hidden');
            overlay.onclick = null;
            window.removeEventListener('keydown', handleKey);
        };
        window.addEventListener('keydown', handleKey);
    }

    /**
     * Toggle god mode for testing
     */
    toggleGodMode(btn) {
        this.godMode = !this.godMode;
        this.updateGodModeButton(btn);
        this.audio.playUIClick();
    }

    /**
     * Update god mode button appearance
     */
    updateGodModeButton(btn) {
        if (!btn) return;
        const textEl = btn.querySelector('.btn-text');
        const iconEl = btn.querySelector('.btn-icon');

        if (this.godMode) {
            textEl.textContent = 'GOD MODE ON';
            iconEl.textContent = '⚡';
            btn.style.background = 'rgba(255, 215, 0, 0.2)';
            btn.style.borderColor = '#ffd700';
            btn.style.color = '#ffd700';
        } else {
            textEl.textContent = 'GOD MODE';
            iconEl.textContent = '👁';
            btn.style.background = '';
            btn.style.borderColor = '';
            btn.style.color = '';
        }
    }

    /**
     * Toggle unlock all characters
     */
    toggleUnlockAll(btn) {
        this.allUnlocked = !this.allUnlocked;

        if (this.allUnlocked) {
            this.characterSystem.unlockAllCharacters();
        } else {
            this.characterSystem.resetUnlocks();
        }

        this.updateUnlockAllButton(btn);
        this.audio.playUIClick();
    }

    /**
     * Update unlock all button appearance
     */
    updateUnlockAllButton(btn) {
        if (!btn) return;
        const textEl = btn.querySelector('.btn-text');
        const iconEl = btn.querySelector('.btn-icon');

        if (this.allUnlocked) {
            textEl.textContent = 'ALL UNLOCKED';
            iconEl.textContent = '✓';
            btn.style.background = 'rgba(0, 255, 136, 0.2)';
            btn.style.borderColor = '#00ff88';
            btn.style.color = '#00ff88';
        } else {
            textEl.textContent = 'UNLOCK ALL';
            iconEl.textContent = '🔓';
            btn.style.background = '';
            btn.style.borderColor = '';
            btn.style.color = '';
        }
    }

    /**
     * Show character selection screen
     */
    showCharacterSelect() {
        // Log who called this function for debugging
        console.log('showCharacterSelect called, current state:', this.state, new Error().stack);

        // Prevent showing character select if already playing or in wrong state
        if (this.state === 'playing' || this.state === 'controls' || this.showingCharacterSelect) {
            console.log('showCharacterSelect BLOCKED - already in state:', this.state);
            return;
        }

        this.state = 'character_select';
        this.showingCharacterSelect = true;

        // Track when character select was shown to prevent accidental clicks
        this.charSelectShownAt = Date.now();

        const modal = document.getElementById('character-modal');
        const grid = document.getElementById('character-grid');

        // Clear previous
        grid.innerHTML = '';

        let selectedIndex = 0;
        // Find first unlocked character for default selection
        const unlockedChars = this.characterSystem.characters.filter(c => this.characterSystem.isUnlocked(c.id));

        // Create character cards
        this.characterSystem.characters.forEach((char, index) => {
            const isUnlocked = this.characterSystem.isUnlocked(char.id);
            const unlockInfo = this.characterSystem.getUnlockInfo(char.id);
            const isFirstUnlocked = unlockedChars[0]?.id === char.id;

            const card = document.createElement('div');
            card.className = 'character-card' + (isFirstUnlocked ? ' selected' : '') + (!isUnlocked ? ' locked' : '');
            card.style.setProperty('--char-color', isUnlocked ? char.color : '#333333');
            card.style.setProperty('--eye-color', isUnlocked ? char.eyeColor : '#666666');
            card.dataset.index = index;
            card.dataset.charId = char.id;
            card.dataset.unlocked = isUnlocked;

            if (isUnlocked) {
                const statBars = this.characterSystem.getStatBars(char.id);
                card.innerHTML = `
                    <div class="character-avatar">
                        <div class="character-avatar-inner">
                            <div class="character-avatar-eye"></div>
                        </div>
                    </div>
                    <div class="character-name">${char.name}</div>
                    <div class="character-subtitle">${char.subtitle}</div>
                    <div class="character-description">${char.description}</div>
                    <div class="character-stats">
                        ${statBars.map(stat => `
                            <div class="stat-row">
                                <span class="stat-name">${stat.name}</span>
                                <div class="stat-bar-bg">
                                    <div class="stat-bar-fill" style="width: ${stat.value}%; background: ${stat.color}"></div>
                                </div>
                            </div>
                        `).join('')}
                    </div>
                    <div class="character-special">
                        <div class="special-name">${char.special.name}</div>
                        <div class="special-desc">${char.special.description}</div>
                    </div>
                `;

                card.addEventListener('click', (e) => {
                    // Prevent accidental selection from double-clicks during cutscene skip
                    if (Date.now() - this.charSelectShownAt < 300) {
                        console.log('Ignoring click - character select just appeared');
                        e.preventDefault();
                        e.stopPropagation();
                        return;
                    }
                    this.selectCharacter(char.id);
                });
            } else {
                // Locked character display
                card.innerHTML = `
                    <div class="character-avatar locked-avatar">
                        <div class="character-avatar-inner">
                            <div class="lock-icon">🔒</div>
                        </div>
                    </div>
                    <div class="character-name locked-name">???</div>
                    <div class="character-subtitle">${unlockInfo.hint || 'Unknown'}</div>
                    <div class="character-description locked-desc">
                        <div class="unlock-condition">${unlockInfo.condition}</div>
                    </div>
                    <div class="character-special locked-special">
                        <div class="special-name">LOCKED</div>
                        <div class="special-desc">Cost: ${unlockInfo.coreCost} cores</div>
                    </div>
                `;

                card.addEventListener('click', (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    // Could add purchase prompt here later
                    this.hud.addMessage(`LOCKED: ${unlockInfo.condition}`, 'warning');
                });
            }

            grid.appendChild(card);
        });

        modal.classList.remove('hidden');

        // Back button handler
        const backBtn = document.getElementById('character-back-btn');
        this.charSelectBackHandler = (e) => {
            e.preventDefault();
            e.stopPropagation();
            this.hideCharacterSelect();
        };
        backBtn.addEventListener('click', this.charSelectBackHandler);

        // Keyboard navigation - only navigate between unlocked characters
        const unlockedIndices = this.characterSystem.characters
            .map((c, i) => this.characterSystem.isUnlocked(c.id) ? i : -1)
            .filter(i => i >= 0);
        let unlockedSelIndex = 0;

        this.charSelectKeyHandler = (e) => {
            const cards = grid.querySelectorAll('.character-card');

            if (e.code === 'ArrowRight' || e.code === 'ArrowDown') {
                cards[unlockedIndices[unlockedSelIndex]].classList.remove('selected');
                unlockedSelIndex = (unlockedSelIndex + 1) % unlockedIndices.length;
                cards[unlockedIndices[unlockedSelIndex]].classList.add('selected');
            } else if (e.code === 'ArrowLeft' || e.code === 'ArrowUp') {
                cards[unlockedIndices[unlockedSelIndex]].classList.remove('selected');
                unlockedSelIndex = (unlockedSelIndex - 1 + unlockedIndices.length) % unlockedIndices.length;
                cards[unlockedIndices[unlockedSelIndex]].classList.add('selected');
            } else if (e.code === 'Enter' || e.code === 'Space') {
                const charId = this.characterSystem.characters[unlockedIndices[unlockedSelIndex]].id;
                if (this.characterSystem.isUnlocked(charId)) {
                    this.selectCharacter(charId);
                }
            } else if (e.code === 'Escape') {
                this.hideCharacterSelect();
            }
        };
        window.addEventListener('keydown', this.charSelectKeyHandler);
    }

    /**
     * Hide character select and return to main menu
     */
    hideCharacterSelect() {
        // Don't hide if we're already playing or in wrong state
        if (this.state === 'playing' || this.state === 'controls') {
            console.log('hideCharacterSelect blocked - in state:', this.state);
            return;
        }

        const modal = document.getElementById('character-modal');
        modal.classList.add('hidden');

        // Remove keyboard handler
        if (this.charSelectKeyHandler) {
            window.removeEventListener('keydown', this.charSelectKeyHandler);
            this.charSelectKeyHandler = null;
        }

        // Remove back button handler
        const backBtn = document.getElementById('character-back-btn');
        if (backBtn && this.charSelectBackHandler) {
            backBtn.removeEventListener('click', this.charSelectBackHandler);
            this.charSelectBackHandler = null;
        }

        this.showingCharacterSelect = false;

        // Forget a queued Boss Rush or level select
        this.bossRushPending = false;
        this.pendingBossOnly = false;
        this.currentLevel = 1;
        this.roomNumber = 1;
        this.currentZoneIndex = 0;
        this.currentZone = this.zones[0];

        // Show title screen again with proper button handlers
        this.showTitleScreen();
    }

    /**
     * Select a character and proceed
     */
    selectCharacter(charId) {
        this.characterSystem.select(charId);

        // Hide modal
        const modal = document.getElementById('character-modal');
        modal.classList.add('hidden');

        // Remove keyboard handler
        if (this.charSelectKeyHandler) {
            window.removeEventListener('keydown', this.charSelectKeyHandler);
            this.charSelectKeyHandler = null;
        }

        // Remove back button handler
        const backBtn = document.getElementById('character-back-btn');
        if (backBtn && this.charSelectBackHandler) {
            backBtn.removeEventListener('click', this.charSelectBackHandler);
            this.charSelectBackHandler = null;
        }

        this.showingCharacterSelect = false;

        // Flash effect
        const char = this.characterSystem.getSelected();
        this.renderer.flash(char.color, 0.5);

        this.hud.addMessage(`OPERATIVE ${char.name} SELECTED`, 'system');

        // Show meta bonuses if any
        const bonuses = this.metaProgression.calculateBonuses();
        if (bonuses.healthBonus > 0 || bonuses.damageBonus > 0) {
            this.hud.addMessage(`META BONUSES ACTIVE`, 'system');
        }

        // Proceed to controls
        this.showControlsModal();
    }

    /**
     * Show controls modal
     */
    showControlsModal() {
        this.state = 'controls';

        const modal = document.getElementById('controls-modal');
        const startButton = document.getElementById('start-button');
        const dontShowCheckbox = document.getElementById('dont-show-again');

        // Check localStorage for preference
        const skipControls = localStorage.getItem('iteration_skip_controls') === 'true';

        // On mobile, skip controls modal entirely (it's hidden by CSS anyway)
        const isMobile = this.input.isTouchEnabled() ||
            /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);

        if (skipControls || isMobile) {
            this.startGame();
            return;
        }

        modal.classList.remove('hidden');

        // Handle key press - store as instance property for cleanup
        const handleControlsKey = (e) => {
            if (this.state === 'controls' && (e.code === 'Space' || e.code === 'Enter')) {
                e.preventDefault();
                cleanup();
                this.startGame();
            }
        };
        this.controlsKeyHandler = handleControlsKey;

        // Cleanup function to remove all handlers
        const cleanup = () => {
            startButton.removeEventListener('click', handleStart);
            startButton.removeEventListener('touchend', handleStart);
            if (this.controlsKeyHandler) {
                window.removeEventListener('keydown', this.controlsKeyHandler);
                this.controlsKeyHandler = null;
            }
            modal.classList.add('hidden');
        };

        // Handle start button click (with touch support)
        const handleStart = (e) => {
            if (e) {
                e.preventDefault();
                e.stopPropagation();
            }
            if (dontShowCheckbox.checked) {
                localStorage.setItem('iteration_skip_controls', 'true');
            }
            cleanup();
            this.startGame();
        };

        startButton.addEventListener('click', handleStart);
        startButton.addEventListener('touchend', handleStart);
        window.addEventListener('keydown', handleControlsKey);
    }

    /**
     * Start the actual gameplay
     */
    startGame() {
        this.beginRun();
        const char = this.characterSystem.getSelected();

        // Defensive cleanup - ensure no stale handlers or callbacks
        if (this.charSelectKeyHandler) {
            window.removeEventListener('keydown', this.charSelectKeyHandler);
            this.charSelectKeyHandler = null;
        }
        if (this.controlsKeyHandler) {
            window.removeEventListener('keydown', this.controlsKeyHandler);
            this.controlsKeyHandler = null;
        }
        // Clear cutscene callback to prevent any delayed calls
        if (this.cutsceneSystem) {
            this.cutsceneSystem.onComplete = null;
        }
        this.showingCharacterSelect = false;

        // Play spawn voice line
        const isFirstRun = this.voiceSystem.runCount <= 1;
        this.voiceSystem.onSpawn(isFirstRun);
        this.voiceSystem.resetRun();

        // Play simulation drop sound - you're being thrown into the AI simulation
        this.audio.playSimulationDrop();

        // Visual effect - flash and shake to feel like dropping in
        this.renderer.flash('#00f0ff', 0.8);
        setTimeout(() => this.renderer.flash('#ff00aa', 0.5), 200);
        this.camera.addShake(20, 45);

        // Delayed message for immersion
        setTimeout(() => {
            this.hud.addMessage(`${char.name} ONLINE - SIMULATION INITIALIZED`, 'system');
        }, 500);

        // Start gameplay music after the drop sound settles
        const runId = this.runId;
        setTimeout(() => {
            if (this.runId === runId) this.audio.startGameplayMusic();
        }, 2500);
    }

    /**
     * Everything a fresh run needs, whether it starts from the menu or from
     * the restart button. Assumes the operative is already selected.
     */
    beginRun() {
        this.clearRunState();
        this.state = 'playing';
        this.runStartTime = Date.now();
        this.zoneStartTime = Date.now();
        this.levelStartTime = Date.now();
        this.bossStartTime = null;

        // Operative, cosmetics and permanent upgrades
        const char = this.characterSystem.getSelected();
        const player = this.player;
        this.characterSystem.applyToPlayer(player);
        this.cosmeticsSystem.applySuitToPlayer(player);
        this.metaProgression.applyToPlayer(player, this);
        player.onDamaged = (amount) => this.onPlayerDamaged(amount);
        player.active = true;

        // Later starts (level select) get resources to match
        const skipped = this.currentLevel - 1;
        this.cycles.reset(
            player.startingCycles + player.metaBonuses.startingCycles + skipped * 150
        );
        if (skipped > 0) this.bladeEvolution.addXP(skipped * 150);
        this.updatePlayerBlade();

        this.runStats.startRun(char.name);
        this.passives.onRunStart();
        this.updatePlayerModifiers();

        this.enterRoom(this.pendingBossOnly);
        this.pendingBossOnly = false;

        this.player.weaponStyle = 'sword';
        this.showControls = true;
        if (this.input.touchControls) {
            this.input.touchControls.show();
            this.input.touchControls.setActiveWeapon(this.weaponSystem.activeSlot);
        }

        // Boss Rush entry point (queued from the title screen or a restart)
        if (this.bossRushPending) {
            this.bossRushPending = false;
            this.beginBossRush();
        }
    }

    /**
     * Wipe everything that belongs to a single run
     */
    clearRunState() {
        this.runId++;
        this.runTimers = [];
        this.isPaused = false;
        this.showingUpgrades = false;
        this.levelTransition = false;
        this.levelComplete = false;
        this.victoryActive = false;
        this.victoryWaiting = false;
        this.victoryWaitStartTime = null;
        this.finalBossIntroActive = false;
        this.finalBossIntroSequence = null;
        this.hitStopFrames = 0;
        this.camera.shake.trauma = 0;
        this.input.clearBuffers();
        this.accumulator = 0;

        this.killCount = 0;
        this.totalKills = 0;
        this.runBossKills = 0;
        this.rerollCount = 0;
        this.currentKillStreak = 0;
        this.highestKillStreak = 0;
        this.comboCount = 0;
        this.comboTimer = 0;
        this.comboMilestone = 0;
        this.comboBest = 0;
        this.damageTakenInZone = false;
        this.damageTakenDuringBoss = false;
        this.bossRush = null;
        this.levelRewards = this.createEmptyLevelRewards();

        this.boss = null;
        this.bossSpawned = false;
        this.enemies = [];
        this.laserProjectiles = [];
        this.laserHits = [];
        this.bladeWaves = [];
        this.explosions = [];
        this.chainLightnings = [];
        this.floatingTexts = [];

        this.bladeEvolution.reset();
        this.upgradeSystem.reset();
        this.dropSystem.reset();
        this.weaponSystem.reset();
        this.ghostSystem.reset();
        this.activeImbue = null;
        this.tempBuffs = {
            damageBoost: 1.0,
            speedBoost: 1.0,
            xpMultiplier: 1.0,
            shield: false,
            shieldHits: 0,
            invincible: false,
            magnetRange: 60
        };
        this.permanentBuffs = { damage: 1.0 };

        const player = this.player;
        player.velocityX = 0;
        player.velocityY = 0;
        player.knockbackFrames = 0;
        player.invincibilityFrames = 0;
        player.isAttacking = false;
        player.isCharging = false;
        player.isDashing = false;
        player.attackFrame = 0;
        player.attackCooldown = 0;
        player.dashCooldown = 0;
        player.chargeLevel = 0;
        player.specialMeter = 0;
        player.isUsingSpecial = false;
        player.specialTimer = 0;
        player.groundPlatform = null;
    }

    /**
     * Refresh the player's live multipliers. Runs every frame because
     * upgrades, drops and low-health bonuses change them mid-fight.
     */
    updatePlayerModifiers() {
        const player = this.player;
        player.speedMult = (player.baseSpeedMultiplier || 1) *
            this.upgradeSystem.getSpeedMultiplier(player) *
            this.tempBuffs.speedBoost;
        player.attackSpeedMult = Utils.clamp(
            (player.baseAttackSpeedMultiplier || 1) *
            this.weaponSystem.getSpeedMultiplier() *
            this.upgradeSystem.modifiers.attackSpeedMultiplier,
            0.5, 3
        );
        player.weaponRange = this.weaponSystem.getRange();
    }

    /**
     * Side effects shared by every source of damage to the player
     */
    onPlayerDamaged(amount) {
        this.runStats.recordDamageTaken(amount);
        this.damageTakenInZone = true;
        if (this.boss && this.boss.active) this.damageTakenDuringBoss = true;
        this.passives.onPlayerDamaged();

        // Reactive Armor: retaliate against whatever is close enough to hit back
        const thorns = this.upgradeSystem.modifiers.thornsPercent;
        if (thorns > 0) {
            const px = this.player.x + this.player.width / 2;
            const py = this.player.y + this.player.height / 2;
            const targets = this.boss && this.boss.active
                ? [...this.enemies, this.boss]
                : this.enemies;
            for (const target of targets) {
                if (!target.active) continue;
                const dist = Utils.distance(px, py, target.x + target.width / 2, target.y + target.height / 2);
                if (dist < 130 + target.width / 2) target.takeDamage(Math.ceil(amount * thorns));
            }
            this.spawnExplosionParticles(px, py, 130);
        }
    }

    /**
     * Copy end-of-run totals into the stats record the leaderboards read
     */
    finalizeRunStats() {
        const run = this.runStats.currentRun;
        run.cyclesGained = Math.floor(this.cycles.totalGained);
        run.cyclesSpent = Math.floor(this.cycles.totalSpent);
        this.runStats.setFinalCycles(this.cycles.getCycles());
        this.runStats.recordBladeEvolution(this.bladeEvolution.currentTier);
    }

    /**
     * Pausing is only allowed during live play, never underneath the
     * level-up screens, the final boss intro or the ending
     */
    canTogglePause() {
        return this.state === 'playing' && !this.levelTransition && !this.showingFAQ &&
            !this.finalBossIntroActive && !this.victoryWaiting && !this.victoryActive &&
            !this.isSettingsOpen();
    }

    /**
     * Handle window resize
     */
    handleResize() {
        this.renderer.resize();
        this.hud.resize(this.canvas.width, this.canvas.height);
        if (this.renderer3d) {
            this.renderer3d.resize();
        }
    }

    /**
     * Setup mobile-specific support
     */
    setupMobileSupport() {
        // Resume audio context on any touch (required for mobile)
        const resumeAudio = () => {
            if (this.audio) {
                this.audio.init();
                this.audio.resume();
            }
        };

        // Add touch listeners to document for audio resume
        document.addEventListener('touchstart', resumeAudio, { once: true, passive: true });
        document.addEventListener('touchend', resumeAudio, { once: true, passive: true });

        // Prevent default touch behaviors on canvas ONLY if not touching touch controls
        // This prevents scrolling/zooming but allows touch controls to work
        this.canvas.addEventListener('touchstart', (e) => {
            // Only prevent default if the touch is directly on canvas
            // Touch controls have their own event handlers
            if (e.target === this.canvas) {
                e.preventDefault();
            }
        }, { passive: false });

        this.canvas.addEventListener('touchmove', (e) => {
            if (e.target === this.canvas) {
                e.preventDefault();
            }
        }, { passive: false });

        // Detect mobile and log
        const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);
        if (isMobile) {
            console.log('Mobile device detected - touch controls enabled');
        }
    }

    /**
     * Toggle pause state
     */
    togglePause() {
        this.isPaused = !this.isPaused;
        if (this.isPaused) {
            this.hud.addMessage('SIMULATION PAUSED', 'system');
        }
    }

    /**
     * Toggle FAQ/Help screen
     */
    toggleFAQ() {
        const faqModal = document.getElementById('faq-modal');
        if (!faqModal) return;

        if (faqModal.classList.contains('hidden')) {
            // Open FAQ
            faqModal.classList.remove('hidden');
            this.isPaused = true;
            this.showingFAQ = true;

            // Setup close handlers
            const closeBtn = document.getElementById('faq-close-btn');
            const handleClose = () => {
                faqModal.classList.add('hidden');
                this.isPaused = false;
                this.closeFAQ = null;
                // Cleared a beat later so the same Escape press can't also pause
                setTimeout(() => { this.showingFAQ = false; }, 0);
                closeBtn.removeEventListener('click', handleClose);
                window.removeEventListener('keydown', handleCloseKey);
            };

            const handleCloseKey = (e) => {
                // H is handled by the toggle in update()
                if (e.code === 'Escape' || e.code === 'Space') {
                    handleClose();
                }
            };

            this.closeFAQ = handleClose;
            closeBtn.addEventListener('click', handleClose);
            window.addEventListener('keydown', handleCloseKey);
        } else if (this.closeFAQ) {
            this.closeFAQ();
        }
    }

    /**
     * Promote an enemy to an elite variant: a random modifier, boosted
     * stats, and a visible aura. Elites drop boss-tier loot.
     */
    makeElite(enemy, type = null) {
        const pool = enemy.type === 'drone'
            ? ['corrupted', 'volatile', 'splitter']
            : ['corrupted', 'volatile'];
        enemy.elite = type || pool[Utils.randomInt(0, pool.length - 1)];

        // Stat boost (on top of level scaling)
        enemy.health = Math.floor(enemy.health * 1.5);
        enemy.maxHealth = enemy.health;
        enemy.damage = Math.floor(enemy.damage * 1.3);
        enemy.speed *= 1.15;
        if (enemy.shieldMax > 0) {
            enemy.shieldHealth = Math.floor(enemy.shieldHealth * 1.5);
            enemy.shieldMax = enemy.shieldHealth;
        }

        enemy.eliteAura = {
            corrupted: '#ff0044',
            volatile: '#ff8800',
            splitter: '#00ff88'
        }[enemy.elite];
    }

    /**
     * Centralized enemy-death effects. Runs exactly once per enemy for
     * every kill path (blade, waves, lasers, chain, DoT).
     */
    onEnemyDeath(enemy) {
        this.achievements.count('kills', this);
        this.awardKill(enemy);

        // Dead enemies leave the list before the 3D renderer sees them,
        // so their burst has to start here
        if (this.renderer3d && this.renderer3d.enabled) {
            this.renderer3d.spawnBurst(enemy.x + enemy.width / 2, enemy.y + enemy.height / 2,
                enemy.colorVariant.main, 18, 6);
        }

        if (!enemy.elite) return;
        this.achievements.count('elitesKilled', this);

        const cx = enemy.x + enemy.width / 2;
        const cy = enemy.y + enemy.height / 2;

        // Corrupted elites burst with boss-tier loot; the others still pay well
        this.dropSystem.rollDrops(cx, cy, enemy.elite === 'corrupted' ? 'boss' : 'elite');

        switch (enemy.elite) {
            case 'corrupted':
                this.hud.addMessage('ELITE PURGED — LOOT SECURED', 'success');
                break;

            case 'volatile': {
                // Death explosion: hurts the player if they linger
                this.spawnExplosionParticles(cx, cy, 110);
                this.camera.addShake(6, 12);
                if (this.player.active) {
                    const dx = (this.player.x + this.player.width / 2) - cx;
                    const dy = (this.player.y + this.player.height / 2) - cy;
                    if (Math.sqrt(dx * dx + dy * dy) < 110) {
                        const dmg = this.calculateDamageTaken(12);
                        if (dmg > 0 && this.player.takeDamage(dmg)) {
                            this.audio.playPlayerHurt();
                            this.cycles.applyDamagePenalty();
                            this.breakCombo();
                            this.currentKillStreak = 0;
                            if (this.player.health <= 0) this.handlePlayerDeath('enemy');
                        }
                    }
                }
                // Splash nearby enemies too
                for (const other of this.enemies) {
                    if (!other.active || other === enemy) continue;
                    const ox = (other.x + other.width / 2) - cx;
                    const oy = (other.y + other.height / 2) - cy;
                    if (Math.sqrt(ox * ox + oy * oy) < 110) {
                        other.takeDamage(20);
                    }
                }
                break;
            }

            case 'splitter': {
                // Splits into two weakened minis (which never split again)
                for (const dir of [-1, 1]) {
                    const mini = new Enemy(cx + dir * 24, cy - 10, 'drone');
                    mini.width = 24;
                    mini.height = 24;
                    mini.health = Math.max(10, Math.floor(enemy.maxHealth * 0.2));
                    mini.maxHealth = mini.health;
                    mini.damage = Math.max(4, Math.floor(enemy.damage * 0.5));
                    mini.speed = enemy.speed * 1.3;
                    mini.rewardScale = 0.4;
                    mini.velocityX = dir * 5;
                    mini.velocityY = -6;
                    this.enemies.push(mini);
                    // New spawns count toward the room's kill quota
                    this.maxEnemiesInLevel++;
                }
                this.hud.addMessage('SPLITTER FRAGMENTS!', 'warning');
                break;
            }
        }
    }

    /* ============================================================
       BOSS RUSH
       All five guardians back to back, timed, on one arena.
       ============================================================ */

    startBossRushFromTitle() {
        this.bossRushPending = true;
        this.showCharacterSelect();
    }

    beginBossRush() {
        this.bossRush = {
            active: true,
            index: 0,
            sequence: [1, 2, 3, 4, 12],
            startTime: Date.now()
        };

        // Clean arena: no trash mobs, no exit
        this.enemies = [];
        this.maxEnemiesInLevel = 0;
        this.enemiesKilledInLevel = 0;
        this.interactables = this.interactables.filter(i => i.type === 'health_potion');

        this.hud.addMessage('◈ BOSS RUSH — FIVE GUARDIANS, ONE ARENA ◈', 'warning');
        this.later(() => this.spawnRushBoss(), 90);
    }

    spawnRushBoss() {
        if (!this.bossRush || !this.bossRush.active || this.state !== 'playing') return;

        const level = this.bossRush.sequence[this.bossRush.index];
        // Level 12 is the final boss; getNameForLevel wraps, so pin the name
        const bossName = level === 12 ? 'CORRUPTED CORE' : Boss.getNameForLevel(level);

        this.hud.showBossWarning(bossName);
        this.audio.playBossWarning();
        this.audio.startBossMusic();
        this.renderer.triggerBossKanjiRain(120);
        this.camera.addShake(10, 40);

        const roomWidth = this.currentRoom ? this.currentRoom.width : 1600;
        this.boss = new Boss(roomWidth - 200, 400, level);
        this.boss.name = bossName;
        this.bossSpawned = true;
        this.bossStartTime = Date.now();
        this.damageTakenDuringBoss = false;
        this.hud.addMessage(
            `GAUNTLET ${this.bossRush.index + 1}/${this.bossRush.sequence.length}: ${bossName}`,
            'warning'
        );
    }

    advanceBossRush() {
        this.bossRush.index++;
        this.boss = null;
        this.bossSpawned = false;

        if (this.bossRush.index >= this.bossRush.sequence.length) {
            this.finishBossRush();
            return;
        }

        const remaining = this.bossRush.sequence.length - this.bossRush.index;
        this.hud.addMessage(`GUARDIAN DOWN — ${remaining} REMAIN`, 'evolution');
        this.later(() => this.spawnRushBoss(), 150);
    }

    finishBossRush() {
        const timeMs = Date.now() - this.bossRush.startTime;
        this.bossRush.active = false;
        this.bossSpawned = true; // The arena stays quiet until the menu returns

        this.achievements.unlock('boss_rush_complete', this);
        const result = this.leaderboard.submitBossRush(
            timeMs,
            this.characterSystem.getSelected().name
        );

        const secs = (timeMs / 1000).toFixed(1);
        this.renderer.flash('#ffd700', 0.7);
        this.hud.addMessage(`◈ GAUNTLET COMPLETE — ${secs}s ◈`, 'evolution');
        if (result && result.rank === 1) {
            this.hud.addMessage('NEW BOSS RUSH RECORD!', 'evolution');
        }

        // Cores payout scales with speed (faster = more)
        const cores = Math.max(50, Math.floor(300 - timeMs / 2000));
        this.metaProgression.dataCores += cores;
        this.metaProgression.totalDataCoresEarned += cores;
        this.metaProgression.saveToStorage();
        this.hud.addMessage(`+${cores} DATA CORES`, 'success');

        this.later(() => this.returnToMainMenu(), 300);
    }

    /* ============================================================
       TUTORIAL HINTS
       One-time contextual prompts that fire the moment a mechanic
       becomes relevant, instead of hoping players read the codex.
       ============================================================ */

    loadHintsSeen() {
        try {
            return JSON.parse(localStorage.getItem('iteration_hints_seen') || '{}');
        } catch (e) {
            return {};
        }
    }

    showHintOnce(id, text) {
        if (this.hintsSeen[id] || this.activeHintCooldown > 0) return;
        this.hintsSeen[id] = true;
        try {
            localStorage.setItem('iteration_hints_seen', JSON.stringify(this.hintsSeen));
        } catch (e) {}
        this.hud.showHint(text);
        this.activeHintCooldown = 420; // 7s gap so hints never stack
    }

    updateTutorialHints() {
        if (this.activeHintCooldown > 0) this.activeHintCooldown--;
        if (!this.player || !this.player.active) return;

        const runTime = Date.now() - (this.runStartTime || Date.now());

        // Movement basics, right at spawn
        if (runTime > 1200) {
            this.showHintOnce('move', '[A/D] MOVE · [SPACE] JUMP — HOLD FOR FULL HEIGHT');
        }

        // Charge attack when the first enemy gets close
        const nearEnemy = this.enemies.some(e => {
            if (!e.active) return false;
            const dx = e.x - this.player.x;
            const dy = e.y - this.player.y;
            return Math.sqrt(dx * dx + dy * dy) < 320;
        });
        if (nearEnemy && runTime > 3000) {
            this.showHintOnce('charge', 'HOLD ATTACK TO CHARGE A HEAVY STRIKE — RELEASE TO UNLEASH');
        }

        // Dash once they have been in the fight a few seconds
        if (nearEnemy && runTime > 9000) {
            this.showHintOnce('dash', '[SHIFT] DASH — INVINCIBLE WHILE PHASING');
        }

        // Wall jump the first time they wall slide
        if (this.player.isWallSliding) {
            this.showHintOnce('wallslide', 'WALL SLIDE! PRESS [SPACE] TO KICK OFF THE WALL');
        }

        // Limit break the first time the meter fills
        if (this.player.specialMeter >= this.player.specialMeterMax) {
            this.showHintOnce('special', 'LIMIT BREAK READY — PRESS [↓] FOR MASSIVE DAMAGE');
        }

        // Elites announce themselves once
        if (this.enemies.some(e => e.active && e.elite)) {
            this.showHintOnce('elite', '⚠ ELITE HOSTILE — TOUGHER, DEADLIER, BETTER LOOT');
        }
    }

    /**
     * Trigger hit-stop: freeze the simulation for a few frames on big
     * impacts (kills, crits, taking damage) while rendering continues
     */
    triggerHitStop(frames) {
        this.hitStopFrames = Math.max(this.hitStopFrames, frames);
    }

    /**
     * Feedback for a blade hit. Freeze, shake and sound all scale from the
     * same weight, so a heavier attack always feels heavier.
     */
    bladeImpact(weight, isCrit, killed) {
        const dir = this.player.facingRight ? 1 : -1;
        const freeze = [3, 5, 7, 10][weight] + (isCrit ? 2 : 0) + (killed ? 3 : 0);
        this.triggerHitStop(Math.min(13, freeze));

        const trauma = 0.2 + weight * 0.1 + (isCrit ? 0.1 : 0) + (killed ? 0.12 : 0);
        this.camera.addImpact(trauma, dir, 0, 3 + weight * 2);

        this.audio.playHit(isCrit, weight);

        // Full-screen flash is reserved for hits that matter
        if (isCrit || killed || weight >= 2) {
            this.renderer.flash(isCrit ? '#ffffff' : this.bladeEvolution.getBladeColor(), isCrit ? 0.3 : 0.15);
        }
    }

    /**
     * Shake and shove for the player being hit from sourceX
     */
    playerImpact(sourceX, trauma) {
        const dir = Math.sign((this.player.x + this.player.width / 2) - sourceX) || 1;
        this.camera.addImpact(trauma, dir, 0, 6);
        this.player.applyKnockback(sourceX);
    }

    /**
     * Turn the boss's requested adds into weak drones (three alive at most)
     */
    spawnBossAdds() {
        const boss = this.boss;
        if (boss.pendingAdds.length === 0) return;
        for (const spot of boss.pendingAdds.splice(0)) {
            if (this.enemies.filter(e => e.active && e.isBossAdd).length >= 3) break;
            const add = new Enemy(Utils.clamp(spot.x - 18, 40, this.currentRoom.width - 76), spot.y, 'drone');
            add.isBossAdd = true;
            add.rewardScale = 0.4; // Weak and endless, so worth less
            add.health = add.maxHealth = 30;
            add.damage = Math.max(4, Math.floor(boss.damage * 0.4));
            this.enemies.push(add);
            this.maxEnemiesInLevel++;
        }
        boss.phaseAnnouncement = 'ADDS SPAWNED!';
    }

    /**
     * Register a kill for the combo chain
     */
    registerComboKill() {
        this.comboCount++;
        this.comboTimer = this.comboWindow;
        this.comboBest = Math.max(this.comboBest, this.comboCount);
        if (this.comboCount === 10 || this.comboCount === 30) {
            this.achievements.checkMeta(this);
        }

        // OVERSEER milestones: every 5 combo, AXIOM acknowledges you
        if (this.comboCount % 5 === 0 && this.comboCount > this.comboMilestone) {
            this.comboMilestone = this.comboCount;
            const reward = this.comboCount * 10;
            this.cycles.gain(reward);
            this.hud.addMessage(`◉ OVERSEER ACKNOWLEDGES: ${this.comboCount}x COMBO +${reward} CYCLES`, 'warning');
            if (this.renderer3d) {
                this.renderer3d.overseerEvent('approval');
            }
            this.audio.playLevelUp?.();
        }
    }

    /**
     * Current combo reward multiplier (up to 2x at 50 combo)
     */
    getComboMultiplier() {
        return 1 + Math.min(this.comboCount, 50) * 0.02;
    }

    /**
     * Break the combo (player took damage)
     */
    breakCombo() {
        // Any combo break comes from taking damage - mark the zone challenge
        this.damageTakenInZone = true;
        if (this.comboCount >= 5) {
            this.hud.addMessage(`COMBO BROKEN [${this.comboCount}x]`, 'warning');
            if (this.renderer3d) {
                this.renderer3d.overseerEvent('disappointment');
            }
        }
        this.comboCount = 0;
        this.comboTimer = 0;
        this.comboMilestone = 0;
    }

    /**
     * Tick the combo window down; the chain fades if no kill lands in time
     */
    updateCombo() {
        if (this.comboTimer > 0) {
            this.comboTimer--;
            if (this.comboTimer === 0) {
                this.comboCount = 0;
                this.comboMilestone = 0;
            }
        }
    }

    /**
     * Main game loop
     */
    loop(currentTime) {
        // Request next frame first to ensure loop continues even if error occurs
        requestAnimationFrame((time) => this.loop(time));

        try {
            // Calculate delta time
            if (!this.lastTime) this.lastTime = currentTime;
            this.deltaTime = currentTime - this.lastTime;
            this.lastTime = currentTime;

            // Cap delta time to prevent spiral of death
            if (this.deltaTime > 100) this.deltaTime = 100;

            // FPS calculation
            this.fpsCounter++;
            this.fpsTime += this.deltaTime;
            if (this.fpsTime >= 1000) {
                this.fps = this.fpsCounter;
                this.fpsCounter = 0;
                this.fpsTime = 0;
            }

            // Fixed timestep accumulator
            this.accumulator += this.deltaTime;

            // Update at fixed timestep (limit iterations to prevent mobile freeze)
            let iterations = 0;
            const maxIterations = 5;
            while (this.accumulator >= this.fixedTimeStep && iterations < maxIterations) {
                this.update(this.fixedTimeStep);
                this.accumulator -= this.fixedTimeStep;
                iterations++;
            }

            // If still behind, reset accumulator (prevents mobile freeze)
            if (this.accumulator > this.fixedTimeStep * maxIterations) {
                this.accumulator = 0;
            }

            // Render
            this.render();
        } catch (e) {
            console.error('Game loop error:', e);
        }
    }

    /**
     * Start the game loop
     */
    start() {
        requestAnimationFrame((time) => this.loop(time));
    }

    /**
     * Update game state
     */
    update(deltaTime) {
        // Update input state (presses made during hit-stop are kept, not lost)
        this.input.update(this.hitStopFrames > 0);

        // Update cutscene if playing
        if (this.cutsceneSystem && this.cutsceneSystem.isPlaying()) {
            this.cutsceneSystem.update();

            // Skip cutscene with space, enter, or escape
            if (this.input.isKeyJustPressed('Space') ||
                this.input.isKeyJustPressed('Enter') ||
                this.input.isKeyJustPressed('Escape')) {
                this.cutsceneSystem.skip();
            }
            return; // Don't process other updates during cutscene
        }

        // Update final boss intro sequence (runs even when paused)
        if (this.finalBossIntroActive) {
            this.updateFinalBossIntro();
        }

        // Update victory sequence (runs independently)
        if (this.victoryActive) {
            this.updateVictorySequence();
            return; // Don't process other updates during victory
        }

        // Handle FAQ toggle with H key (works anytime during gameplay)
        if (this.input.isKeyJustPressed('KeyH') && (this.closeFAQ || this.canTogglePause())) {
            this.toggleFAQ();
        }

        // Don't update game logic if paused or not playing
        if (this.isPaused || this.state !== 'playing') {
            return;
        }

        // Hit-stop: hold the simulation for a few frames after big impacts
        // while rendering continues. Sells the weight of every hit.
        if (this.hitStopFrames > 0) {
            this.hitStopFrames--;
            this.camera.updateShake();
            return;
        }

        // Delayed gameplay events (boss arrivals, level-complete screens)
        this.updateRunTimers();
        if (this.isPaused || this.state !== 'playing') return;

        // Weapon switching with 1, 2, 3 keys
        // Weapon styles: 0 = sword, 1 = nunchucks, 2 = lightsaber
        const weaponStyles = ['sword', 'nunchucks', 'lightsaber'];

        if (this.input.isKeyJustPressed('Digit1') || this.input.isKeyJustPressed('Numpad1')) {
            if (this.weaponSystem.switchTo(0)) {
                this.audio.playWeaponSwitch();
                this.hud.addMessage(`WEAPON: ${this.weaponSystem.getActiveTierData().name}`, 'system');
                if (this.input.touchControls) this.input.touchControls.setActiveWeapon(0);
                this.player.weaponStyle = weaponStyles[0];
            }
        }
        if (this.input.isKeyJustPressed('Digit2') || this.input.isKeyJustPressed('Numpad2')) {
            if (this.weaponSystem.switchTo(1)) {
                this.audio.playWeaponSwitch();
                this.hud.addMessage(`WEAPON: ${this.weaponSystem.getActiveTierData().name}`, 'system');
                if (this.input.touchControls) this.input.touchControls.setActiveWeapon(1);
                this.player.weaponStyle = weaponStyles[1];
            }
        }
        if (this.input.isKeyJustPressed('Digit3') || this.input.isKeyJustPressed('Numpad3')) {
            if (this.weaponSystem.switchTo(2)) {
                this.audio.playWeaponSwitch();
                this.hud.addMessage(`WEAPON: ${this.weaponSystem.getActiveTierData().name}`, 'system');
                if (this.input.touchControls) this.input.touchControls.setActiveWeapon(2);
                this.player.weaponStyle = weaponStyles[2];
            }
        }

        // Update weapon system
        this.weaponSystem.update();

        // Update player
        if (this.player && this.player.active) {
            this.updatePlayerModifiers();

            // Store previous position for cycle cost calculation
            const prevX = this.player.x;

            // Update player
            this.player.update(deltaTime, this.input);

            // Apply gravity
            this.physics.applyGravity(this.player);

            // Resolve collisions
            if (this.currentRoom) {
                this.physics.resolveCollisions(
                    this.player,
                    this.currentRoom.getActivePlatforms()
                );
            }

            if (this.player.justJumped) this.audio.playJump();

            // Cycle costs (free in god mode and once the level is won)
            if (!this.godMode && !this.levelComplete) {
                const moveDistance = Math.abs(this.player.x - prevX);
                if (moveDistance > 0.1) {
                    this.cycles.spendMove(moveDistance);
                }
                if (this.player.justJumped) {
                    this.cycles.spendJump();
                }
                // Charged when a swing really starts, however it was triggered
                if (this.player.isAttacking && this.player.attackFrame === 1) {
                    const kind = `${this.weaponSystem.activeSlot}-${this.player.chargeLevel > 0 ? 'charged' : 'quick'}`;
                    this.cycles.spendAttack(this.passives.onSwing(kind));
                    this.runStats.recordAttack();
                }
            }

            // Keep player in bounds
            this.player.x = Utils.clamp(this.player.x, 0, this.currentRoom.width - this.player.width);

            this.checkHazards();

            // Check for death by falling
            if (this.player.y > this.currentRoom.height + 100) {
                this.handlePlayerDeath('fall');
            }

            // Check for death by health depletion
            if (this.player.health <= 0) {
                this.handlePlayerDeath('enemy');
            }

            // Check attack hits on enemies
            this.checkAttackHits();
        }

        // Update enemies
        for (const enemy of this.enemies) {
            if (enemy.active) {
                enemy.update(deltaTime, this.player);

                // Flying enemies ignore gravity and platforms; just keep
                // them inside the room
                if (enemy.flying) {
                    if (this.currentRoom) {
                        enemy.x = Utils.clamp(enemy.x, 0, this.currentRoom.width - enemy.width);
                        enemy.y = Utils.clamp(enemy.y, 40, this.currentRoom.height - 80);
                    }
                } else {
                    // Apply gravity to enemies
                    this.physics.applyGravity(enemy);

                    // Resolve enemy collisions with platforms
                    if (this.currentRoom) {
                        this.physics.resolveCollisions(
                            enemy,
                            this.currentRoom.getActivePlatforms()
                        );
                    }
                }

                // Enemy plasma bolts hitting the player (arc archetype)
                for (const bolt of enemy.projectiles) {
                    if (!bolt.active || !this.player.active) continue;
                    const boltBounds = { x: bolt.x - bolt.size, y: bolt.y - bolt.size, width: bolt.size * 2, height: bolt.size * 2 };
                    if (Utils.rectsOverlap(boltBounds, this.player.getBounds())) {
                        bolt.active = false;
                        const actualDamage = this.calculateDamageTaken(bolt.damage);
                        if (actualDamage > 0 && this.player.takeDamage(actualDamage)) {
                            this.audio.playPlayerHurt();
                            this.triggerHitStop(4);
                            this.audio.onPlayerDamage();
                            this.cycles.applyDamagePenalty();
                            this.playerImpact(bolt.x - bolt.vx * 4, 0.35);
                            this.renderer.flash(GAME_CONFIG.COLORS.MAGENTA, 0.3);
                            this.breakCombo();
                            this.currentKillStreak = 0;
                            if (this.player.health <= 0) {
                                this.handlePlayerDeath('enemy');
                            }
                        }
                    }
                }

                // Check if enemy hits player
                if (this.player.active && enemy.collidesWith(this.player)) {
                    const actualDamage = this.calculateDamageTaken(enemy.damage);
                    if (actualDamage > 0 && this.player.takeDamage(actualDamage)) {
                        this.audio.playPlayerHurt();
                    this.triggerHitStop(5);
                        this.audio.onPlayerDamage();
                        if (this.voiceSystem) {
                            this.voiceSystem.onPlayerDamage();
                        }
                        this.cycles.applyDamagePenalty();
                        this.playerImpact(enemy.x + enemy.width / 2, 0.4);
                        this.renderer.flash(GAME_CONFIG.COLORS.MAGENTA, 0.3);
                        this.currentKillStreak = 0; // Reset kill streak on damage
                        this.breakCombo();
                        // Check for death immediately after taking damage
                        if (this.player.health <= 0) {
                            this.handlePlayerDeath('enemy');
                        }
                    }
                }
            }
        }

        // Centralized death effects (all kill paths: blade, waves, lasers, DoT).
        // Repeats because a volatile elite's blast can kill others in turn.
        let newlyDead;
        while ((newlyDead = this.enemies.filter(e => !e.active && !e._deathHandled)).length > 0) {
            for (const e of newlyDead) {
                e._deathHandled = true;
                this.onEnemyDeath(e);
            }
        }

        // Remove dead enemies and track kills
        const prevEnemyCount = this.enemies.length;
        this.enemies = this.enemies.filter(e => e.active);
        const killedThisFrame = prevEnemyCount - this.enemies.length;
        if (killedThisFrame > 0) {
            this.enemiesKilledInLevel += killedThisFrame;
        }

        // Check if all enemies killed - spawn boss
        // (Boss Rush manages its own spawn cadence)
        if (this.enemies.length === 0 && !this.bossSpawned && !this.levelComplete &&
            !(this.bossRush && this.bossRush.active) && !this.bossRushPending) {
            this.spawnBoss();
        }

        // Update boss
        if (this.boss && this.boss.active) {
            this.boss.update(deltaTime, this.player);

            // Apply gravity to boss
            this.physics.applyGravity(this.boss);

            // Resolve boss collisions with platforms
            if (this.currentRoom) {
                this.physics.resolveCollisions(
                    this.boss,
                    this.currentRoom.getActivePlatforms()
                );
            }

            // Check if boss hits player
            if (this.player.active && this.boss.collidesWith(this.player)) {
                const actualDamage = this.calculateDamageTaken(this.boss.damage);
                if (actualDamage > 0 && this.player.takeDamage(actualDamage)) {
                    this.audio.playPlayerHurt();
                    this.triggerHitStop(5);
                    this.cycles.applyDamagePenalty();
                    this.playerImpact(this.boss.x + this.boss.width / 2, 0.5);
                    this.renderer.flash(GAME_CONFIG.COLORS.MAGENTA, 0.4);
                    this.damageTakenDuringBoss = true; // Track for damageless unlock
                    this.currentKillStreak = 0; // Reset kill streak on damage
                        this.breakCombo();
                    // Check for death immediately after taking damage
                    if (this.player.health <= 0) {
                        this.handlePlayerDeath('boss');
                    }
                }
            }

            this.spawnBossAdds();

            // Ground eruptions hurt the player for one frame when they go off
            for (const zone of this.boss.eruptions) {
                this.spawnExplosionParticles(zone.x + zone.width / 2, zone.y + zone.height / 2, zone.width / 2);
                this.camera.addImpact(0.2);
                if (!this.player.active || !Utils.rectsOverlap(zone, this.player.getBounds())) continue;
                const actualDamage = this.calculateDamageTaken(this.boss.damage * 0.5);
                if (actualDamage > 0 && this.player.takeDamage(actualDamage)) {
                    this.audio.playPlayerHurt();
                    this.triggerHitStop(5);
                    this.cycles.applyDamagePenalty();
                    this.playerImpact(zone.x + zone.width / 2, 0.45);
                    this.damageTakenDuringBoss = true;
                    this.currentKillStreak = 0;
                    this.breakCombo();
                    if (this.player.health <= 0) {
                        this.handlePlayerDeath('boss');
                    }
                }
            }

            // Check for boss projectiles hitting player
            for (const proj of this.boss.projectiles) {
                if (proj.active && this.player.active) {
                    const projBounds = { x: proj.x - 8, y: proj.y - 8, width: 16, height: 16 };
                    if (Utils.rectsOverlap(projBounds, this.player.getBounds())) {
                        proj.active = false;
                        const actualDamage = this.calculateDamageTaken(this.boss.damage * 0.5);
                        if (actualDamage > 0 && this.player.takeDamage(actualDamage)) {
                            this.audio.playPlayerHurt();
                    this.triggerHitStop(5);
                            this.cycles.applyDamagePenalty();
                            this.playerImpact(proj.x - proj.vx * 4, 0.35);
                            this.damageTakenDuringBoss = true; // Track for damageless unlock
                            this.currentKillStreak = 0; // Reset kill streak on damage
                        this.breakCombo();
                            // Check for death immediately after taking damage
                            if (this.player.health <= 0) {
                                this.handlePlayerDeath('boss');
                            }
                        }
                    }
                }
            }
        }

        // Check for boss death
        if (this.boss && !this.boss.active && !this.levelComplete) {
            // Boss defeated! Its summoned drones go down with it
            for (const e of this.enemies) {
                if (e.isBossAdd) {
                    e.active = false;
                    e._deathHandled = true; // Not a player kill
                }
            }
            this.cycles.gain(this.boss.cycleReward);
            this.totalKills++;
            this.runBossKills++;
            this.runStats.recordKill('boss');
            this.achievements.count('bossKills', this);
            if (!this.damageTakenDuringBoss) {
                this.achievements.unlock('boss_no_hit', this);
            }
            this.achievements.checkMeta(this);

            // Boss Rush: advance the gauntlet instead of the level flow
            if (this.bossRush && this.bossRush.active) {
                this.player.addSpecialMeter(50);
                this.player.health = Math.min(
                    this.player.health + Math.floor(this.player.maxHealth * 0.5),
                    this.player.maxHealth
                );
                this.advanceBossRush();
                return;
            }

            // Track boss kill time in run stats
            if (this.runStats && this.bossStartTime) {
                this.runStats.recordBossKill(this.boss.name || `Boss ${this.currentLevel}`, this.bossStartTime);
                this.bossStartTime = null;
            }

            // Check for damageless boss kill (for SAGE unlock)
            if (!this.damageTakenDuringBoss) {
                this.characterSystem.recordDamagelessBossKill();
                this.voiceSystem.onDamagelessBoss();
                this.hud.addMessage('PERFECT BOSS KILL!', 'evolution');
            }

            // Track boss rewards
            this.trackReward('cycles', { amount: this.boss.cycleReward });
            this.trackReward('kill', {});

            // Big special meter gain from boss
            this.player.addSpecialMeter(50);

            // Full heal on boss kill
            this.player.health = this.player.maxHealth;

            // Gain blade XP from boss kill
            let xpMultiplier = this.upgradeSystem.modifiers.xpMultiplier;
            if (this.player.characterSpecial?.xpBonus) {
                xpMultiplier *= (1 + this.player.characterSpecial.xpBonus);
            }
            xpMultiplier *= this.tempBuffs.xpMultiplier;
            xpMultiplier *= 1 + (this.player.metaBonuses?.xpBonus || 0);
            xpMultiplier *= this.passives.getXpMultiplier();
            const bossXp = Math.floor(50 * xpMultiplier);
            this.addBladeXP(bossXp);
            this.trackReward('xp', { amount: bossXp });

            // Roll for boss drops (guaranteed)
            this.dropSystem.rollDrops(this.boss.x, this.boss.y, 'boss');

            this.completeLevel();
        }

        // Update interactables and check mouse hover
        for (const interactable of this.interactables) {
            interactable.update(deltaTime);
            interactable.checkPlayerProximity(this.player);

            // Check if mouse is hovering over this interactable (for visual feedback)
            interactable.mouseHover = !interactable.used && this.input.isMouseOver(
                this.canvas, this.camera,
                interactable.x, interactable.y,
                interactable.width, interactable.height
            );

            // Auto-collect items (health potions)
            if (interactable.autoCollect && interactable.checkCollision(this.player)) {
                const result = interactable.collect(this.player, this);
                if (result) {
                    this.hud.addMessage(result.message, 'success');
                }
            }
        }

        // Handle interaction - keyboard/button OR mouse click on object
        let mouseClickedOnInteractable = false;

        // Check for left-click on interactables (interact takes priority over attack)
        if (this.input.isLeftClickJustPressed()) {
            for (const interactable of this.interactables) {
                if (!interactable.used && interactable.mouseHover) {
                    // Check if player is close enough to interact (extended range for mouse)
                    const dx = (this.player.x + this.player.width / 2) - (interactable.x + interactable.width / 2);
                    const dy = (this.player.y + this.player.height / 2) - (interactable.y + interactable.height / 2);
                    const distance = Math.sqrt(dx * dx + dy * dy);

                    // Allow interaction from further away with mouse (150px vs 60px for keyboard)
                    if (distance < 150) {
                        const result = interactable.interact(this.player, this);
                        if (result) {
                            if (result.type === 'portal') {
                                this.nextLevel();
                            } else if (result.type === 'lore') {
                                this.hud.addMessage(result.message, 'lore');
                            } else {
                                this.hud.addMessage(result.message, 'success');
                            }
                        }
                        mouseClickedOnInteractable = true;
                        break;
                    }
                }
            }

            // If didn't click on an interactable, treat as attack
            if (!mouseClickedOnInteractable && this.player && this.player.active) {
                this.input.bufferAction('click');
            }
        }
        if (this.input.isBuffered('click') && this.player && this.player.active && this.player.attack()) {
            this.input.consumeBuffer('click');
        }

        // Handle keyboard/button interaction (original method)
        if (this.input.isActionJustPressed('interact')) {
            for (const interactable of this.interactables) {
                if (interactable.playerNearby && !interactable.used) {
                    const result = interactable.interact(this.player, this);

                    if (result) {
                        if (result.type === 'portal') {
                            this.nextLevel();
                        } else if (result.type === 'lore') {
                            this.hud.addMessage(result.message, 'lore');
                        } else {
                            this.hud.addMessage(result.message, 'success');
                        }
                    }
                    break;
                }
            }
        }

        // Update room
        if (this.currentRoom) {
            this.currentRoom.update(deltaTime);
            if (this.player && this.player.active) {
                this.physics.carryWithPlatform(this.player);
            }
        }

        // Update cycles
        this.cycles.update();

        // Tick the combo window
        this.updateCombo();

        // Contextual one-time tutorial hints
        this.updateTutorialHints();

        // Update blade evolution
        this.bladeEvolution.update();

        // Update blade ability effects
        this.updateBladeEffects();

        // Update drop system
        this.dropSystem.update(this);

        // Update ghost system
        this.ghostSystem.update(this);

        // Character special: Chrome's regeneration
        if (this.player.characterSpecial?.regenRate) {
            this.player.health = Math.min(
                this.player.health + this.player.characterSpecial.regenRate / 60,
                this.player.maxHealth
            );
        }

        // Check for cycle depletion
        if (this.cycles.isDepleted() && !this.levelComplete) {
            this.handleCycleDepletion();
        }

        // Update camera
        this.camera.update();

        // Update HUD
        this.hud.update();

        // Update dynamic music intensity
        this.audio.updateMusicIntensity();

        // Update voice system cooldowns
        if (this.voiceSystem) {
            this.voiceSystem.updateCooldowns();
        }

        // Hide controls hint after some movement
        if (this.showControls && this.cycles.totalSpent > 50) {
            this.showControls = false;
        }
    }

    /**
     * Check if player's attack hits enemies
     */
    checkAttackHits() {
        if (!this.player.isAttacking) return;

        const attackBounds = this.player.getAttackBounds();
        if (!attackBounds) return;

        const { damage: swingDamage, isCrit: swingCrit } = this.computePlayerDamage();

        const tier = this.bladeEvolution.getCurrentTier();

        // One swing connects with each target once; the weight of the hit
        // comes from the charge level
        const swingId = this.player.swingId;
        const hit = {
            weight: this.player.chargeLevel || 0,
            iframes: Math.max(4, Math.round(20 / (this.player.attackSpeedMult || 1)))
        };

        // Track hits for chain ability
        const hitEnemies = [];
        let totalDamageDealt = 0;

        // Check regular enemies
        for (const enemy of this.enemies) {
            if (!enemy.active || enemy.invincibilityFrames > 0 || enemy.lastSwingId === swingId) continue;

            const enemyBounds = enemy.getBounds();

            if (Utils.rectsOverlap(attackBounds, enemyBounds)) {
                const isCrit = this.passives.consumeFirstHitCrit() || swingCrit;
                const critFix = isCrit && !swingCrit ? this.upgradeSystem.modifiers.critMultiplier : 1;
                const damage = Math.floor(swingDamage * critFix * this.passives.getTargetMultiplier(enemy));

                // Hit the enemy with blade damage (pass isCrit for dramatic effects)
                enemy.lastSwingId = swingId;
                hit.dir = Math.sign(enemyBounds.x + enemyBounds.width / 2 - this.player.x - this.player.width / 2);
                const killed = enemy.takeDamage(damage, isCrit, hit);
                totalDamageDealt += damage;
                this.runStats.recordDamageDealt(damage);
                hitEnemies.push({ enemy, x: enemy.x, y: enemy.y, killed });

                // Hit-stop, camera kick and sound, scaled to the hit
                this.bladeImpact(hit.weight, isCrit, killed);

                // Crit indicator
                if (isCrit) {
                    this.spawnCritText(enemy.x, enemy.y - 20, damage);
                }

                // Weapon ability: Razor bleed (DoT that inherits crit!)
                const weaponTier = this.weaponSystem.getActiveTierData();
                if (weaponTier.ability === 'bleed' && !killed) {
                    // Apply bleed: 5 damage per tick, 180 frames (3 seconds), crit inherited
                    const bleedDamage = Math.floor(damage * 0.2); // 20% of hit damage per tick
                    enemy.applyStatusEffect('bleed', bleedDamage, 180, isCrit);
                }

                // Weapon ability: Crusher shockwave knockback
                if (weaponTier.ability === 'shockwave' && !killed) {
                    // Strong knockback away from player
                    const knockDir = Math.sign(enemy.x - this.player.x) || 1;
                    enemy.velocityX = knockDir * 15;
                    enemy.velocityY = -8;
                    enemy.hitstunFrames = Math.max(enemy.hitstunFrames, 20);
                }

                // Magic Imbue effects
                if (this.activeImbue && !killed) {
                    switch (this.activeImbue.type) {
                        case 'cold':
                            // Slow enemy by 50% for 3 seconds
                            enemy.applySlow(0.5, 180);
                            enemy.applyStatusEffect('freeze', 0, 180, false);
                            break;
                        case 'fire':
                            // Apply burn DoT
                            const burnDamage = Math.floor(damage * 0.15);
                            enemy.applyStatusEffect('burn', burnDamage, 180, isCrit);
                            break;
                        case 'electric':
                            // Chain to nearby enemies
                            this.triggerElectricChain(enemy.x, enemy.y, damage * 0.3, 150, 2);
                            break;
                    }
                }

                // Explosive ability - AOE damage
                if (this.bladeEvolution.hasAbility('explosive') && tier.explosionRadius) {
                    this.triggerExplosion(enemy.x, enemy.y, tier.explosionRadius, damage * tier.explosionDamage);
                }

                if (killed) {
                    // Play death sound
                    this.audio.playEnemyDeath();

                    // Spike music intensity
                    this.audio.onEnemyKill();

                    // Reset voice silence timer (action is happening)
                    if (this.voiceSystem) {
                        this.voiceSystem.resetSilence();
                    }

                    // Teleport imbue: warp to kill location
                    if (this.activeImbue?.type === 'teleport') {
                        this.player.x = enemy.x;
                        this.player.y = enemy.y - 20;
                        this.player.velocityY = 0;
                        this.renderer.flash('#aa00ff', 0.3);
                        this.spawnTeleportParticles(enemy.x, enemy.y);
                    }

                }

            }
        }

        // Chain ability - chain damage to nearby enemies
        if (this.bladeEvolution.hasAbility('chain') && hitEnemies.length > 0 && tier.chainRange) {
            this.triggerChainDamage(hitEnemies, swingDamage * tier.chainDamage, tier.chainRange, tier.maxChains || 2);
        }

        // Lifesteal from blade ability
        let lifestealPercent = 0;
        if (this.bladeEvolution.hasAbility('lifesteal') && tier.lifestealPercent) {
            lifestealPercent += tier.lifestealPercent;
        }
        // Add lifesteal from upgrades
        lifestealPercent += this.upgradeSystem.getLifestealPercent();
        // Character special: Havoc's lifesteal
        if (this.player.characterSpecial?.lifesteal) {
            lifestealPercent += this.player.characterSpecial.lifesteal;
        }
        // Meta progression lifesteal
        if (this.player.metaBonuses?.lifestealBonus) {
            lifestealPercent += this.player.metaBonuses.lifestealBonus;
        }

        if (lifestealPercent > 0 && totalDamageDealt > 0) {
            const healAmount = Math.floor(totalDamageDealt * lifestealPercent);
            if (healAmount > 0) {
                this.player.health = Math.min(this.player.health + healAmount, this.player.maxHealth);
                this.spawnHealParticle(this.player.x, this.player.y, healAmount);
            }
        }

        // Check boss
        if (this.boss && this.boss.active && this.boss.invincibilityFrames <= 0 &&
            !this.boss.isEntering && this.boss.lastSwingId !== swingId) {
            const bossBounds = this.boss.getBounds();

            if (Utils.rectsOverlap(attackBounds, bossBounds)) {
                // Bosses take the same full damage as everything else
                const isCrit = this.passives.consumeFirstHitCrit() || swingCrit;
                const critFix = isCrit && !swingCrit ? this.upgradeSystem.modifiers.critMultiplier : 1;
                const bossDamage = Math.floor(swingDamage * critFix * this.passives.getTargetMultiplier(this.boss));
                this.boss.lastSwingId = swingId;
                hit.iframes = Math.max(4, Math.round(hit.iframes * 0.75));
                const killed = this.boss.takeDamage(bossDamage, hit);
                this.runStats.recordDamageDealt(bossDamage);
                if (isCrit) this.spawnCritText(this.boss.x, this.boss.y - 20, bossDamage);

                // Same impact scale as enemies, plus a long freeze on the kill
                this.bladeImpact(hit.weight, isCrit, killed);
                if (killed) this.triggerHitStop(18);

                // Weapon ability: Razor bleed on boss (DoT that inherits crit!)
                const bossWeaponTier = this.weaponSystem.getActiveTierData();
                if (bossWeaponTier.ability === 'bleed' && !killed) {
                    const bleedDamage = Math.floor(bossDamage * 0.15); // 15% of hit damage per tick
                    this.boss.applyStatusEffect('bleed', bleedDamage, 180, isCrit);
                }

                // Lifesteal on boss
                if (lifestealPercent > 0) {
                    const healAmount = Math.floor(bossDamage * lifestealPercent);
                    if (healAmount > 0) {
                        this.player.health = Math.min(this.player.health + healAmount, this.player.maxHealth);
                        this.spawnHealParticle(this.player.x, this.player.y, healAmount);
                    }
                }

                // Explosive on boss
                if (this.bladeEvolution.hasAbility('explosive') && tier.explosionRadius) {
                    this.triggerExplosion(this.boss.x, this.boss.y, tier.explosionRadius, bossDamage * tier.explosionDamage);
                }

            }
        }

        // Wave ability - spawn projectile on attack start (once per attack)
        if (this.bladeEvolution.hasAbility('wave') && this.player.attackFrame === 1) {
            this.spawnBladeWave(tier, swingDamage);
        }

        // Weapon laser ability - spawn laser on attack (once per attack)
        if (this.player.attackFrame === 1) {
            // Play swing sound
            this.audio.playSwing(this.weaponSystem.getActiveWeapon().type);

            const weaponTier = this.weaponSystem.getActiveTierData();

            // Max tier weapon always shoots laser
            if (weaponTier.isLaser) {
                const lasers = this.weaponSystem.createLaser(
                    this.player.x,
                    this.player.y,
                    this.player.facingRight,
                    swingDamage
                );
                this.laserProjectiles.push(...lasers);
            }
            // Tier 4 weapons have a chance to shoot laser
            else if (weaponTier.laserChance && Math.random() < weaponTier.laserChance) {
                const lasers = this.weaponSystem.createLaser(
                    this.player.x,
                    this.player.y,
                    this.player.facingRight,
                    swingDamage
                );
                this.laserProjectiles.push(...lasers);
            }
        }
    }

    /**
     * Total damage of the current swing: every multiplier in the game,
     * in one place, used for enemies and bosses alike.
     */
    computePlayerDamage() {
        const player = this.player;

        // Blitz-style speed bonus: up to +50% at full sprint
        let speedBonus = 1;
        if (player.characterSpecial?.speedDamageBonus) {
            speedBonus = 1 + Math.min(1, Math.abs(player.velocityX) / 8) * 0.5;
        }

        // Limit break scales with level so it stays impactful late
        const specialMultiplier = player.isUsingSpecial
            ? Math.min(6, 2 + (this.currentLevel - 1) * 0.35)
            : 1;

        const raw = 25 *
            (player.baseDamageMultiplier || 1) *
            this.weaponSystem.getDamageMultiplier() *
            this.bladeEvolution.getDamageMultiplier() *
            this.upgradeSystem.getDamageMultiplier(player) *
            this.passives.getDamageMultiplier() *
            this.tempBuffs.damageBoost *
            this.permanentBuffs.damage *
            (1 + (player.metaBonuses?.damageBonus || 0)) *
            player.getChargeDamageMultiplier() *
            speedBonus * specialMultiplier;

        const critChance = (player.characterSpecial?.critChance || 0) +
            (player.metaBonuses?.critBonus || 0);
        const { damage, isCrit } = this.upgradeSystem.calculateDamage(raw, critChance);
        return { damage: Math.floor(damage * (this.godMode ? 100 : 1)), isCrit };
    }

    /**
     * Pay out a kill: combo, cycles, XP, healing, limit break and loot.
     * Runs for every kill, no matter which weapon or effect landed it.
     */
    awardKill(enemy) {
        const player = this.player;
        const scale = enemy.rewardScale || 1;

        this.registerComboKill();
        const combo = this.getComboMultiplier();

        this.killCount++;
        this.totalKills++;
        this.currentKillStreak++;
        this.highestKillStreak = Math.max(this.highestKillStreak, this.currentKillStreak);
        if (this.currentKillStreak === 10 || this.currentKillStreak === 50) {
            this.achievements.checkMeta(this);
        }
        this.voiceSystem.onKillStreak(this.currentKillStreak);
        this.runStats.recordKill(enemy.type);
        this.trackReward('kill', {});

        const cycleGain = Math.floor(
            40 * scale * combo *
            this.upgradeSystem.modifiers.cycleGainMultiplier *
            (1 + (player.metaBonuses?.cycleBonus || 0)) *
            (1 + (player.characterSpecial?.cycleBonus || 0))
        );
        this.cycles.gain(cycleGain);
        this.trackReward('cycles', { amount: cycleGain });

        const xpGain = Math.floor(
            10 * scale * combo *
            this.upgradeSystem.modifiers.xpMultiplier *
            this.passives.getXpMultiplier() *
            this.tempBuffs.xpMultiplier *
            (1 + (player.metaBonuses?.xpBonus || 0)) *
            (1 + (player.characterSpecial?.xpBonus || 0))
        );
        this.addBladeXP(xpGain);
        this.trackReward('xp', { amount: xpGain });

        player.addSpecialMeter(10 * scale);
        if (player.active) {
            const heal = (10 + (player.characterSpecial?.killHeal || 0)) * scale;
            player.health = Math.min(player.health + heal, player.maxHealth);
        }
        this.dropSystem.rollDrops(enemy.x, enemy.y, 'normal');
    }

    /**
     * Electrified floor strips: a jolt, a hop, and brief invincibility
     */
    checkHazards() {
        const player = this.player;
        if (!this.currentRoom || !player.active || player.invincibilityFrames > 0) return;
        const bounds = player.getBounds();
        const strip = this.currentRoom.getHazards().find(h => Utils.rectsOverlap(bounds, h.getBounds()));
        if (!strip) return;

        const damage = this.calculateDamageTaken(5 + this.currentLevel * 0.5);
        if (damage <= 0 || !player.takeDamage(damage)) return;
        player.velocityY = -9;
        player.isGrounded = false;
        this.audio.playPlayerHurt();
        this.cycles.applyDamagePenalty();
        this.camera.addShake(4, 8);
        this.renderer.flash('#ff0044', 0.3);
        this.breakCombo();
        this.currentKillStreak = 0;
        if (player.health <= 0) this.handlePlayerDeath('fall');
    }

    /**
     * Spawn a blade wave projectile
     */
    spawnBladeWave(tier, swingDamage) {
        // Character special: Nova's wave bonus
        let waveBonus = 1.0;
        if (this.player.characterSpecial?.waveBonus) {
            waveBonus = 1 + this.player.characterSpecial.waveBonus;
        }

        const wave = {
            x: this.player.x + (this.player.facingRight ? 30 : -30),
            y: this.player.y,
            vx: (this.player.facingRight ? 1 : -1) * (tier.waveSpeed || 8),
            vy: 0,
            width: 40,
            height: 20,
            damage: Math.floor(swingDamage * (tier.waveDamage || 0.5) * waveBonus),
            color: tier.waveColor || tier.color,
            lifetime: 60,
            active: true
        };
        if (!this.bladeWaves) this.bladeWaves = [];
        this.bladeWaves.push(wave);
    }

    /**
     * Trigger explosion AOE damage
     */
    triggerExplosion(x, y, radius, damage) {
        // Character special: Sage's explosion bonus
        let explosionBonus = 1.0;
        if (this.player.characterSpecial?.explosionBonus) {
            explosionBonus = 1 + this.player.characterSpecial.explosionBonus;
        }
        const actualRadius = radius * explosionBonus;

        // Damage nearby enemies
        for (const enemy of this.enemies) {
            if (!enemy.active) continue;
            const dx = enemy.x - x;
            const dy = enemy.y - y;
            const dist = Math.sqrt(dx * dx + dy * dy);
            if (dist < actualRadius && dist > 0) {
                enemy.takeDamage(Math.floor(damage));
            }
        }
        // Spawn explosion particles
        this.spawnExplosionParticles(x, y, actualRadius);
    }

    /**
     * Chain damage to nearby enemies
     */
    triggerChainDamage(hitEnemies, chainDamage, chainRange, maxChains) {
        const alreadyHit = new Set(hitEnemies.map(h => h.enemy));
        let chainsLeft = maxChains;

        for (const hit of hitEnemies) {
            if (chainsLeft <= 0) break;

            for (const enemy of this.enemies) {
                if (!enemy.active || alreadyHit.has(enemy)) continue;

                const dx = enemy.x - hit.x;
                const dy = enemy.y - hit.y;
                const dist = Math.sqrt(dx * dx + dy * dy);

                if (dist < chainRange) {
                    enemy.takeDamage(Math.floor(chainDamage));
                    alreadyHit.add(enemy);
                    chainsLeft--;

                    // Spawn chain lightning visual
                    this.spawnChainLightning(hit.x, hit.y, enemy.x, enemy.y);

                    if (chainsLeft <= 0) break;
                }
            }
        }
    }

    /**
     * Trigger electric chain from imbue (different from blade chain ability)
     */
    triggerElectricChain(x, y, damage, range, maxChains) {
        const alreadyHit = new Set();
        let currentX = x;
        let currentY = y;

        for (let i = 0; i < maxChains; i++) {
            let closestEnemy = null;
            let closestDist = range;

            for (const enemy of this.enemies) {
                if (!enemy.active || alreadyHit.has(enemy)) continue;

                const dx = enemy.x - currentX;
                const dy = enemy.y - currentY;
                const dist = Math.sqrt(dx * dx + dy * dy);

                if (dist < closestDist) {
                    closestDist = dist;
                    closestEnemy = enemy;
                }
            }

            if (closestEnemy) {
                closestEnemy.takeDamage(Math.floor(damage));
                closestEnemy.applyStatusEffect('electric', 0, 30, false); // Visual only
                alreadyHit.add(closestEnemy);

                // Spawn electric visual
                this.spawnChainLightning(currentX, currentY, closestEnemy.x, closestEnemy.y, '#ffff00');

                currentX = closestEnemy.x;
                currentY = closestEnemy.y;
            } else {
                break;
            }
        }
    }

    /**
     * Spawn teleport particles
     */
    spawnTeleportParticles(x, y) {
        if (!this.bladeWaves) this.bladeWaves = [];
        for (let i = 0; i < 15; i++) {
            const angle = Math.random() * Math.PI * 2;
            const speed = Utils.random(2, 5);
            this.bladeWaves.push({
                x: x,
                y: y,
                vx: Math.cos(angle) * speed,
                vy: Math.sin(angle) * speed,
                width: 8,
                height: 8,
                damage: 0,
                color: '#aa00ff',
                lifetime: 20,
                active: true,
                isParticle: true
            });
        }
    }

    /**
     * Calculate actual damage taken after reductions
     */
    calculateDamageTaken(baseDamage) {
        // The level is already won; nothing may take that away
        if (this.levelComplete) {
            return 0;
        }

        // God mode - no damage
        if (this.godMode) {
            return 0;
        }

        // Check invincibility from temp buff
        if (this.tempBuffs.invincible) {
            return 0;
        }

        // Check shield from temp buff
        if (this.tempBuffs.shield && this.tempBuffs.shieldHits > 0) {
            this.tempBuffs.shieldHits--;
            if (this.tempBuffs.shieldHits <= 0) {
                this.tempBuffs.shield = false;
            }
            this.hud.addMessage('SHIELD BLOCKED!', 'success');
            return 0;
        }

        let damage = baseDamage;

        // Character special: Titan's damage reduction
        if (this.player.characterSpecial?.damageReduction) {
            damage *= (1 - this.player.characterSpecial.damageReduction);
        }

        // Upgrade modifier: damage taken multiplier
        damage *= this.upgradeSystem.modifiers.damageTakenMultiplier;

        return Math.floor(damage);
    }

    /**
     * Spawn heal particle effect
     */
    spawnHealParticle(x, y, amount) {
        // Add floating heal number
        if (!this.floatingTexts) this.floatingTexts = [];
        this.floatingTexts.push({
            x, y: y - 20,
            text: `+${amount}`,
            color: '#00ff88',
            lifetime: 40,
            vy: -1
        });
    }

    /**
     * Spawn crit text effect
     */
    spawnCritText(x, y, damage) {
        if (!this.floatingTexts) this.floatingTexts = [];
        this.floatingTexts.push({
            x, y,
            text: `CRIT! ${damage}`,
            color: '#ffff00',
            lifetime: 50,
            vy: -1.5
        });
    }

    /**
     * Spawn explosion particles
     */
    spawnExplosionParticles(x, y, radius) {
        if (!this.explosions) this.explosions = [];
        this.explosions.push({
            x, y, radius,
            lifetime: 15,
            maxLifetime: 15,
            color: this.bladeEvolution.getBladeColor()
        });
    }

    /**
     * Spawn chain lightning visual
     */
    spawnChainLightning(x1, y1, x2, y2) {
        if (!this.chainLightnings) this.chainLightnings = [];
        this.chainLightnings.push({
            x1, y1, x2, y2,
            lifetime: 10,
            color: '#ff8800'
        });
    }

    /**
     * Update all blade ability effects
     */
    updateBladeEffects() {
        // Update blade waves
        if (this.bladeWaves) {
            for (const wave of this.bladeWaves) {
                if (!wave.active) continue;

                wave.x += wave.vx;
                wave.y += wave.vy || 0;
                wave.lifetime--;

                if (wave.lifetime <= 0) {
                    wave.active = false;
                    continue;
                }
                if (wave.isParticle) continue; // visual only

                // Check collision with enemies
                for (const enemy of this.enemies) {
                    if (!enemy.active) continue;
                    const dx = enemy.x - wave.x;
                    const dy = enemy.y - wave.y;
                    if (Math.abs(dx) < wave.width && Math.abs(dy) < wave.height) {
                        enemy.takeDamage(wave.damage);
                        wave.active = false;
                        this.camera.addShake(2, 3);
                        break;
                    }
                }

                // Check boss
                if (wave.active && this.boss && this.boss.active) {
                    const dx = this.boss.x - wave.x;
                    const dy = this.boss.y - wave.y;
                    if (Math.abs(dx) < wave.width + 40 && Math.abs(dy) < wave.height + 40) {
                        this.boss.takeDamage(wave.damage);
                        wave.active = false;
                        this.camera.addShake(3, 5);
                    }
                }
            }
            this.bladeWaves = this.bladeWaves.filter(w => w.active);
        }

        // Update explosions
        if (this.explosions) {
            for (const exp of this.explosions) {
                exp.lifetime--;
            }
            this.explosions = this.explosions.filter(e => e.lifetime > 0);
        }

        // Update chain lightnings
        if (this.chainLightnings) {
            for (const chain of this.chainLightnings) {
                chain.lifetime--;
            }
            this.chainLightnings = this.chainLightnings.filter(c => c.lifetime > 0);
        }

        // Update floating texts
        if (this.floatingTexts) {
            for (const text of this.floatingTexts) {
                text.y += text.vy;
                text.lifetime--;
            }
            this.floatingTexts = this.floatingTexts.filter(t => t.lifetime > 0);
        }

        // Update laser projectiles
        if (this.laserProjectiles) {
            for (const laser of this.laserProjectiles) {
                if (!laser.active) continue;

                laser.x += laser.vx;
                laser.y += laser.vy;
                laser.lifetime--;

                if (laser.lifetime <= 0) {
                    laser.active = false;
                    continue;
                }

                // Check collision with enemies
                for (const enemy of this.enemies) {
                    if (!enemy.active) continue;
                    const dx = enemy.x - laser.x;
                    const dy = enemy.y - laser.y;
                    if (Math.abs(dx) < laser.width + 20 && Math.abs(dy) < laser.height + 20) {
                        enemy.takeDamage(laser.damage);
                        // Lasers pierce through enemies
                        this.camera.addShake(2, 3);
                        // Spawn hit effect
                        this.spawnLaserHitEffect(enemy.x, enemy.y, laser.color);
                    }
                }

                // Check boss
                if (this.boss && this.boss.active) {
                    const dx = this.boss.x - laser.x;
                    const dy = this.boss.y - laser.y;
                    if (Math.abs(dx) < laser.width + 40 && Math.abs(dy) < laser.height + 40) {
                        this.boss.takeDamage(laser.damage);
                        this.camera.addShake(3, 5);
                        this.spawnLaserHitEffect(this.boss.x, this.boss.y, laser.color);
                    }
                }
            }
            this.laserProjectiles = this.laserProjectiles.filter(l => l.active);
        }

        // Update laser hit effects
        if (this.laserHits) {
            for (const hit of this.laserHits) {
                hit.lifetime--;
            }
            this.laserHits = this.laserHits.filter(h => h.lifetime > 0);
        }
    }

    /**
     * Spawn laser hit effect
     */
    spawnLaserHitEffect(x, y, color) {
        if (!this.laserHits) this.laserHits = [];
        this.laserHits.push({
            x, y,
            color,
            lifetime: 8,
            maxLifetime: 8
        });
    }

    /**
     * Render blade ability effects
     */
    renderBladeEffects(ctx, skipWaves = false) {
        const camPos = this.camera.getFinalPosition();

        // Render blade waves (skipped when the 3D renderer draws them)
        if (this.bladeWaves && !skipWaves) {
            for (const wave of this.bladeWaves) {
                if (!wave.active) continue;
                const sx = wave.x - camPos.x;
                const sy = wave.y - camPos.y;

                ctx.save();
                ctx.globalAlpha = wave.lifetime / 60;
                ctx.shadowColor = wave.color;
                ctx.shadowBlur = 15;
                ctx.fillStyle = wave.color;

                // Draw crescent wave shape
                ctx.beginPath();
                ctx.ellipse(sx, sy, wave.width / 2, wave.height / 2, 0, 0, Math.PI * 2);
                ctx.fill();

                ctx.fillStyle = '#ffffff';
                ctx.beginPath();
                ctx.ellipse(sx, sy, wave.width / 4, wave.height / 4, 0, 0, Math.PI * 2);
                ctx.fill();

                ctx.restore();
            }
        }

        // Render explosions
        if (this.explosions) {
            for (const exp of this.explosions) {
                const sx = exp.x - camPos.x;
                const sy = exp.y - camPos.y;
                const progress = 1 - (exp.lifetime / exp.maxLifetime);
                const currentRadius = exp.radius * progress;

                ctx.save();
                ctx.globalAlpha = 1 - progress;
                ctx.strokeStyle = exp.color;
                ctx.lineWidth = 3;
                ctx.shadowColor = exp.color;
                ctx.shadowBlur = 20;

                ctx.beginPath();
                ctx.arc(sx, sy, currentRadius, 0, Math.PI * 2);
                ctx.stroke();

                // Inner ring
                ctx.globalAlpha = (1 - progress) * 0.5;
                ctx.beginPath();
                ctx.arc(sx, sy, currentRadius * 0.6, 0, Math.PI * 2);
                ctx.stroke();

                ctx.restore();
            }
        }

        // Render chain lightnings
        if (this.chainLightnings) {
            for (const chain of this.chainLightnings) {
                const sx1 = chain.x1 - camPos.x;
                const sy1 = chain.y1 - camPos.y;
                const sx2 = chain.x2 - camPos.x;
                const sy2 = chain.y2 - camPos.y;

                ctx.save();
                ctx.globalAlpha = chain.lifetime / 10;
                ctx.strokeStyle = chain.color;
                ctx.lineWidth = 2;
                ctx.shadowColor = chain.color;
                ctx.shadowBlur = 10;

                // Draw jagged lightning
                ctx.beginPath();
                ctx.moveTo(sx1, sy1);
                const segments = 4;
                for (let i = 1; i < segments; i++) {
                    const t = i / segments;
                    const mx = sx1 + (sx2 - sx1) * t + (Math.random() - 0.5) * 20;
                    const my = sy1 + (sy2 - sy1) * t + (Math.random() - 0.5) * 20;
                    ctx.lineTo(mx, my);
                }
                ctx.lineTo(sx2, sy2);
                ctx.stroke();

                ctx.restore();
            }
        }

        // Render floating texts
        if (this.floatingTexts) {
            for (const text of this.floatingTexts) {
                const sx = text.x - camPos.x;
                const sy = text.y - camPos.y;

                ctx.save();
                ctx.globalAlpha = text.lifetime / 40;
                ctx.fillStyle = text.color;
                ctx.font = 'bold 14px monospace';
                ctx.textAlign = 'center';
                ctx.shadowColor = text.color;
                ctx.shadowBlur = 8;
                ctx.fillText(text.text, sx, sy);
                ctx.restore();
            }
        }

        // Render laser projectiles
        if (this.laserProjectiles) {
            for (const laser of this.laserProjectiles) {
                if (!laser.active) continue;
                const sx = laser.x - camPos.x;
                const sy = laser.y - camPos.y;

                ctx.save();
                ctx.globalAlpha = laser.lifetime / 60;

                // Outer glow
                ctx.shadowColor = laser.glow || laser.color;
                ctx.shadowBlur = 20;

                // Main laser beam
                ctx.fillStyle = laser.color;
                ctx.beginPath();
                ctx.ellipse(sx, sy, laser.width, laser.height / 2, 0, 0, Math.PI * 2);
                ctx.fill();

                // Core (white center)
                ctx.fillStyle = '#ffffff';
                ctx.shadowBlur = 10;
                ctx.beginPath();
                ctx.ellipse(sx, sy, laser.width * 0.6, laser.height / 4, 0, 0, Math.PI * 2);
                ctx.fill();

                // Leading edge spark
                const sparkX = sx + (laser.vx > 0 ? laser.width : -laser.width);
                ctx.fillStyle = laser.color;
                ctx.beginPath();
                ctx.arc(sparkX, sy, 4, 0, Math.PI * 2);
                ctx.fill();

                ctx.restore();
            }
        }

        // Render laser hit effects
        if (this.laserHits) {
            for (const hit of this.laserHits) {
                const sx = hit.x - camPos.x;
                const sy = hit.y - camPos.y;
                const progress = 1 - (hit.lifetime / hit.maxLifetime);
                const radius = 10 + progress * 20;

                ctx.save();
                ctx.globalAlpha = 1 - progress;
                ctx.strokeStyle = hit.color;
                ctx.lineWidth = 3;
                ctx.shadowColor = hit.color;
                ctx.shadowBlur = 15;

                ctx.beginPath();
                ctx.arc(sx, sy, radius, 0, Math.PI * 2);
                ctx.stroke();

                // Inner flash
                ctx.fillStyle = '#ffffff';
                ctx.globalAlpha = (1 - progress) * 0.5;
                ctx.beginPath();
                ctx.arc(sx, sy, radius * 0.3, 0, Math.PI * 2);
                ctx.fill();

                ctx.restore();
            }
        }
    }

    /**
     * Add blade XP and handle evolution
     */
    addBladeXP(amount) {
        const evolved = this.bladeEvolution.addXP(amount);

        if (evolved) {
            // Blade evolved! Show effects
            const newTier = this.bladeEvolution.getCurrentTier();

            // Track evolution for level summary
            this.trackReward('evolution', { tier: newTier.name });
            if (newTier.ability) {
                this.trackReward('ability', { name: newTier.abilityDesc });
            }

            // Play level up sound
            this.audio.playLevelUp();

            this.renderer.flash(newTier.color, 0.6);
            this.camera.addShake(8, 30);

            // Update player blade visuals
            this.updatePlayerBlade();
        }
    }

    /**
     * Update player's blade color and stats from evolution system
     */
    updatePlayerBlade() {
        if (this.player) {
            this.player.bladeType = this.bladeEvolution.getBladeName();
            this.player.bladeColor = this.bladeEvolution.getBladeColor();
            this.player.bladeGlow = this.bladeEvolution.getGlowColor();
            this.player.bladeDamageMultiplier = this.bladeEvolution.getDamageMultiplier();
            this.player.bladeVisuals = this.bladeEvolution.getVisuals();
            this.player.bladeLength = this.bladeEvolution.getBladeLength();
        }
    }

    /**
     * Render game
     */
    render() {
        const ctx = this.renderer.getContext();

        // 3D mode: the WebGL canvas renders the world; this canvas becomes
        // a transparent overlay for the HUD and screen-space effects
        const use3D = !!(this.renderer3d && this.renderer3d.enabled);
        this.renderer.overlayMode = use3D;

        // Begin frame
        this.renderer.beginFrame();

        if (use3D) {
            // Render the full 3D world. Wrapped so a transient WebGL/3D error
            // self-heals to classic 2D for THIS session only (not persisted —
            // a page reload retries 3D) instead of freezing the screen.
            try {
                this.renderer3d.render(this);
                this._render3dErrors = 0;
            } catch (e) {
                console.error('3D render error:', e);
                this._render3dErrors = (this._render3dErrors || 0) + 1;
                if (this._render3dErrors >= 3) {
                    // Session-only fallback: bypass setEnabled so it is NOT
                    // written to localStorage; pressing V re-enables 3D.
                    this.renderer3d.enabled = false;
                    this.hud.addMessage('3D RENDERER ERROR — FALLBACK TO 2D (press V to retry)', 'warning');
                }
                return; // skip this frame; next frame renders 2D cleanly
            }

            // Enemy health bars. AXIOM sees everyone's, others see wounded ones
            const seeAll = this.passives.has('omniscience');
            for (const enemy of this.enemies) {
                if (!enemy.active) continue;
                enemy.renderHealthBar(ctx, this.camera.worldToScreen(enemy.x, enemy.y));
                if (seeAll) {
                    const pos = this.camera.worldToScreen(enemy.x + enemy.width / 2, enemy.y - 16);
                    ctx.save();
                    ctx.font = 'bold 11px "Courier New", monospace';
                    ctx.textAlign = 'center';
                    ctx.fillStyle = '#00ff00';
                    ctx.fillText(Math.ceil(enemy.health), pos.x, pos.y);
                    ctx.restore();
                }
            }

            // Interaction prompts still draw on the overlay canvas
            for (const interactable of this.interactables) {
                if (interactable.active && !interactable.used && !interactable.autoCollect &&
                    (interactable.playerNearby || interactable.mouseHover)) {
                    const screenPos = this.camera.worldToScreen(interactable.x, interactable.y);
                    ctx.save();
                    interactable.renderPrompt(ctx, screenPos, interactable.mouseHover);
                    ctx.restore();
                }
            }
        } else {
            // Classic 2D world rendering
            // Render room
            if (this.currentRoom) {
                this.currentRoom.render(ctx, this.camera);
            }

            // Render interactables
            for (const interactable of this.interactables) {
                interactable.render(ctx, this.camera);
            }

            // Render enemies
            for (const enemy of this.enemies) {
                enemy.render(ctx, this.camera);
            }

            // Render boss
            if (this.boss) {
                this.boss.render(ctx, this.camera);
            }
        }

        // Render blade ability effects (explosions, lightning, lasers;
        // waves are drawn by the 3D renderer in 3D mode)
        this.renderBladeEffects(ctx, use3D);

        // Render drops (3D mode draws them as meshes)
        if (!use3D) {
            this.dropSystem.render(ctx, this.camera);
        }

        // Render ghosts (screen-space holograms work in both modes)
        this.ghostSystem.render(ctx, this.camera);

        // Render player (2D mode only; 3D mode has the full character rig)
        if (this.player && !use3D) {
            this.player.render(ctx, this.camera);
        }

        // Render victory waiting effects (simulation collapse building)
        if (this.victoryWaiting) {
            this.renderVictoryWaitingEffects(ctx);
        }

        // Render HUD
        this.hud.render(ctx, {
            player: this.player,
            cycles: this.cycles,
            bladeEvolution: this.bladeEvolution,
            currentZone: this.currentZone,
            currentRoom: `ROOM ${Utils.padNumber(this.roomNumber, 2)}`,
            currentLevel: this.currentLevel,
            enemiesKilled: this.enemiesKilledInLevel,
            totalEnemies: this.maxEnemiesInLevel,
            bossSpawned: this.bossSpawned,
            boss: this.boss,
            levelComplete: this.levelComplete,
            showControls: this.showControls,
            ghostCount: this.ghostSystem.getGhostCount(),
            totalDeaths: this.ghostSystem.getTotalDeaths(),
            comboCount: this.comboCount,
            comboTimer: this.comboTimer,
            comboWindow: this.comboWindow,
            renderMode: use3D ? '3D' : '2D',
            achievementToast: this.achievements.updateToast(),
            bossRush: this.bossRush
        });

        // Render active buff indicators
        this.dropSystem.renderBuffBar(ctx, 20, this.canvas.height - 70);

        // Render weapon slots
        this.weaponSystem.renderSlots(ctx, this.canvas.width - 220, 20);

        // Render active imbue indicator
        if (this.activeImbue) {
            this.renderImbueIndicator(ctx, this.canvas.width - 220, 80);
        }

        // Render pause overlay (but not during final boss intro or victory sequence)
        if (this.isPaused && !this.finalBossIntroActive && !this.victoryActive && !this.victoryWaiting) {
            this.renderPauseOverlay(ctx);
        }

        // Render final boss intro overlay
        if (this.finalBossIntroActive) {
            this.renderFinalBossIntro(ctx);
        }

        // Render victory sequence (full screen takeover)
        if (this.victoryActive) {
            this.renderVictorySequence(ctx);
        }

        // Render cutscene (full screen takeover)
        if (this.cutsceneSystem && this.cutsceneSystem.isPlaying()) {
            this.cutsceneSystem.render();
        }

        // Debug info
        if (GAME_CONFIG.DEBUG) {
            this.renderDebugInfo(ctx);
        }

        // End frame (apply effects)
        this.renderer.endFrame();
    }

    /**
     * Render active magic imbue indicator
     */
    renderImbueIndicator(ctx, x, y) {
        ctx.save();

        const imbue = this.activeImbue;
        const pulse = Math.sin(Date.now() / 200) * 0.3 + 0.7;

        // Background
        ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';
        ctx.strokeStyle = imbue.color;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(x, y, 200, 35, 5);
        ctx.fill();
        ctx.stroke();

        // Glow
        ctx.shadowColor = imbue.color;
        ctx.shadowBlur = 10 * pulse;

        // Icon based on type
        let icon = '◆';
        switch (imbue.type) {
            case 'cold': icon = '❄'; break;
            case 'fire': icon = '🔥'; break;
            case 'electric': icon = '⚡'; break;
            case 'teleport': icon = '✧'; break;
        }

        // Icon
        ctx.font = 'bold 18px monospace';
        ctx.fillStyle = imbue.color;
        ctx.textAlign = 'left';
        ctx.fillText(icon, x + 10, y + 24);

        // Text
        ctx.font = 'bold 12px monospace';
        ctx.fillStyle = imbue.color;
        ctx.fillText(`${imbue.name} IMBUE`, x + 35, y + 18);

        // Find remaining duration from active buffs
        const buff = this.dropSystem.activeBuffs.find(b => b.type.isImbue && b.type.imbueType === imbue.type);
        if (buff) {
            const seconds = Math.ceil(buff.remaining / 60);
            ctx.font = '10px monospace';
            ctx.fillStyle = 'rgba(255, 255, 255, 0.7)';
            ctx.fillText(`${seconds}s remaining`, x + 35, y + 30);
        }

        ctx.restore();
    }

    /**
     * Render pause overlay - simple version
     */
    renderPauseOverlay(ctx) {
        ctx.save();

        // Darken screen
        ctx.fillStyle = 'rgba(0, 0, 0, 0.78)';
        ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

        const centerX = this.canvas.width / 2;
        const centerY = this.canvas.height / 2;

        // Pause text
        ctx.textAlign = 'center';
        ctx.font = 'bold 56px "Courier New", monospace';
        ctx.fillStyle = GAME_CONFIG.COLORS.CYAN;
        ctx.shadowColor = GAME_CONFIG.COLORS.CYAN;
        ctx.shadowBlur = 30;
        ctx.fillText('PAUSED', centerX, centerY - 130);
        ctx.shadowBlur = 0;

        // Controls cheat-sheet: two columns of key -> action
        const leftCol = [
            ['A / D', 'Move'],
            ['SPACE / W', 'Jump (hold = higher)'],
            ['SHIFT', 'Dash (i-frames)'],
            ['S', 'Drop through platform'],
            ['WALL + SPACE', 'Wall jump'],
            ['E / ←', 'Interact']
        ];
        const rightCol = [
            ['→ ↑ / CLICK', 'Attack (hold = charge)'],
            ['↓', 'Limit break (full meter)'],
            ['1 / 2 / 3', 'Swap weapon'],
            ['V', '2D fallback (this session)'],
            ['H', 'Help / codex']
        ];

        const drawColumn = (rows, colX) => {
            rows.forEach(([key, label], i) => {
                const y = centerY - 70 + i * 30;
                ctx.textAlign = 'right';
                ctx.font = 'bold 15px "Courier New", monospace';
                ctx.fillStyle = GAME_CONFIG.COLORS.CYAN;
                ctx.fillText(key, colX - 10, y);
                ctx.textAlign = 'left';
                ctx.font = '15px "Courier New", monospace';
                ctx.fillStyle = 'rgba(255, 255, 255, 0.75)';
                ctx.fillText(label, colX + 10, y);
            });
        };
        drawColumn(leftCol, centerX - 200);
        drawColumn(rightCol, centerX + 210);

        // Divider
        ctx.strokeStyle = 'rgba(0, 240, 255, 0.25)';
        ctx.beginPath();
        ctx.moveTo(centerX, centerY - 90);
        ctx.lineTo(centerX, centerY + 85);
        ctx.stroke();

        // Current build
        const build = [...new Set(this.upgradeSystem.activeUpgrades.map(u => u.name))]
            .map(name => {
                const n = this.upgradeSystem.activeUpgrades.filter(u => u.name === name).length;
                return n > 1 ? `${name} x${n}` : name;
            });
        if (build.length > 0) {
            ctx.textAlign = 'center';
            ctx.font = 'bold 14px "Courier New", monospace';
            ctx.fillStyle = '#00ff88';
            ctx.fillText('PROTOCOLS', centerX, centerY + 205);
            ctx.font = '13px "Courier New", monospace';
            ctx.fillStyle = 'rgba(255, 255, 255, 0.75)';
            for (let i = 0; i < build.length; i += 4) {
                ctx.fillText(build.slice(i, i + 4).join('  ·  '), centerX, centerY + 227 + (i / 4) * 19);
            }
        }

        // Resume / menu options
        ctx.textAlign = 'center';
        ctx.font = '16px "Courier New", monospace';
        ctx.fillStyle = 'rgba(255, 255, 255, 0.6)';
        ctx.fillText('ESC or P to resume', centerX, centerY + 110);
        ctx.fillText('O for Settings (sound, screen shake, flashing)', centerX, centerY + 138);
        ctx.fillStyle = GAME_CONFIG.COLORS.MAGENTA;
        ctx.fillText('M for Main Menu', centerX, centerY + 166);

        ctx.restore();
    }

    /**
     * Render debug information
     */
    renderDebugInfo(ctx) {
        ctx.save();
        ctx.font = '12px "Courier New", monospace';
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'left';

        const debugInfo = [
            `FPS: ${this.fps}`,
            `Player: (${Math.round(this.player.x)}, ${Math.round(this.player.y)})`,
            `Velocity: (${this.player.velocityX.toFixed(2)}, ${this.player.velocityY.toFixed(2)})`,
            `Grounded: ${this.player.isGrounded}`,
            `State: ${this.player.state}`,
            `Attacking: ${this.player.isAttacking}`,
            `Cycles: ${this.cycles.getCycles()}`,
            `Enemies: ${this.enemies.length}`
        ];

        debugInfo.forEach((text, i) => {
            ctx.fillText(text, 10, this.canvas.height - 120 + i * 14);
        });

        ctx.restore();
    }

    /**
     * Handle player death
     */
    handlePlayerDeath(cause = 'enemy') {
        // Prevent multiple death triggers - check both active and state
        if (this.state === 'gameover') return;

        // Nothing queued by this run may fire over the results screen
        this.runTimers = [];
        this.isPaused = false;
        this.passives.onDeath();
        if (this.finalBossIntroActive) this.finalBossIntroActive = false;

        this.player.active = false;
        this.state = 'gameover';
        this.achievements.count('deaths', this);

        // The Overseer closes its eye on you
        if (this.renderer3d) {
            this.renderer3d.overseerEvent('death');
        }
        this.comboCount = 0;
        this.comboTimer = 0;
        this.comboMilestone = 0;

        // Hide touch controls during game over
        if (this.input.touchControls) {
            this.input.touchControls.hide();
        }

        // Play death sound and stop music
        this.audio.playPlayerDeath();
        this.audio.stopMusic();

        // Record death for ghost system
        this.ghostSystem.recordDeath({
            level: this.currentLevel,
            x: this.player.x,
            y: this.player.y,
            cause: cause,
            character: this.characterSystem.selectedCharacter,
            weapon: this.weaponSystem.getActiveWeapon().type,
            weaponTier: this.weaponSystem.getActiveWeapon().tier,
            kills: this.totalKills
        });

        // Record death in run stats
        if (this.runStats) {
            this.runStats.recordDeath(cause, this.currentLevel);
        }

        // Record death for character unlock tracking
        const roomId = this.getRoomId();
        const bossId = (cause === 'boss' && this.boss) ? this.getBossId() : null;
        this.characterSystem.recordDeath(roomId, bossId);

        // Play death voice line
        this.voiceSystem.onDeath();

        console.log('DEATH TRIGGERED - ghost recorded');

        this.renderer.flash(GAME_CONFIG.COLORS.MAGENTA, 0.8);
        this.renderer.glitch(2, 30);
        this.hud.addMessage('ITERATION FAILED', 'warning');

        // Show game over modal after a brief delay
        setTimeout(() => this.showGameOverModal(), 1000);
    }

    /**
     * Get boss ID based on current level (for unlock tracking)
     */
    getBossId() {
        // Bosses are at levels 3, 6, 9, 12
        const bossNumber = Math.floor(this.currentLevel / 3);
        if (bossNumber === 4) return 'finalBoss';
        return `boss${bossNumber}`;
    }

    /**
     * Show game over modal
     */
    showGameOverModal() {
        const modal = document.getElementById('gameover-modal');
        const restartButton = document.getElementById('restart-button');
        const mainMenuButton = document.getElementById('mainmenu-button');
        const levelEl = document.getElementById('gameover-level');
        const killsEl = document.getElementById('gameover-kills');
        const bladeEl = document.getElementById('gameover-blade');

        // Award data cores for this run
        const coresEarned = this.metaProgression.awardDataCores(
            this.currentLevel,
            this.totalKills,
            this.runBossKills
        );
        this.showNextUpgradeGoal(coresEarned);

        // End run stats (completed = false for game over)
        let leaderboardResults = { submissions: [], newRecords: [] };
        try {
            if (this.runStats) {
                this.finalizeRunStats();
                const runSummary = this.runStats.endRun(false, this.currentLevel);
                // Submit to all applicable leaderboards (furthest_level, ghost_master, etc.)
                leaderboardResults = this.leaderboard.submitRun(runSummary);
            }
        } catch (e) {
            console.warn('Stats/leaderboard error:', e);
        }

        // Update character system stats and check for new unlocks
        try {
            const newUnlocks = this.characterSystem.updateStats({
                level: this.currentLevel,
                kills: this.totalKills,
                cyclesCollected: Math.floor(this.cycles.totalGained),
                killStreak: this.highestKillStreak,
                bossKills: this.runBossKills
            });

            // Notify about any new character unlocks
            if (newUnlocks && newUnlocks.length > 0) {
                for (const char of newUnlocks) {
                    this.hud.addMessage(`NEW CHARACTER UNLOCKED: ${char.name}!`, 'evolution');
                }
            }
        } catch (e) {
            console.warn('Character stats update error:', e);
        }

        // Update stats display
        levelEl.textContent = this.currentLevel;
        killsEl.textContent = this.totalKills;
        bladeEl.textContent = this.bladeEvolution.getBladeName();

        // Show data cores earned
        this.hud.addMessage(`+${coresEarned} DATA CORES earned!`, 'evolution');

        // Show leaderboard achievements
        if (leaderboardResults.newRecords.length > 0) {
            this.hud.addMessage(`NEW RECORD: ${leaderboardResults.newRecords[0]}!`, 'evolution');
        } else if (leaderboardResults.submissions.length > 0) {
            const bestSubmission = leaderboardResults.submissions[0];
            if (bestSubmission.rank <= 10) {
                this.hud.addMessage(`RANKED #${bestSubmission.rank} on ${bestSubmission.boardName}`, 'success');
            }
        }

        modal.classList.remove('hidden');

        // Cleanup function
        const cleanup = () => {
            restartButton.removeEventListener('click', handleRestart);
            mainMenuButton.removeEventListener('click', handleMainMenu);
            window.removeEventListener('keydown', handleKey);
        };

        // Handle restart button click
        const handleRestart = () => {
            modal.classList.add('hidden');
            cleanup();
            this.resetRun();
        };

        // Handle main menu button click
        const handleMainMenu = () => {
            modal.classList.add('hidden');
            cleanup();
            this.returnToMainMenu();
        };

        // Handle key press. The short delay and repeat check stop a jump
        // still being mashed at the moment of death from skipping this screen.
        const armedAt = performance.now() + 400;
        const handleKey = (e) => {
            if (e.repeat || performance.now() < armedAt) return;
            if (this.state === 'gameover') {
                if (e.code === 'Space' || e.code === 'Enter') {
                    e.preventDefault();
                    handleRestart();
                } else if (e.code === 'Escape') {
                    e.preventDefault();
                    handleMainMenu();
                }
            }
        };

        restartButton.addEventListener('click', handleRestart);
        mainMenuButton.addEventListener('click', handleMainMenu);
        window.addEventListener('keydown', handleKey);
    }

    /**
     * Results screen: what this run earned, and how close the next
     * permanent upgrade is
     */
    showNextUpgradeGoal(coresEarned) {
        const el = document.getElementById('gameover-goal');
        if (!el) return;
        const meta = this.metaProgression;
        const next = meta.upgrades
            .filter(u => meta.getUpgradeLevel(u.id) < u.maxLevel)
            .map(u => ({ name: u.name, cost: u.cost[meta.getUpgradeLevel(u.id)] }))
            .sort((a, b) => a.cost - b.cost)[0];

        let goal = 'ALL UPGRADES INSTALLED';
        if (next) {
            goal = meta.dataCores >= next.cost
                ? `${next.name} READY TO INSTALL — SEE MAIN MENU`
                : `${next.cost - meta.dataCores} MORE FOR ${next.name}`;
        }
        el.textContent = `+${coresEarned} DATA CORES (${meta.dataCores} BANKED) · ${goal}`;
    }

    /**
     * Return to main menu from game over or pause
     */
    returnToMainMenu() {
        // Hide touch controls when returning to menu
        if (this.input.touchControls) {
            this.input.touchControls.hide();
        }

        this.clearRunState();
        this.state = 'title';
        this.bossRushPending = false;
        this.pendingBossOnly = false;

        this.currentLevel = 1;
        this.roomNumber = 1;
        this.currentZoneIndex = 0;
        this.currentZone = this.zones[0];
        this.cycles.reset();
        this.player.active = true;
        this.player.health = this.player.maxHealth;

        // Fresh room as the title backdrop (beginRun builds the real one)
        this.enterRoom();
        document.getElementById('upgrade-modal').classList.add('hidden');
        this.audio.startTitleMusic();

        // Show title screen
        this.showTitleScreen();
    }

    /**
     * Handle cycle depletion
     */
    handleCycleDepletion() {
        if (this.player.active) {
            this.renderer.flash(GAME_CONFIG.COLORS.CYCLES_CRITICAL, 0.6);
            this.renderer.glitch(1.5, 20);
            this.hud.addMessage('CYCLES DEPLETED', 'warning');

            this.handlePlayerDeath('cycles');
        }
    }

    /**
     * Reset the current run
     */
    resetRun() {
        // Restarting inside Boss Rush means another go at Boss Rush
        this.bossRushPending = !!this.bossRush;

        this.currentLevel = 1;
        this.roomNumber = 1;
        this.currentZoneIndex = 0;
        this.currentZone = this.zones[0];

        this.beginRun();
        this.audio.startGameplayMusic();
        this.hud.addMessage('NEW ITERATION STARTED', 'system');
    }
}
