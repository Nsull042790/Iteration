/**
 * ITERATION - Utility Functions
 */

const Utils = {
    /**
     * Clamp a value between min and max
     */
    clamp(value, min, max) {
        return Math.max(min, Math.min(max, value));
    },

    /**
     * Linear interpolation
     */
    lerp(start, end, t) {
        return start + (end - start) * t;
    },

    /**
     * Check if two rectangles overlap (AABB collision)
     */
    rectsOverlap(a, b) {
        return (
            a.x < b.x + b.width &&
            a.x + a.width > b.x &&
            a.y < b.y + b.height &&
            a.y + a.height > b.y
        );
    },

    /**
     * Get overlap between two rectangles
     */
    getOverlap(a, b) {
        const overlapX = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
        const overlapY = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
        return { x: overlapX, y: overlapY };
    },

    /**
     * Random number between min and max
     */
    random(min, max) {
        return Math.random() * (max - min) + min;
    },

    /**
     * Random integer between min and max (inclusive)
     */
    randomInt(min, max) {
        return Math.floor(Math.random() * (max - min + 1)) + min;
    },

    /**
     * Convert degrees to radians
     */
    degToRad(degrees) {
        return degrees * (Math.PI / 180);
    },

    /**
     * Distance between two points
     */
    distance(x1, y1, x2, y2) {
        const dx = x2 - x1;
        const dy = y2 - y1;
        return Math.sqrt(dx * dx + dy * dy);
    },

    /**
     * Create a simple ID generator
     */
    createIdGenerator() {
        let id = 0;
        return () => ++id;
    },

    /**
     * Deep clone an object
     */
    deepClone(obj) {
        return JSON.parse(JSON.stringify(obj));
    },

    /**
     * Format number with leading zeros
     */
    padNumber(num, size) {
        let s = String(num);
        while (s.length < size) s = '0' + s;
        return s;
    },

    /**
     * Shared attack warning (2D mode): a red ring closing in on the attacker
     */
    drawTelegraph(ctx, x, y, radius, progress) {
        ctx.save();
        ctx.globalAlpha = 0.35 + progress * 0.65;
        ctx.strokeStyle = '#ff2244';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(x, y, radius * (2.4 - progress * 1.4), 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
    }
};

// Freeze to prevent modifications
Object.freeze(Utils);
