import { describe, expect, it } from 'vitest';
import { GREEN, RED, WARM_WHITE_K, type LampState } from './domain.js';
import { Executor } from './executor.js';
import { FakeLamp } from './testing/fakes.js';

const onLamp = () => new FakeLamp({ on: true, rgb: null, colorTempK: 4000, brightness: 80 });

async function applyAll(executor: Executor, states: LampState[]) {
  for (const state of states) await executor.apply(state);
}

describe('Executor', () => {
  it('sends green, red, then warm white for a full alert', async () => {
    const lamp = onLamp();
    await applyAll(new Executor(lamp), ['none', 'green', 'red', 'warmWhite', 'none']);
    expect(lamp.commands).toEqual([
      { type: 'setRgb', color: GREEN },
      { type: 'setRgb', color: RED },
      { type: 'setColorTemp', kelvin: WARM_WHITE_K },
    ]);
  });

  it('sends only when the state changes', async () => {
    const lamp = onLamp();
    await applyAll(new Executor(lamp), ['green', 'green', 'green', 'warmWhite', 'warmWhite']);
    expect(lamp.commands).toEqual([
      { type: 'setRgb', color: GREEN },
      { type: 'setColorTemp', kelvin: WARM_WHITE_K },
    ]);
  });

  it('never sends anything for none when no alert is showing', async () => {
    const lamp = onLamp();
    await applyAll(new Executor(lamp), ['none', 'none', 'warmWhite', 'none']);
    expect(lamp.commands).toEqual([]);
  });

  it.each(['green', 'red'] as const)(
    'ends a %s alert with warm white when the plan drops to none',
    async (alert) => {
      const lamp = onLamp();
      await applyAll(new Executor(lamp), [alert, 'none', 'none']);
      expect(lamp.commands).toEqual([
        { type: 'setRgb', color: alert === 'green' ? GREEN : RED },
        { type: 'setColorTemp', kelvin: WARM_WHITE_K },
      ]);
    },
  );

  it('retries ending an alert when the warm white command fails', async () => {
    const lamp = onLamp();
    const executor = new Executor(lamp);
    await executor.apply('red');
    const setColorTemp = lamp.setColorTemp.bind(lamp);
    lamp.setColorTemp = () => Promise.reject(new Error('Govee 500'));
    await expect(executor.apply('none')).rejects.toThrow('Govee 500');
    expect(executor.current).toBe('red');

    lamp.setColorTemp = setColorTemp;
    await executor.apply('none');
    expect(lamp.commands.at(-1)).toEqual({ type: 'setColorTemp', kelvin: WARM_WHITE_K });
    expect(executor.current).toBe('none');
  });

  it('turns the lamp on first when it is off', async () => {
    const lamp = new FakeLamp();
    await new Executor(lamp).apply('green');
    expect(lamp.commands).toEqual([{ type: 'turnOn' }, { type: 'setRgb', color: GREEN }]);
  });

  it('turns the lamp back on if it was switched off during the alert', async () => {
    const lamp = onLamp();
    const executor = new Executor(lamp);
    await executor.apply('green');
    lamp.state = { ...lamp.state, on: false };
    await executor.apply('red');
    expect(lamp.commands.slice(1)).toEqual([{ type: 'turnOn' }, { type: 'setRgb', color: RED }]);
  });

  it('turns the lamp on when its state cannot be read', async () => {
    const lamp = onLamp();
    lamp.getState = () => Promise.reject(new Error('429'));
    await new Executor(lamp).apply('green');
    expect(lamp.commands).toEqual([{ type: 'turnOn' }, { type: 'setRgb', color: GREEN }]);
  });

  it('leaves the lamp alone for warm white when no alert was showing', async () => {
    const lamp = onLamp();
    const executor = new Executor(lamp);
    await applyAll(executor, ['warmWhite', 'warmWhite']);
    expect(lamp.commands).toEqual([]);
    expect(executor.current).toBe('warmWhite');
  });

  it('retries a failed command the next time the same state is applied', async () => {
    const lamp = onLamp();
    const executor = new Executor(lamp);
    const setRgb = lamp.setRgb.bind(lamp);
    lamp.setRgb = () => Promise.reject(new Error('Govee 500'));
    await expect(executor.apply('green')).rejects.toThrow('Govee 500');
    expect(executor.current).toBe('none');

    lamp.setRgb = setRgb;
    await executor.apply('green');
    expect(lamp.commands).toEqual([{ type: 'setRgb', color: GREEN }]);
    expect(executor.current).toBe('green');
  });
});
