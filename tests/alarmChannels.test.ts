import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { describe, it } from 'node:test';
import {
  ALARM_CHANNEL_PREFIX,
  ALARM_SOUND,
  channelId,
  isOldAlarmChannel,
} from '../src/application/alarmChannels';

const require = createRequire(import.meta.url);
const { patchSource, run, MARKER, ORIGINAL } = require('../scripts/patch-notify-kit.js') as {
  patchSource(source: string): string;
  run(root?: string): boolean;
  MARKER: string;
  ORIGINAL: string;
};

const root = path.join(__dirname, '..');
const LIBRARY_FILE = path.join(
  root,
  'node_modules/react-native-notify-kit/android/src/main/java/app/notifee/core/ChannelManager.java',
);

describe('alarm channels', () => {
  it('gives each sound and vibration choice its own new channel', () => {
    const ids = [true, false].flatMap((sound) => [true, false].map((vibration) => channelId({ sound, vibration })));
    assert.equal(new Set(ids).size, 4);
    for (const id of ids) {
      assert.ok(id.startsWith(ALARM_CHANNEL_PREFIX));
      // The build-time patch puts every channel starting "dose-alarm" on the alarm stream.
      assert.ok(id.startsWith('dose-alarm'));
      assert.equal(isOldAlarmChannel(id), false);
    }
  });

  it('recognises the old channels, which rang on the notification stream, and nothing else', () => {
    assert.equal(isOldAlarmChannel('dose-alarm2-sound-vibrate'), true);
    assert.equal(isOldAlarmChannel('dose-alarm'), true);
    assert.equal(isOldAlarmChannel('default'), false);
    assert.equal(isOldAlarmChannel('push-messages'), false);
  });

  it('uses the alarm sound that app.json copies into the Android app', () => {
    const config = JSON.parse(fs.readFileSync(path.join(root, 'app.json'), 'utf8'));
    const plugin = config.expo.plugins.find(
      (entry: unknown) => Array.isArray(entry) && entry[0] === 'expo-notifications',
    );
    assert.ok(plugin, 'expo-notifications plugin is configured');
    const sounds: string[] = plugin[1].sounds;
    assert.ok(sounds.some((file) => path.basename(file, '.wav') === ALARM_SOUND));
    for (const file of sounds) assert.ok(fs.existsSync(path.join(root, file)), `${file} exists`);
  });
});

describe('build-time patch for the alarm stream', () => {
  const sample = [
    'AudioAttributes audioAttributes =',
    '    new AudioAttributes.Builder()',
    `        ${ORIGINAL}`,
    '        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)',
    '        .build();',
  ].join('\n');

  it('puts only "dose-alarm" channels on the alarm stream', () => {
    const patched = patchSource(sample);
    assert.ok(patched.includes(MARKER));
    assert.ok(patched.includes('channelModel.getId().startsWith("dose-alarm")'));
    assert.ok(patched.includes('AudioAttributes.USAGE_ALARM'));
    assert.ok(patched.includes(': AudioAttributes.USAGE_NOTIFICATION'), 'other channels keep the notification stream');
  });

  it('changes nothing when run again', () => {
    const once = patchSource(sample);
    assert.equal(patchSource(once), once);
  });

  it('stops with a clear message if the library code has changed', () => {
    assert.throws(() => patchSource('nothing to see here'), /update scripts\/patch-notify-kit\.js/);
  });

  it('matches the installed library exactly once', () => {
    const source = fs.readFileSync(LIBRARY_FILE, 'utf8');
    // Already patched by postinstall, or still original: either way the patch applies cleanly.
    assert.ok(source.includes(MARKER) || source.split(ORIGINAL).length === 2);
    assert.ok(patchSource(source).includes(MARKER));
  });

  it('patches a copy of the library file on disk, once', () => {
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'notify-kit-'));
    const target = path.join(temp, 'node_modules/react-native-notify-kit/android/src/main/java/app/notifee/core');
    fs.mkdirSync(target, { recursive: true });
    fs.writeFileSync(path.join(target, 'ChannelManager.java'), sample);
    const log = console.log;
    console.log = () => undefined;
    try {
      assert.equal(run(temp), true);
      assert.equal(run(temp), false);
      assert.equal(run(path.join(temp, 'missing')), false);
    } finally {
      console.log = log;
      fs.rmSync(temp, { recursive: true, force: true });
    }
    assert.ok(true);
  });
});
