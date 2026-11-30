import * as Haptics from 'expo-haptics';

let _hapticsEnabled = true;

export function setHapticsEnabledPreference(enabled: boolean): void {
  _hapticsEnabled = Boolean(enabled);
}

export function isHapticsEnabled(): boolean {
  return _hapticsEnabled;
}

export function triggerHapticError(enabledOverride?: boolean): void {
  if (!(enabledOverride ?? _hapticsEnabled)) return;
  Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
}

export function triggerHapticSuccess(enabledOverride?: boolean): void {
  if (!(enabledOverride ?? _hapticsEnabled)) return;
  Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
}

export function triggerHapticLight(enabledOverride?: boolean): void {
  if (!(enabledOverride ?? _hapticsEnabled)) return;
  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
}

export function triggerHapticSelection(enabledOverride?: boolean): void {
  if (!(enabledOverride ?? _hapticsEnabled)) return;
  Haptics.selectionAsync().catch(() => {});
}
