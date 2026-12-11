import { GREEN, RED, WARM_WHITE_K, type LampDriver, type LampState } from './domain.js';

/**
 * Turns planned states into lamp commands, only when the state changes.
 *
 * - `none` sends nothing (R7), except that an alert still showing green or red is ended with
 *   warm white, so an event that is deleted, declined or moved later doesn't leave it showing.
 * - `warmWhite` ends an alert, so it is only sent when the lamp is showing green or red.
 *   Coming from `none` (e.g. the service started mid-event) it is recorded but not sent,
 *   which also keeps it from being sent later in the same window.
 * - Before a colour, the lamp is turned on if it is off (R10).
 * - A failed command leaves the remembered state alone and rethrows, so the next call
 *   with the same state tries again.
 */
export class Executor {
  #current: LampState = 'none';

  constructor(private readonly lamp: LampDriver) {}

  /** The state the lamp was last moved to (or deliberately left in). */
  get current(): LampState {
    return this.#current;
  }

  async apply(desired: LampState): Promise<void> {
    if (desired === this.#current) return;
    const alertShowing = this.#current === 'green' || this.#current === 'red';
    if (desired === 'none' && alertShowing) {
      await this.#show('warmWhite');
    } else if (desired !== 'none' && (desired !== 'warmWhite' || alertShowing)) {
      await this.#show(desired);
    }
    this.#current = desired;
  }

  async #show(state: Exclude<LampState, 'none'>): Promise<void> {
    await this.#ensureOn();
    if (state === 'warmWhite') await this.lamp.setColorTemp(WARM_WHITE_K);
    else await this.lamp.setRgb(state === 'green' ? GREEN : RED);
  }

  async #ensureOn(): Promise<void> {
    let on = false;
    try {
      ({ on } = await this.lamp.getState());
    } catch {
      // Turning on a lamp that is already on is harmless; missing the alert is not.
    }
    if (!on) await this.lamp.turnOn();
  }
}
