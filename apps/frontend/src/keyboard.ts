/** Keyboard helpers shared by dialogs and inline shortcuts. */

/** True while an IME is composing, including the Enter that confirms the composition. */
export function isComposingKey(event: {
  isComposing?: boolean;
  nativeEvent?: { isComposing?: boolean };
  keyCode: number;
}): boolean {
  return (
    event.isComposing === true || event.nativeEvent?.isComposing === true || event.keyCode === 229
  );
}
