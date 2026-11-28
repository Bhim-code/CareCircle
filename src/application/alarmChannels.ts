import type { AlarmLook } from '../domain/services/IAlarmScheduler';

/**
 * Android fixes a channel's sound and vibration when it is made, so each combination gets its
 * own, and a new version number whenever the sound changes. Version 3: CareCircle's alarm sound
 * on the alarm stream (see scripts/patch-notify-kit.js, which keys on the "dose-alarm" start).
 */
export const ALARM_CHANNEL_PREFIX = 'dose-alarm3-';

/** The alarm sound, copied into the Android app by the expo-notifications plugin (app.json). */
export const ALARM_SOUND = 'dose_alarm';

export function channelId(look: AlarmLook): string {
  return `${ALARM_CHANNEL_PREFIX}${look.sound ? 'sound' : 'quiet'}-${look.vibration ? 'vibrate' : 'still'}`;
}

/** Channels left by older versions of the app, which rang on the notification stream. */
export function isOldAlarmChannel(id: string): boolean {
  return id.startsWith('dose-alarm') && !id.startsWith(ALARM_CHANNEL_PREFIX);
}
