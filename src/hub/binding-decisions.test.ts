import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_PAD_BUTTONS, resetSettings, updateSettings } from '../../shared/settings';
import { keyAssignMessage, nextPadPress, padAssignMessage, seatKeyAssignMessage } from './binding-decisions';

describe('gamepad capture', () => {
  it('ignores an already held button until it is released and pressed again', () => {
    const initial = new Set(['0:0']);
    const waiting = nextPadPress(initial, new Set(['0:0']));
    expect(waiting).toEqual({ held: initial, button: null });
    const released = nextPadPress(waiting.held, new Set());
    expect(released.held).toEqual(new Set());
    expect(initial).toEqual(new Set(['0:0']));
    expect(nextPadPress(released.held, new Set(['0:0'])).button).toBe(0);
  });

  it('captures the first fresh button across multiple controllers', () => {
    expect(nextPadPress(new Set(), new Set(['1:5'])).button).toBe(5);
    expect(nextPadPress(new Set(), new Set(['0:3', '1:7'])).button).toBe(3);
    expect(nextPadPress(new Set(['0:0']), new Set(['0:0', '1:0'])).button).toBe(0);
  });
});

describe('binding decisions', () => {
  beforeEach(() => resetSettings());

  it('rejects gamepad clashes but accepts a free button', () => {
    expect(padAssignMessage('pause', DEFAULT_PAD_BUTTONS.action)).toEqual({
      save: false,
      note: expect.stringContaining('already used for Action'),
    });
    expect(padAssignMessage('action', 31)).toEqual({ save: true, note: '' });
  });

  it('explains when a shared action also triggers a game-specific control', () => {
    const matched = Array.from({ length: 32 }, (_, button) => padAssignMessage('pause', button))
      .find(({ note }) => note.includes('is also used by'));
    expect(matched).toEqual({ save: true, note: expect.stringContaining('One press will do both there.') });
  });

  it('rejects shared and seat-level clashes without saving', () => {
    expect(keyAssignMessage('right', { code: 65, label: 'A' }, 'a')).toEqual({
      save: false,
      note: expect.stringContaining('already used for Move left'),
    });
    expect(seatKeyAssignMessage(2, 'right', { code: 65, label: 'A' }, 'a')).toEqual({
      save: false,
      note: expect.stringContaining("Player 1's Move left"),
    });
  });

  it('keeps a solo shared binding but warns when the same key is used by a seat', () => {
    updateSettings({ seatBindings: { 2: { left: { code: 120, label: 'F9' } } } });
    expect(keyAssignMessage('pause', { code: 120, label: 'F9' }, 'F9')).toEqual({
      save: true,
      note: expect.stringContaining("Player 2's Move left uses F9 in two-player modes"),
    });
  });

  it('rejects unbindable keys in either panel and accepts a binding for its own seat', () => {
    const tab = { code: 9, label: 'Tab' };
    const expected = { save: false, note: "Tab can't be used for controls." };
    expect(keyAssignMessage('left', tab, 'Tab')).toEqual(expected);
    expect(seatKeyAssignMessage(1, 'left', tab, 'Tab')).toEqual(expected);
    expect(seatKeyAssignMessage(1, 'left', { code: 65, label: 'A' }, 'a')).toEqual({ save: true, note: '' });
  });
});
