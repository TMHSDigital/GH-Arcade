import { extraButtonUses, extraKeyUses, extraUsesText } from '../../shared/extra-controls';
import {
  DEFAULT_KEY_LABELS,
  keyClash,
  type KeyBinding,
  padButtonLabel,
  padClash,
  type RebindableAction,
  type Seat,
  type SeatAction,
  seatKeyClash,
  seatKeyUse,
  type SeatKeyUse,
} from '../../shared/settings';

/** Pause and Mute: the actions every game answers to, whatever else its keys and buttons do. */
export const isSharedAction = (action: RebindableAction): boolean => action === 'pause' || action === 'mute';

export const ACTION_NAMES: Record<RebindableAction, string> = {
  left: 'Move left',
  right: 'Move right',
  up: 'Up / jump / thrust',
  down: 'Down / slide / soft drop',
  action: 'Action (launch, fire, jump)',
  alt: 'Alternate (warp, slide)',
  pause: 'Pause',
  mute: 'Mute',
};

/** Keys that cannot be bound: Tab moves focus, and these modifiers and system keys belong to the browser or OS. */
const UNBINDABLE = new Set(['Tab', 'Control', 'Alt', 'AltGraph', 'Meta', 'OS', 'CapsLock', 'ContextMenu', 'Unidentified', 'Dead', 'Process']);

/** What a key is used for in two-player modes, for a message: "Player 1's Move left", or "Pause". */
export const seatUseName = (use: SeatKeyUse): string => (use.seat ? `Player ${use.seat}'s ${ACTION_NAMES[use.action]}` : ACTION_NAMES[use.action]);


type BindingDecision = { save: boolean; note: string };

export function nextPadPress(held: ReadonlySet<string>, down: ReadonlySet<string>): { held: Set<string>; button: number | null } {
  const stillHeld = new Set([...held].filter((id) => down.has(id)));
  const fresh = [...down].find((id) => !stillHeld.has(id));
  return { held: stillHeld, button: fresh === undefined ? null : Number(fresh.split(':')[1]) };
}

export function padAssignMessage(action: RebindableAction, button: number): BindingDecision {
  const clash = padClash(action, button);
  const label = padButtonLabel(button);
  if (clash) return { save: false, note: `${label} is already used for ${ACTION_NAMES[clash]}. Pick another button, or change that one first.` };
  const uses = isSharedAction(action) ? extraButtonUses(button) : [];
  return { save: true, note: uses.length ? `${label} is also used by ${extraUsesText(uses)}. One press will do both there.` : '' };
}

const unbindable = (key: string, binding: KeyBinding): BindingDecision | undefined =>
  UNBINDABLE.has(key) ? { save: false, note: `${binding.label} can't be used for controls.` } : undefined;

export function keyAssignMessage(action: RebindableAction, binding: KeyBinding, key: string): BindingDecision {
  const blocked = unbindable(key, binding);
  if (blocked) return blocked;
  const clash = keyClash(action, binding.code);
  if (clash) return { save: false, note: `${binding.label} is already used for ${ACTION_NAMES[clash]}. Pick another key, or change that one first.` };
  if (!isSharedAction(action)) return { save: true, note: '' };
  const uses = extraKeyUses(binding.code);
  if (uses.length) return { save: true, note: `${binding.label} is also used by ${extraUsesText(uses)}. One press will do both there.` };
  const seatUse = seatKeyUse(binding.code);
  return { save: true, note: seatUse ? `${seatUseName(seatUse)} uses ${binding.label} in two-player modes, so ${ACTION_NAMES[action]} stays on ${DEFAULT_KEY_LABELS[action]} there.` : '' };
}

export function seatKeyAssignMessage(seat: Seat, action: SeatAction, binding: KeyBinding, key: string): BindingDecision {
  const blocked = unbindable(key, binding);
  if (blocked) return blocked;
  const clash = seatKeyClash(seat, action, binding.code);
  return {
    save: !clash,
    note: clash ? `${binding.label} is already used for ${seatUseName(clash)}. Pick another key, or change that one first.` : '',
  };
}
