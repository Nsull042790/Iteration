/**
 * ITERATION - Comfort Settings
 * Saved player options for screen shake strength and flashing effects.
 * Until the player picks a value, the system's reduced-motion setting decides.
 */

class ComfortSettings {
    constructor() {
        this.storageKey = 'iteration_comfort_settings';
        this.saved = this.load();

        this.motionQuery = window.matchMedia
            ? window.matchMedia('(prefers-reduced-motion: reduce)')
            : null;
        if (this.motionQuery && this.motionQuery.addEventListener) {
            this.motionQuery.addEventListener('change', () => this.apply());
        }
        this.apply();
    }

    load() {
        try {
            const data = JSON.parse(localStorage.getItem(this.storageKey) || '{}');
            const saved = {};
            if (data && Number.isFinite(data.shake)) {
                saved.shake = Utils.clamp(data.shake, 0, 100);
            }
            if (data && typeof data.reduceFlashing === 'boolean') {
                saved.reduceFlashing = data.reduceFlashing;
            }
            return saved;
        } catch (e) {
            return {};
        }
    }

    set(key, value) {
        this.saved[key] = value;
        try {
            localStorage.setItem(this.storageKey, JSON.stringify(this.saved));
        } catch (e) {}
        this.apply();
    }

    systemReducedMotion() {
        return !!(this.motionQuery && this.motionQuery.matches);
    }

    /** Screen shake strength, 0-100 */
    get shake() {
        if (this.saved.shake !== undefined) return this.saved.shake;
        return this.systemReducedMotion() ? 0 : 100;
    }

    get reduceFlashing() {
        if (this.saved.reduceFlashing !== undefined) return this.saved.reduceFlashing;
        return this.systemReducedMotion();
    }

    apply() {
        document.body.classList.toggle('reduce-flashing', this.reduceFlashing);
    }
}

window.comfortSettings = new ComfortSettings();
