/**
 * ITERATION - Physics System
 * Handles collision detection and resolution
 */

class Physics {
    constructor() {
        this.gravity = GAME_CONFIG.GRAVITY;
        this.maxFallSpeed = GAME_CONFIG.MAX_FALL_SPEED;
    }

    /**
     * Apply gravity to an entity
     */
    applyGravity(entity) {
        if (!entity.isGrounded) {
            entity.velocityY += this.gravity;
            entity.velocityY = Math.min(entity.velocityY, this.maxFallSpeed);
        }
    }

    /**
     * Check and resolve collisions between entity and platforms
     */
    resolveCollisions(entity, platforms) {
        // Reset grounded state
        entity.isGrounded = false;
        entity.groundPlatform = null;

        // Wall contact: 0 = none, 1 = wall on right, -1 = wall on left
        entity.wallContact = 0;

        // Get entity bounds
        const bounds = entity.getBounds();

        // Check each platform
        for (const platform of platforms) {
            // One-way platforms are handled below; hazards never block movement
            if (!platform.active || platform.oneWay || platform.deadly) continue;

            const platBounds = platform.getBounds();

            // Check for overlap
            if (Utils.rectsOverlap(bounds, platBounds)) {
                // Calculate overlap on each axis
                const overlapLeft = (bounds.x + bounds.width) - platBounds.x;
                const overlapRight = (platBounds.x + platBounds.width) - bounds.x;
                const overlapTop = (bounds.y + bounds.height) - platBounds.y;
                const overlapBottom = (platBounds.y + platBounds.height) - bounds.y;

                // Find minimum overlap
                const minOverlapX = overlapLeft < overlapRight ? -overlapLeft : overlapRight;
                const minOverlapY = overlapTop < overlapBottom ? -overlapTop : overlapBottom;

                // Resolve on axis with smallest overlap
                if (Math.abs(minOverlapX) < Math.abs(minOverlapY)) {
                    // Horizontal collision
                    entity.x += minOverlapX;
                    entity.velocityX = 0;
                    // Pushed left means the wall is on the right, and vice versa
                    entity.wallContact = minOverlapX < 0 ? 1 : -1;
                } else {
                    // Vertical collision
                    entity.y += minOverlapY;

                    if (minOverlapY < 0) {
                        // Landing on top
                        this.land(entity, platform);
                    } else {
                        // Hitting from below
                        entity.velocityY = 0;
                    }
                }

                // Update bounds after resolution
                bounds.x = entity.x;
                bounds.y = entity.y;
            }
        }

        // Handle one-way platforms (pass through from below, or from above
        // while the entity is deliberately dropping through)
        const dropping = entity.dropThroughTimer > 0;
        for (const platform of platforms) {
            if (dropping || !platform.oneWay || !platform.active) continue;

            const platBounds = platform.getBounds();

            // Only collide if coming from above and moving down
            if (entity.velocityY >= 0) {
                const feetY = bounds.y + bounds.height;
                const wasAbove = (feetY - entity.velocityY) <= platBounds.y + 2;

                if (wasAbove && Utils.rectsOverlap(bounds, platBounds)) {
                    entity.y = platBounds.y - entity.height;
                    bounds.y = entity.y;
                    this.land(entity, platform);
                }
            }
        }

        // Standing exactly on a surface is not an overlap, so without this
        // check "grounded" would flicker off every other frame
        if (!entity.isGrounded && entity.velocityY >= 0) {
            const feetY = entity.y + entity.height;
            for (const platform of platforms) {
                if (!platform.active || platform.deadly) continue;
                if (platform.oneWay && dropping) continue;
                if (Math.abs(feetY - platform.y) <= 1 &&
                    entity.x < platform.x + platform.width &&
                    entity.x + entity.width > platform.x) {
                    entity.y = platform.y - entity.height;
                    this.land(entity, platform);
                    break;
                }
            }
        }

        return entity.isGrounded;
    }

    /**
     * Put an entity on top of a platform
     */
    land(entity, platform) {
        entity.isGrounded = true;
        entity.groundPlatform = platform;
        entity.velocityY = 0;
        entity.coyoteTime = GAME_CONFIG.PLAYER.COYOTE_TIME;
    }

    /**
     * Move an entity along with the moving platform it is standing on
     */
    carryWithPlatform(entity) {
        const platform = entity.groundPlatform;
        if (!platform || !platform.moving || !entity.isGrounded) return;
        entity.x += platform.deltaX || 0;
        entity.y = platform.y - entity.height;
    }

    /**
     * Check if entity would collide at a position
     */
    wouldCollide(entity, x, y, platforms) {
        const testBounds = {
            x: x,
            y: y,
            width: entity.width,
            height: entity.height
        };

        for (const platform of platforms) {
            if (!platform.active) continue;
            if (Utils.rectsOverlap(testBounds, platform.getBounds())) {
                return true;
            }
        }
        return false;
    }

    /**
     * Raycast from point in direction
     */
    raycast(startX, startY, dirX, dirY, maxDistance, platforms) {
        const steps = Math.ceil(maxDistance / 4);
        const stepX = (dirX * maxDistance) / steps;
        const stepY = (dirY * maxDistance) / steps;

        for (let i = 1; i <= steps; i++) {
            const testX = startX + stepX * i;
            const testY = startY + stepY * i;

            for (const platform of platforms) {
                if (!platform.active) continue;
                const bounds = platform.getBounds();
                if (testX >= bounds.x && testX <= bounds.x + bounds.width &&
                    testY >= bounds.y && testY <= bounds.y + bounds.height) {
                    return {
                        hit: true,
                        x: testX,
                        y: testY,
                        distance: Utils.distance(startX, startY, testX, testY),
                        platform: platform
                    };
                }
            }
        }

        return { hit: false };
    }
}
