/**
 * ITERATION - Camera System
 * Smooth-following camera with bounds
 */

class Camera {
    constructor(width, height) {
        this.x = 0;
        this.y = 0;
        this.width = width;
        this.height = height;

        // Target to follow
        this.target = null;

        // Smoothing (lower = smoother, higher = snappier)
        this.smoothing = 0.1;

        // Dead zone (area where target can move without camera moving)
        this.deadZone = {
            x: width * 0.1,
            y: height * 0.1
        };

        // Look-ahead (camera leads in direction of movement)
        this.lookAhead = {
            x: 0,
            y: 0,
            maxX: 100,
            maxY: 50,
            speed: 0.05
        };

        // Bounds (room limits)
        this.bounds = null;

        // Trauma-based shake: hits add trauma (0-1), and the shake is
        // trauma squared, so small hits stay subtle and big ones escalate.
        // A separate kick shoves the view in the direction of the hit.
        this.shake = {
            trauma: 0,
            decay: 0.03,      // Trauma lost per frame
            maxOffset: 40,    // Pixels at full trauma
            time: 0,
            kickX: 0,
            kickY: 0,
            offsetX: 0,
            offsetY: 0
        };
    }

    /**
     * Set target for camera to follow
     */
    setTarget(entity) {
        this.target = entity;
        // Snap to target immediately
        if (entity) {
            this.x = entity.x + entity.width / 2 - this.width / 2;
            this.y = entity.y + entity.height / 2 - this.height / 2;
        }
    }

    /**
     * Set camera bounds (room limits)
     */
    setBounds(minX, minY, maxX, maxY) {
        this.bounds = { minX, minY, maxX, maxY };
    }

    /**
     * Clear camera bounds
     */
    clearBounds() {
        this.bounds = null;
    }

    /**
     * Shake with a peak of `intensity` pixels that fades over `duration` frames
     */
    addShake(intensity, duration) {
        const s = this.shake;
        const trauma = Math.min(1, Math.sqrt(intensity / s.maxOffset));
        const decay = trauma / Math.max(1, duration);
        if (trauma >= s.trauma) {
            s.trauma = trauma;
            s.decay = decay;
        }
    }

    /**
     * Shake for a combat hit: stacks trauma and kicks the view along the hit
     */
    addImpact(trauma, dirX = 0, dirY = 0, kick = 0) {
        const s = this.shake;
        s.trauma = Math.max(s.trauma, Math.min(0.75, s.trauma + trauma));
        s.decay = 0.03;
        s.kickX = Utils.clamp(s.kickX + dirX * kick, -14, 14);
        s.kickY = Utils.clamp(s.kickY + dirY * kick, -14, 14);
    }

    /**
     * Advance the shake. Runs during hit-stop too, so the freeze still shakes.
     */
    updateShake() {
        const s = this.shake;
        const strength = window.comfortSettings ? window.comfortSettings.shake / 100 : 1;

        s.time++;
        const amount = s.trauma * s.trauma * s.maxOffset * strength;
        // Layered sine waves: smooth motion instead of random jumps
        const t = s.time;
        s.offsetX = amount * (Math.sin(t * 0.93) * 0.6 + Math.sin(t * 1.71 + 1.3) * 0.4) + s.kickX * strength;
        s.offsetY = amount * (Math.sin(t * 1.07 + 2.1) * 0.6 + Math.sin(t * 1.93 + 4.2) * 0.4) + s.kickY * strength;

        s.trauma = Math.max(0, s.trauma - s.decay);
        s.kickX = Math.abs(s.kickX) < 0.2 ? 0 : s.kickX * 0.8;
        s.kickY = Math.abs(s.kickY) < 0.2 ? 0 : s.kickY * 0.8;
    }

    /**
     * Update camera position
     */
    update() {
        if (!this.target) return;

        // Calculate target center
        const targetCenterX = this.target.x + this.target.width / 2;
        const targetCenterY = this.target.y + this.target.height / 2;

        // Update look-ahead based on target velocity
        if (this.target.velocityX !== undefined) {
            const targetLookX = this.target.velocityX * 15;
            this.lookAhead.x = Utils.lerp(
                this.lookAhead.x,
                Utils.clamp(targetLookX, -this.lookAhead.maxX, this.lookAhead.maxX),
                this.lookAhead.speed
            );
        }

        if (this.target.velocityY !== undefined) {
            const targetLookY = this.target.velocityY * 10;
            this.lookAhead.y = Utils.lerp(
                this.lookAhead.y,
                Utils.clamp(targetLookY, -this.lookAhead.maxY, this.lookAhead.maxY),
                this.lookAhead.speed
            );
        }

        // Calculate desired camera position
        const desiredX = targetCenterX + this.lookAhead.x - this.width / 2;
        const desiredY = targetCenterY + this.lookAhead.y - this.height / 2;

        // Smooth interpolation to desired position
        this.x = Utils.lerp(this.x, desiredX, this.smoothing);
        this.y = Utils.lerp(this.y, desiredY, this.smoothing);

        // Apply bounds
        if (this.bounds) {
            this.x = Utils.clamp(
                this.x,
                this.bounds.minX,
                Math.max(this.bounds.minX, this.bounds.maxX - this.width)
            );
            this.y = Utils.clamp(
                this.y,
                this.bounds.minY,
                Math.max(this.bounds.minY, this.bounds.maxY - this.height)
            );
        }

        this.updateShake();
    }

    /**
     * Get final camera position (including shake)
     */
    getFinalPosition() {
        return {
            x: Math.round(this.x + this.shake.offsetX),
            y: Math.round(this.y + this.shake.offsetY)
        };
    }

    /**
     * Convert world coordinates to screen coordinates
     */
    worldToScreen(worldX, worldY) {
        const pos = this.getFinalPosition();
        return {
            x: worldX - pos.x,
            y: worldY - pos.y
        };
    }

    /**
     * Convert screen coordinates to world coordinates
     */
    screenToWorld(screenX, screenY) {
        const pos = this.getFinalPosition();
        return {
            x: screenX + pos.x,
            y: screenY + pos.y
        };
    }

    /**
     * Check if a rectangle is visible on screen
     */
    isVisible(x, y, width, height) {
        const pos = this.getFinalPosition();
        return (
            x + width > pos.x &&
            x < pos.x + this.width &&
            y + height > pos.y &&
            y < pos.y + this.height
        );
    }
}
