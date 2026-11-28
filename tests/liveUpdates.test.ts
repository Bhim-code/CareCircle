import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  authMessage,
  liveSocketUrl,
  needsNewToken,
  parseLiveMessage,
  reconnectDelay,
  touchesAccount,
  touchesNotifications,
} from '../src/application/liveUpdates';
import { liveReloads } from '../src/application/liveUpdates';
import { HttpLiveUpdates, type LiveSocket } from '../src/infrastructure/http/HttpLiveUpdates';
import { ApiError } from '../src/infrastructure/http/ApiError';

describe('live line protocol', () => {
  it('turns the server address into a socket address', () => {
    assert.equal(liveSocketUrl('http://192.168.2.37:8000'), 'ws://192.168.2.37:8000/notifications/live');
    assert.equal(liveSocketUrl('https://api.example.com/'), 'wss://api.example.com/notifications/live');
  });

  it('sends the token as the first message', () => {
    assert.deepEqual(JSON.parse(authMessage('abc')), { token: 'abc' });
  });

  it('reads ready, ping and changed messages', () => {
    assert.deepEqual(parseLiveMessage('{"type":"ready"}'), { kind: 'ready' });
    assert.deepEqual(parseLiveMessage('{"type":"ping"}'), { kind: 'ping' });
    assert.deepEqual(parseLiveMessage('{"type":"changed","topics":["notification","tasks",3]}'), {
      kind: 'changed',
      topics: ['notification', 'tasks'],
    });
    assert.deepEqual(parseLiveMessage('{"type":"changed"}'), { kind: 'changed', topics: [] });
  });

  it('ignores anything it does not understand', () => {
    for (const raw of ['not json', '42', 'null', '{"type":"mystery"}', 7, undefined]) {
      assert.deepEqual(parseLiveMessage(raw), { kind: 'unknown' });
    }
  });

  it('waits longer after each failed try, up to thirty seconds', () => {
    assert.equal(reconnectDelay(0), 1_000);
    assert.equal(reconnectDelay(1), 2_000);
    assert.equal(reconnectDelay(4), 16_000);
    assert.equal(reconnectDelay(5), 30_000);
    assert.equal(reconnectDelay(500), 30_000);
  });

  it('waits a minute when the server says there are too many lines', () => {
    assert.equal(reconnectDelay(0, 4429), 60_000);
  });

  it('knows when a new token is needed', () => {
    assert.equal(needsNewToken(4401), true);
    assert.equal(needsNewToken(1006), false);
    assert.equal(needsNewToken(undefined), false);
  });

  it('knows which topics matter', () => {
    assert.equal(touchesNotifications(['tasks', 'notification']), true);
    assert.equal(touchesNotifications(['tasks']), false);
    assert.equal(touchesAccount(['roles']), true);
    assert.equal(touchesAccount(['company']), true);
    assert.equal(touchesAccount(['notification']), false);
  });
});

class FakeSocket implements LiveSocket {
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: ((event: { code: number }) => void) | null = null;
  onerror: (() => void) | null = null;
  sent: string[] = [];
  closed = false;
  constructor(readonly url: string) {}
  send(data: string) {
    this.sent.push(data);
  }
  close() {
    this.closed = true;
  }
}

function setup(tokenFor: (renew: boolean) => Promise<string> = async (renew) => (renew ? 'new' : 'old')) {
  const sockets: FakeSocket[] = [];
  const waits: number[] = [];
  const pending: Array<() => void> = [];
  const renewals: boolean[] = [];
  const live = new HttpLiveUpdates(
    {
      currentAccessToken: (renew = false) => {
        renewals.push(renew);
        return tokenFor(renew);
      },
      liveUrl: () => 'ws://host/notifications/live',
    },
    (url) => {
      const socket = new FakeSocket(url);
      sockets.push(socket);
      return socket;
    },
    {
      set: (run, ms) => {
        waits.push(ms);
        pending.push(run);
        return pending.length;
      },
      clear: () => {
        pending.length = 0;
      },
    },
  );
  return { live, sockets, waits, pending, renewals };
}

const tick = () => new Promise((resolve) => setImmediate(resolve));

describe('HttpLiveUpdates', () => {
  it('opens the line, sends the token and passes on changes', async () => {
    const { live, sockets } = setup();
    const heard: string[][] = [];
    live.connect((topics) => heard.push([...topics]));
    await tick();
    assert.equal(sockets.length, 1);
    assert.equal(sockets[0].url, 'ws://host/notifications/live');
    sockets[0].onopen?.();
    assert.deepEqual(JSON.parse(sockets[0].sent[0]), { token: 'old' });
    sockets[0].onmessage?.({ data: '{"type":"ready"}' });
    sockets[0].onmessage?.({ data: '{"type":"ping"}' });
    sockets[0].onmessage?.({ data: '{"type":"changed","topics":["notification"]}' });
    assert.deepEqual(heard, [['notification']]);
  });

  it('opens again after a pause when the line drops', async () => {
    const { live, sockets, waits, pending } = setup();
    live.connect(() => undefined);
    await tick();
    sockets[0].onclose?.({ code: 1006 });
    assert.deepEqual(waits, [1_000]);
    pending.shift()?.();
    await tick();
    assert.equal(sockets.length, 2);
  });

  it('asks for a new token after "sign in again"', async () => {
    const { live, sockets, pending, renewals } = setup();
    live.connect(() => undefined);
    await tick();
    sockets[0].onclose?.({ code: 4401 });
    pending.shift()?.();
    await tick();
    assert.deepEqual(renewals, [false, true]);
    sockets[1].onopen?.();
    assert.deepEqual(JSON.parse(sockets[1].sent[0]), { token: 'new' });
  });

  it('waits a minute after "too many"', async () => {
    const { live, sockets, waits } = setup();
    live.connect(() => undefined);
    await tick();
    sockets[0].onclose?.({ code: 4429 });
    assert.deepEqual(waits, [60_000]);
  });

  it('starts the pauses over once the server says ready', async () => {
    const { live, sockets, waits, pending } = setup();
    live.connect(() => undefined);
    await tick();
    sockets[0].onclose?.({ code: 1006 });
    pending.shift()?.();
    await tick();
    sockets[1].onclose?.({ code: 1006 });
    pending.shift()?.();
    await tick();
    sockets[2].onmessage?.({ data: '{"type":"ready"}' });
    sockets[2].onclose?.({ code: 1006 });
    assert.deepEqual(waits, [1_000, 2_000, 1_000]);
  });

  it('stays shut when the sign-in has ended', async () => {
    const { live, sockets, waits } = setup(async () => {
      throw new ApiError(401, 'session_expired', 'Your session has ended. Please sign in again.');
    });
    live.connect(() => undefined);
    await tick();
    assert.equal(sockets.length, 0);
    assert.deepEqual(waits, []);
  });

  it('tries again when the token could not be read for another reason', async () => {
    const { live, sockets, waits } = setup(async () => {
      throw new ApiError(0, 'network', 'No connection.');
    });
    live.connect(() => undefined);
    await tick();
    assert.equal(sockets.length, 0);
    assert.deepEqual(waits, [1_000]);
  });

  it('closes the line for good when stopped', async () => {
    const { live, sockets, pending } = setup();
    const stop = live.connect(() => undefined);
    await tick();
    stop();
    assert.equal(sockets[0].closed, true);
    sockets[0].onclose?.({ code: 1000 });
    assert.equal(pending.length, 0);
  });

  it('does not open a line if stopped before the token arrived', async () => {
    const { live, sockets } = setup();
    const stop = live.connect(() => undefined);
    stop();
    await tick();
    assert.equal(sockets.length, 0);
  });
});

describe('what a live change loads again', () => {
  it('reloads medicines, doses and alarms on "doses"', () => {
    assert.deepEqual(liveReloads(['doses']), {
      notifications: false,
      account: false,
      doses: true,
      tasks: false,
      records: false,
    });
  });

  it('reloads the care plan on "tasks" and records on "records"', () => {
    const reload = liveReloads(['tasks', 'records']);
    assert.equal(reload.tasks, true);
    assert.equal(reload.records, true);
    assert.equal(reload.doses, false);
  });

  it('keeps the bell and the account reloads as before', () => {
    const reload = liveReloads(['notification', 'roles']);
    assert.equal(reload.notifications, true);
    assert.equal(reload.account, true);
    assert.equal(liveReloads(['company']).account, true);
  });

  it('ignores topics the phone has no list for, and empty messages', () => {
    for (const topics of [['people'], [], ['something-new']]) {
      const reload = liveReloads(topics);
      assert.deepEqual(Object.values(reload), [false, false, false, false, false]);
    }
  });
});
