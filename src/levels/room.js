/**
 * ITERATION - Room Class
 * Contains room layout, platforms, and entities
 */

class Room {
    constructor(width, height, options = {}) {
        this.width = width || GAME_CONFIG.ROOM.WIDTH;
        this.height = height || GAME_CONFIG.ROOM.HEIGHT;

        // Room metadata
        this.name = options.name || 'ROOM';
        this.type = options.type || 'combat'; // combat, traversal, secret, defrag

        // Contents
        this.platforms = [];
        this.enemies = [];
        this.items = [];
        this.triggers = [];

        // Entry/exit points
        this.spawnPoint = { x: 100, y: this.height - 100 };
        this.exits = [];

        // Visual
        this.gridOpacity = 0.15;
        this.ambientColor = GAME_CONFIG.COLORS.BACKGROUND;

        // Data streams - atmospheric background elements
        this.dataStreams = [];
        this.initDataStreams();

        // Floating data nodes
        this.dataNodes = [];
        this.initDataNodes();

        // Scanline effect
        this.scanlineOffset = 0;
    }

    /**
     * Initialize floating data streams
     */
    initDataStreams() {
        const streamCount = 8 + Math.floor(Math.random() * 6);
        for (let i = 0; i < streamCount; i++) {
            this.dataStreams.push({
                x: Math.random() * this.width,
                y: Math.random() * this.height,
                length: 50 + Math.random() * 150,
                speed: 0.5 + Math.random() * 2,
                angle: -Math.PI / 2 + (Math.random() - 0.5) * 0.5, // Mostly vertical
                color: Math.random() > 0.7 ? '#ff00aa' : '#00f0ff',
                opacity: 0.1 + Math.random() * 0.2,
                segments: 3 + Math.floor(Math.random() * 5)
            });
        }
    }

    /**
     * Initialize floating data nodes
     */
    initDataNodes() {
        const nodeCount = 12 + Math.floor(Math.random() * 8);
        for (let i = 0; i < nodeCount; i++) {
            this.dataNodes.push({
                x: Math.random() * this.width,
                y: Math.random() * this.height,
                size: 2 + Math.random() * 4,
                pulsePhase: Math.random() * Math.PI * 2,
                pulseSpeed: 0.02 + Math.random() * 0.04,
                driftX: (Math.random() - 0.5) * 0.3,
                driftY: (Math.random() - 0.5) * 0.2,
                color: ['#00f0ff', '#ff00aa', '#00ff88', '#ffdd00'][Math.floor(Math.random() * 4)],
                connections: [] // Will be filled after all nodes exist
            });
        }

        // Create some connections between nearby nodes
        for (let i = 0; i < this.dataNodes.length; i++) {
            for (let j = i + 1; j < this.dataNodes.length; j++) {
                const dx = this.dataNodes[i].x - this.dataNodes[j].x;
                const dy = this.dataNodes[i].y - this.dataNodes[j].y;
                const dist = Math.sqrt(dx * dx + dy * dy);
                if (dist < 200 && Math.random() > 0.7) {
                    this.dataNodes[i].connections.push(j);
                }
            }
        }
    }

    /**
     * Add a platform to the room
     */
    addPlatform(platform) {
        this.platforms.push(platform);
        return platform;
    }

    /**
     * Create platform from parameters
     */
    createPlatform(x, y, width, height, options = {}) {
        const platform = new Platform(x, y, width, height, options);
        this.platforms.push(platform);
        return platform;
    }

    /**
     * Add room boundaries (floor, walls, ceiling)
     */
    addBoundaries(includeWalls = true, includeCeiling = false) {
        const thickness = 32;

        // Floor
        this.createPlatform(0, this.height - thickness, this.width, thickness, {
            style: 'grid'
        });

        if (includeWalls) {
            // Left wall
            this.createPlatform(-thickness, 0, thickness, this.height, {
                style: 'solid'
            });

            // Right wall
            this.createPlatform(this.width, 0, thickness, this.height, {
                style: 'solid'
            });
        }

        if (includeCeiling) {
            // Ceiling
            this.createPlatform(0, -thickness, this.width, thickness, {
                style: 'solid'
            });
        }
    }

    /**
     * Set spawn point
     */
    setSpawnPoint(x, y) {
        this.spawnPoint = { x, y };
    }

    /**
     * Add exit point
     */
    addExit(x, y, width, height, targetRoom) {
        this.exits.push({
            x, y, width, height,
            targetRoom,
            active: true
        });
    }

    /**
     * Update all room contents
     */
    update(deltaTime) {
        // Update platforms
        for (const platform of this.platforms) {
            platform.update(deltaTime);
        }

        // Update enemies
        for (const enemy of this.enemies) {
            enemy.update(deltaTime);
        }

        // Update items
        for (const item of this.items) {
            if (item.update) item.update(deltaTime);
        }

        // Update data streams
        this.updateDataStreams();

        // Update data nodes
        this.updateDataNodes();

        // Update scanline
        this.scanlineOffset = (this.scanlineOffset + 0.5) % 4;
    }

    /**
     * Update data streams animation
     */
    updateDataStreams() {
        for (const stream of this.dataStreams) {
            // Move along angle
            stream.x += Math.cos(stream.angle) * stream.speed;
            stream.y += Math.sin(stream.angle) * stream.speed;

            // Wrap around
            if (stream.y < -stream.length) {
                stream.y = this.height + stream.length;
                stream.x = Math.random() * this.width;
            }
            if (stream.y > this.height + stream.length) {
                stream.y = -stream.length;
                stream.x = Math.random() * this.width;
            }
        }
    }

    /**
     * Update data nodes animation
     */
    updateDataNodes() {
        for (const node of this.dataNodes) {
            // Pulse
            node.pulsePhase += node.pulseSpeed;

            // Drift
            node.x += node.driftX;
            node.y += node.driftY;

            // Bounce off edges
            if (node.x < 0 || node.x > this.width) node.driftX *= -1;
            if (node.y < 0 || node.y > this.height) node.driftY *= -1;

            // Keep in bounds
            node.x = Math.max(0, Math.min(this.width, node.x));
            node.y = Math.max(0, Math.min(this.height, node.y));
        }
    }

    /**
     * Render room background
     */
    renderBackground(ctx, camera) {
        const camPos = camera.getFinalPosition();

        // Background color
        ctx.fillStyle = this.ambientColor;
        ctx.fillRect(0, 0, camera.width, camera.height);

        // Grid pattern
        this.renderGrid(ctx, camera);

        // Data streams (behind everything)
        this.renderDataStreams(ctx, camera);

        // Data nodes and connections
        this.renderDataNodes(ctx, camera);

        // Subtle scanlines overlay
        this.renderScanlines(ctx, camera);
    }

    /**
     * Render floating data streams
     */
    renderDataStreams(ctx, camera) {
        ctx.save();
        const camPos = camera.getFinalPosition();

        for (const stream of this.dataStreams) {
            const screenX = stream.x - camPos.x;
            const screenY = stream.y - camPos.y;

            // Skip if not visible
            if (screenX < -stream.length || screenX > camera.width + stream.length ||
                screenY < -stream.length || screenY > camera.height + stream.length) {
                continue;
            }

            ctx.strokeStyle = stream.color;
            ctx.lineWidth = 1;
            ctx.globalAlpha = stream.opacity;

            // Draw segmented stream
            const segmentLength = stream.length / stream.segments;
            for (let i = 0; i < stream.segments; i++) {
                const startOffset = i * segmentLength;
                const endOffset = startOffset + segmentLength * 0.6; // Gap between segments

                ctx.beginPath();
                ctx.moveTo(
                    screenX + Math.cos(stream.angle) * startOffset,
                    screenY + Math.sin(stream.angle) * startOffset
                );
                ctx.lineTo(
                    screenX + Math.cos(stream.angle) * endOffset,
                    screenY + Math.sin(stream.angle) * endOffset
                );
                ctx.stroke();
            }
        }

        ctx.restore();
    }

    /**
     * Render data nodes and their connections
     */
    renderDataNodes(ctx, camera) {
        ctx.save();
        const camPos = camera.getFinalPosition();

        // First render connections
        ctx.lineWidth = 1;
        for (let i = 0; i < this.dataNodes.length; i++) {
            const node = this.dataNodes[i];
            const screenX = node.x - camPos.x;
            const screenY = node.y - camPos.y;

            for (const targetIndex of node.connections) {
                const target = this.dataNodes[targetIndex];
                const targetScreenX = target.x - camPos.x;
                const targetScreenY = target.y - camPos.y;

                // Pulsing connection
                const pulse = (Math.sin(node.pulsePhase) + 1) / 2;
                ctx.strokeStyle = node.color;
                ctx.globalAlpha = 0.1 + pulse * 0.1;

                ctx.beginPath();
                ctx.moveTo(screenX, screenY);
                ctx.lineTo(targetScreenX, targetScreenY);
                ctx.stroke();
            }
        }

        // Then render nodes
        for (const node of this.dataNodes) {
            const screenX = node.x - camPos.x;
            const screenY = node.y - camPos.y;

            // Skip if not visible
            if (screenX < -20 || screenX > camera.width + 20 ||
                screenY < -20 || screenY > camera.height + 20) {
                continue;
            }

            const pulse = (Math.sin(node.pulsePhase) + 1) / 2;
            const currentSize = node.size * (0.8 + pulse * 0.4);

            // Glow
            ctx.shadowColor = node.color;
            ctx.shadowBlur = 10 * pulse;
            ctx.fillStyle = node.color;
            ctx.globalAlpha = 0.3 + pulse * 0.4;

            ctx.beginPath();
            ctx.arc(screenX, screenY, currentSize, 0, Math.PI * 2);
            ctx.fill();

            // Bright center
            ctx.fillStyle = '#ffffff';
            ctx.globalAlpha = 0.5 + pulse * 0.5;
            ctx.beginPath();
            ctx.arc(screenX, screenY, currentSize * 0.4, 0, Math.PI * 2);
            ctx.fill();
        }

        ctx.restore();
    }

    /**
     * Render subtle scanline effect
     */
    renderScanlines(ctx, camera) {
        ctx.save();
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.03)';
        ctx.lineWidth = 1;

        for (let y = this.scanlineOffset; y < camera.height; y += 4) {
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(camera.width, y);
            ctx.stroke();
        }

        ctx.restore();
    }

    /**
     * Render background grid
     */
    renderGrid(ctx, camera) {
        const tileSize = GAME_CONFIG.ROOM.TILE_SIZE;
        const camPos = camera.getFinalPosition();

        ctx.strokeStyle = GAME_CONFIG.COLORS.GRID;
        ctx.lineWidth = 1;
        ctx.globalAlpha = this.gridOpacity;

        // Calculate visible grid area
        const startX = Math.floor(camPos.x / tileSize) * tileSize;
        const startY = Math.floor(camPos.y / tileSize) * tileSize;
        const endX = camPos.x + camera.width + tileSize;
        const endY = camPos.y + camera.height + tileSize;

        // Vertical lines
        for (let x = startX; x < endX; x += tileSize) {
            const screenX = x - camPos.x;
            ctx.beginPath();
            ctx.moveTo(screenX, 0);
            ctx.lineTo(screenX, camera.height);
            ctx.stroke();
        }

        // Horizontal lines
        for (let y = startY; y < endY; y += tileSize) {
            const screenY = y - camPos.y;
            ctx.beginPath();
            ctx.moveTo(0, screenY);
            ctx.lineTo(camera.width, screenY);
            ctx.stroke();
        }

        // Accent grid (larger spacing)
        ctx.strokeStyle = GAME_CONFIG.COLORS.GRID_ACCENT;
        ctx.globalAlpha = this.gridOpacity * 0.8;

        const accentSize = tileSize * 4;
        const accentStartX = Math.floor(camPos.x / accentSize) * accentSize;
        const accentStartY = Math.floor(camPos.y / accentSize) * accentSize;

        for (let x = accentStartX; x < endX; x += accentSize) {
            const screenX = x - camPos.x;
            ctx.beginPath();
            ctx.moveTo(screenX, 0);
            ctx.lineTo(screenX, camera.height);
            ctx.stroke();
        }

        for (let y = accentStartY; y < endY; y += accentSize) {
            const screenY = y - camPos.y;
            ctx.beginPath();
            ctx.moveTo(0, screenY);
            ctx.lineTo(camera.width, screenY);
            ctx.stroke();
        }

        ctx.globalAlpha = 1;
    }

    /**
     * Render all platforms
     */
    renderPlatforms(ctx, camera) {
        for (const platform of this.platforms) {
            platform.render(ctx, camera);
        }
    }

    /**
     * Render room contents
     */
    render(ctx, camera) {
        this.renderBackground(ctx, camera);
        this.renderPlatforms(ctx, camera);

        // Render enemies
        for (const enemy of this.enemies) {
            enemy.render(ctx, camera);
        }

        // Render items
        for (const item of this.items) {
            if (item.render) item.render(ctx, camera);
        }

        // Render exits (for debug)
        if (GAME_CONFIG.DEBUG) {
            for (const exit of this.exits) {
                const screenPos = camera.worldToScreen(exit.x, exit.y);
                ctx.strokeStyle = '#00ff00';
                ctx.strokeRect(screenPos.x, screenPos.y, exit.width, exit.height);
            }
        }
    }

    /**
     * Electrified strips that hurt the player on touch
     */
    getHazards() {
        return this.platforms.filter(p => p.active && p.deadly);
    }

    /**
     * Pick a floor position for something `width` wide, clear of hazards
     */
    findFloorX(minX, maxX, width) {
        const hazards = this.getHazards();
        let x = Utils.random(minX, maxX);
        for (let i = 0; i < 20; i++) {
            if (!hazards.some(h => x < h.x + h.width + 30 && x + width > h.x - 30)) break;
            x = Utils.random(minX, maxX);
        }
        return x;
    }

    /**
     * Platforms that stay put, for placing chests and enemies
     */
    getPerches(minWidth = 60) {
        return this.platforms.filter(p =>
            p.active && !p.moving && !p.deadly && p.width >= minWidth && p.width < 400 && p.y < 540 && p.y > 60);
    }

    /**
     * Get all active platforms
     */
    getActivePlatforms() {
        return this.platforms.filter(p => p.active);
    }
}

/**
 * Create a test room for development (legacy)
 */
function createTestRoom() {
    return generateRandomRoom(1);
}

/**
 * Generate a random room with level-appropriate difficulty
 * Level 1: Forgiving, ground-based with platforms to explore
 * Level 2+: More vertical, deadly floor introduced
 * Level 3+: Full vertical challenge
 * @param {number} level - Current level (1-12)
 * @param {number} zoneIndex - Current zone (0-3)
 */
function generateRandomRoom(level = 1, zoneIndex = 0) {
    const room = new Room(GAME_CONFIG.ROOM.WIDTH * 1.5, GAME_CONFIG.ROOM.HEIGHT);
    room.name = 'COMBAT ZONE ' + level;

    // Get zone-specific colors
    const zoneColors = GAME_CONFIG.ZONE_COLORS[zoneIndex] || GAME_CONFIG.ZONE_COLORS[0];
    room.zoneColors = zoneColors;

    // Walls - use zone colors
    room.createPlatform(-32, 0, 32, room.height, { style: 'solid', zoneColors });
    room.createPlatform(room.width, 0, 32, room.height, { style: 'solid', zoneColors });

    // Floor, with electrified strips to jump over from level 2 onward.
    // Strips hurt the player only and never block movement.
    room.floorY = room.height - 32;
    room.createPlatform(0, room.floorY, room.width, 32, { style: 'grid', zoneColors });
    const hazardCount = level === 1 ? 0 : Math.min(4, 1 + Math.floor(level / 3));
    const hazardStart = 360; // keep the spawn area clear
    const hazardLane = (room.width - hazardStart - 100) / Math.max(1, hazardCount);
    for (let i = 0; i < hazardCount; i++) {
        const width = Utils.randomInt(100, 150);
        const x = hazardStart + i * hazardLane + Utils.random(0, hazardLane - width - 80);
        room.createPlatform(x, room.floorY - 6, width, 10, {
            style: 'energy',
            deadly: true,
            zoneColors
        });
    }

    // Simpler styles for level 1 (less GPU-intensive)
    const styles = level === 1 ? ['solid', 'grid'] :
                   level === 2 ? ['solid', 'grid', 'circuit'] :
                   ['solid', 'grid', 'circuit', 'neon', 'hex'];

    // Use zone-specific accent colors
    const accentColors = [zoneColors.primary, zoneColors.accent, zoneColors.secondary];

    // Difficulty scaling
    const platformWidth = level === 1 ? { min: 120, max: 200 } :
                          level === 2 ? { min: 100, max: 160 } :
                          { min: 70, max: 140 };

    const jumpHeight = level === 1 ? 70 : level === 2 ? 90 : 110;

    // Height tiers based on level
    const maxTiers = level === 1 ? 3 : level === 2 ? 4 : 5;
    const tierHeight = 120;
    // Low enough to hop onto, high enough to walk under
    const baseY = room.height - 130;

    // Track placed platforms for overlap checking
    const placedPlatforms = [];
    const zoneCount = 6;
    const zoneWidth = room.width / zoneCount;

    // Helper to check if a new platform overlaps existing ones
    const checkOverlap = (x, y, width, height) => {
        const padding = 50; // Minimum gap between platforms (increased for better spacing)
        for (const plat of placedPlatforms) {
            if (x < plat.x + plat.width + padding &&
                x + width + padding > plat.x &&
                y < plat.y + plat.height + padding &&
                y + height + padding > plat.y) {
                return true;
            }
        }
        return false;
    };

    // Helper to add platform with tracking
    const addPlatform = (x, y, width, height, options) => {
        room.createPlatform(x, y, width, height, options);
        placedPlatforms.push({ x, y, width, height });
    };

    // === SPAWN PLATFORM ===
    const spawnY = baseY;
    addPlatform(60, spawnY, 150, 24, { style: 'grid', oneWay: false, zoneColors });

    // === GENERATE PLATFORMS PER TIER ===
    for (let tier = 0; tier < maxTiers; tier++) {
        const tierY = baseY - (tier * tierHeight);
        const platformsInTier = tier === 0 ? 2 : (level === 1 ? 2 : 3);

        for (let i = 0; i < platformsInTier; i++) {
            // Spread platforms evenly across zones
            const zone = Math.floor((i + 0.5) * zoneCount / platformsInTier);
            const width = Utils.randomInt(platformWidth.min, platformWidth.max);

            // Try to find non-overlapping position
            let x, y, attempts = 0;
            do {
                x = zone * zoneWidth + Utils.random(20, zoneWidth - width - 20);
                y = tierY + Utils.random(-20, 20);
                attempts++;
            } while (checkOverlap(x, y, width, 22) && attempts < 10);

            // Skip if too close to spawn platform or couldn't find valid position
            if (tier === 0 && x < 250) continue;
            if (attempts >= 10) continue;

            const style = styles[Utils.randomInt(0, styles.length - 1)];
            addPlatform(x, y, width, 22, {
                style: style,
                oneWay: tier > 0,
                zoneColors,
                accentColor: style !== 'solid' && style !== 'grid' ?
                    accentColors[Utils.randomInt(0, accentColors.length - 1)] : null
            });
        }
    }

    // === STEPPING STONES (connect tiers) ===
    const stepCount = level === 1 ? 3 : level === 2 ? 4 : 5;
    for (let i = 0; i < stepCount; i++) {
        const tier = Utils.randomInt(0, maxTiers - 2);
        const width = Utils.randomInt(80, 120);

        // Try to find non-overlapping position
        let x, y, attempts = 0;
        do {
            x = Utils.random(200, room.width - 250);
            y = baseY - (tier * tierHeight) - jumpHeight;
            attempts++;
        } while (checkOverlap(x, y, width, 20) && attempts < 10);

        if (attempts >= 10) continue;

        addPlatform(x, y, width, 20, {
            style: 'solid',
            oneWay: true,
            zoneColors
        });
    }

    // === MOVING PLATFORMS (level 2+) ===
    if (level >= 2) {
        const movingCount = Math.min(level - 1, 2);
        for (let i = 0; i < movingCount; i++) {
            const tier = Utils.randomInt(1, Math.min(maxTiers - 1, 3));
            const y = baseY - (tier * tierHeight);
            const moveDistance = Utils.random(150, 250);

            // Try to find non-overlapping position
            let startX, attempts = 0;
            do {
                startX = Utils.random(200, room.width / 2);
                attempts++;
            } while (checkOverlap(startX, y, 100, 20) && attempts < 10);

            if (attempts >= 10) continue;

            addPlatform(startX, y, 100, 20, {
                style: 'neon',
                moving: true,
                moveEndX: startX + moveDistance,
                moveEndY: y,
                moveSpeed: 1.5,
                oneWay: true,
                zoneColors,
                accentColor: zoneColors.primary
            });
        }
    }

    // === VERTICAL ELEVATOR (level 3+) ===
    if (level >= 3) {
        const startY = baseY - tierHeight;
        const endY = baseY - (tierHeight * 3);

        // Try to find non-overlapping position
        let x, attempts = 0;
        do {
            x = Utils.random(room.width / 3, room.width * 2 / 3);
            attempts++;
        } while (checkOverlap(x, startY, 80, 20) && attempts < 10);

        if (attempts < 10) {
            addPlatform(x, startY, 80, 20, {
                style: 'energy',
                moving: true,
                moveEndX: x,
                moveEndY: endY,
                moveSpeed: 1.2,
                oneWay: true,
                zoneColors
            });
        }
    }

    // === SAFE LANDING ZONES ===
    // Larger platforms at key spots
    const safeZoneCount = level === 1 ? 3 : 2;
    for (let i = 0; i < safeZoneCount; i++) {
        const safeX = room.width * (i + 1) / (safeZoneCount + 1) - 80;
        const tier = Utils.randomInt(1, Math.min(2, maxTiers - 1));
        const safeY = baseY - (tier * tierHeight);

        // Skip if overlapping
        if (!checkOverlap(safeX, safeY, 160, 26)) {
            addPlatform(safeX, safeY, 160, 26, {
                style: 'circuit',
                oneWay: true,
                zoneColors,
                accentColor: zoneColors.primary
            });
        }
    }

    connectPlatforms(room, checkOverlap, addPlatform, zoneColors);

    // Set spawn point
    room.setSpawnPoint(135, spawnY - 40);

    return room;
}

/**
 * Platforms that no chain of ordinary jumps leads to. Moving platforms are
 * ignored: they are a bonus route, never the only one.
 */
function findUnreachablePlatforms(room) {
    const maxRise = 160; // a full jump clears 170
    const ledges = room.platforms.filter(p =>
        p.active && !p.moving && !p.deadly && p.x >= 0 && p.x < room.width && p.y < room.floorY);
    const reached = [{ x: 0, y: room.floorY, width: room.width }];
    let waiting = ledges;
    let progress = true;

    while (progress) {
        const stillWaiting = waiting.filter(target => {
            const reachable = reached.some(from => {
                const rise = from.y - target.y;
                const gap = Math.max(0, target.x - (from.x + from.width), from.x - (target.x + target.width));
                return rise <= maxRise && gap <= (rise <= 0 ? 240 : 190 - rise * 0.5);
            });
            if (reachable) reached.push(target);
            return !reachable;
        });
        progress = stillWaiting.length < waiting.length;
        waiting = stillWaiting;
    }
    return waiting;
}

/**
 * Add a step under every platform that can't be reached, so no enemy or
 * chest is ever stranded. A platform with no space for a step is removed.
 */
function connectPlatforms(room, checkOverlap, addPlatform, zoneColors) {
    const stepWidth = 90;
    for (let i = 0; i < 40; i++) {
        const stranded = findUnreachablePlatforms(room);
        if (stranded.length === 0) return;

        const target = stranded.reduce((low, p) => (p.y > low.y ? p : low));
        const centerX = target.x + target.width / 2 - stepWidth / 2;
        const y = target.y + 115;
        const x = [0, -70, 70, -130, 130]
            .map(offset => Utils.clamp(centerX + offset, 20, room.width - stepWidth - 20))
            .find(candidate => !checkOverlap(candidate, y, stepWidth, 20));

        if (x === undefined) {
            room.platforms.splice(room.platforms.indexOf(target), 1);
        } else {
            addPlatform(x, y, stepWidth, 20, { style: 'solid', oneWay: true, zoneColors });
        }
    }
}
