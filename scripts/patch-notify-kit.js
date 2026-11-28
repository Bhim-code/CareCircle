#!/usr/bin/env node
/**
 * Makes CareCircle's medicine alarm channels ring on Android's alarm sound stream.
 *
 * react-native-notify-kit creates every notification channel with USAGE_NOTIFICATION, so the
 * phone's silent mode and Do Not Disturb mute it. Alarm channels (ids starting "dose-alarm")
 * get USAGE_ALARM instead: they play at alarm volume and ring in silent mode, like the clock
 * app. Every other channel is left as it was.
 *
 * Runs after `npm install` (the "postinstall" script), so local and EAS builds both get it.
 * Running it again changes nothing. If the library's code no longer matches, it stops the
 * install with a clear message rather than building an app whose alarms stay silent.
 */
const fs = require('node:fs');
const path = require('node:path');

const MARKER = '/* carecircle: alarm channels use the alarm stream */';
const ORIGINAL = '.setUsage(AudioAttributes.USAGE_NOTIFICATION)';
const PATCHED =
  `.setUsage(${MARKER} channelModel.getId().startsWith("dose-alarm")` +
  ' ? AudioAttributes.USAGE_ALARM : AudioAttributes.USAGE_NOTIFICATION)';

const TARGET = path.join(
  'node_modules',
  'react-native-notify-kit',
  'android',
  'src',
  'main',
  'java',
  'app',
  'notifee',
  'core',
  'ChannelManager.java',
);

/** Returns the patched source, or throws if the expected code is not there. */
function patchSource(source) {
  if (source.includes(MARKER)) return source;
  const count = source.split(ORIGINAL).length - 1;
  if (count !== 1) {
    throw new Error(
      `[patch-notify-kit] Expected one "${ORIGINAL}" in ChannelManager.java, found ${count}. ` +
        'The library changed: update scripts/patch-notify-kit.js.',
    );
  }
  return source.replace(ORIGINAL, PATCHED);
}

function run(root = process.cwd()) {
  const file = path.join(root, TARGET);
  if (!fs.existsSync(file)) {
    console.log('[patch-notify-kit] react-native-notify-kit is not installed; nothing to patch.');
    return false;
  }
  const before = fs.readFileSync(file, 'utf8');
  const after = patchSource(before);
  if (after === before) {
    console.log('[patch-notify-kit] Already patched.');
    return false;
  }
  fs.writeFileSync(file, after);
  console.log('[patch-notify-kit] Alarm channels now ring on the alarm stream.');
  return true;
}

module.exports = { patchSource, run, MARKER, ORIGINAL };

if (require.main === module) run();
