import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  describeNotificationError,
  destinationForPush,
  groupNotificationsByDay,
  hasNewUnread,
  idsOf,
  isAboutPermissions,
  summarizeUnread,
  unreadLabel,
  withAllRead,
  withRead,
} from '../src/application/notifications';
import type { AppNotification, NotificationList } from '../src/domain/entities/AppNotification';
import { DemoNotificationService } from '../src/infrastructure/demo/DemoNotificationService';
import { ApiClient } from '../src/infrastructure/http/ApiClient';
import { ApiError } from '../src/infrastructure/http/ApiError';
import { HttpNotificationService, toNotification, toNotificationList } from '../src/infrastructure/http/HttpNotificationService';
import { TokenStore } from '../src/infrastructure/http/TokenStore';
import { MemorySessionStorage } from '../src/infrastructure/storage/MemorySessionStorage';
import { EmptyNotificationService } from '../src/infrastructure/supabase/EmptyNotificationService';

const NOW = new Date(2026, 10, 15, 12, 0);
const note = (id: string, hoursAgo: number, read = false, kind = 'permissions.changed'): AppNotification => ({
  id,
  kind,
  title: `Title ${id}`,
  body: `Body ${id}`,
  createdAt: new Date(NOW.getTime() - hoursAgo * 3_600_000).toISOString(),
  readAt: read ? NOW.toISOString() : null,
});
const list = (...items: AppNotification[]): NotificationList => ({ unread: items.filter((i) => i.readAt === null).length, items });

describe('unreadLabel and summarizeUnread', () => {
  it('shows nothing for none, the number, and 99+ for many', () => {
    assert.equal(unreadLabel(0), '');
    assert.equal(unreadLabel(-3), '');
    assert.equal(unreadLabel(7), '7');
    assert.equal(unreadLabel(120), '99+');
  });
  it('says it in a sentence', () => {
    assert.equal(summarizeUnread(0), 'No new notifications');
    assert.equal(summarizeUnread(1), '1 new notification');
    assert.equal(summarizeUnread(3), '3 new notifications');
  });
});

describe('withRead and withAllRead', () => {
  it('marks one as read and lowers the count', () => {
    const before = list(note('a', 1), note('b', 2));
    const after = withRead(before, 'a', NOW);
    assert.equal(after.unread, 1);
    assert.equal(after.items[0].readAt, NOW.toISOString());
    assert.equal(after.items[1].readAt, null);
  });
  it('changes nothing for a read or unknown notification', () => {
    const before = list(note('a', 1, true), note('b', 2));
    assert.equal(withRead(before, 'a', NOW), before);
    assert.equal(withRead(before, 'zzz', NOW), before);
  });
  it('marks everything as read', () => {
    const after = withAllRead(list(note('a', 1), note('b', 2, true), note('c', 3)), NOW);
    assert.equal(after.unread, 0);
    assert.ok(after.items.every((item) => item.readAt !== null));
  });
  it('keeps the same list when nothing is unread', () => {
    const before = list(note('a', 1, true));
    assert.equal(withAllRead(before, NOW), before);
  });
});

describe('hasNewUnread', () => {
  it('does not count the first look as new', () => {
    assert.equal(hasNewUnread(null, list(note('a', 1))), false);
  });
  it('is true when an unread one appears that was not known', () => {
    assert.equal(hasNewUnread(idsOf(list(note('a', 1))), list(note('b', 0), note('a', 1))), true);
  });
  it('is false when nothing new is unread', () => {
    const known = idsOf(list(note('a', 1)));
    assert.equal(hasNewUnread(known, list(note('a', 1))), false);
    assert.equal(hasNewUnread(known, list(note('b', 0, true), note('a', 1))), false);
  });
});

describe('groupNotificationsByDay', () => {
  it('groups by day and keeps the order', () => {
    const days = groupNotificationsByDay([note('a', 1), note('b', 2), note('c', 30)], NOW);
    assert.deepEqual(days.map((d) => d.label), ['Today', 'Yesterday']);
    assert.deepEqual(days[0].items.map((i) => i.id), ['a', 'b']);
    assert.deepEqual(days[1].items.map((i) => i.id), ['c']);
  });
  it('gives no groups for no notifications', () => {
    assert.deepEqual(groupNotificationsByDay([], NOW), []);
  });
});

describe('isAboutPermissions', () => {
  it('is true only for permission changes', () => {
    assert.equal(isAboutPermissions(note('a', 1)), true);
    assert.equal(isAboutPermissions(note('a', 1, false, 'something.else')), false);
  });
});

describe('destinationForPush', () => {
  it('opens the medicines for the dose alert', () => {
    assert.equal(destinationForPush({ title: 'CareCircle', body: "It's time for your 9:00 AM medicine." }), '/medications');
  });
  it('opens the notifications for anything else', () => {
    assert.equal(destinationForPush({ title: 'Your permissions changed', body: 'Sue changed what you may do.' }), '/notifications');
    assert.equal(destinationForPush({}), '/notifications');
    assert.equal(destinationForPush({ title: null, body: null }), '/notifications');
  });
});

describe('describeNotificationError', () => {
  it('explains a lost connection and falls back to a load message', () => {
    assert.match(describeNotificationError({ code: 'network' }), /Cannot reach/);
    assert.match(describeNotificationError(new Error('x')), /could not load your notifications/);
  });
});

describe('toNotification and toNotificationList', () => {
  const row = {
    id: 'n-1',
    kind: 'permissions.changed',
    title: 'Your permissions changed',
    body: 'Sue changed what you may do.',
    aboutUserId: 'u-1',
    actorName: 'Sue Supervisor',
    createdAt: '2026-11-15T10:00:00.000Z',
    readAt: null,
    extra: 1,
  };
  it('reads what the backend sends and ignores extras', () => {
    assert.deepEqual(toNotification(row), {
      id: 'n-1',
      kind: 'permissions.changed',
      title: 'Your permissions changed',
      body: 'Sue changed what you may do.',
      aboutUserId: 'u-1',
      actorName: 'Sue Supervisor',
      createdAt: '2026-11-15T10:00:00.000Z',
      readAt: null,
    });
  });
  it('leaves out who and about whom when the backend sends null', () => {
    const read = toNotification({ ...row, aboutUserId: null, actorName: null, readAt: '2026-11-15T11:00:00.000Z' });
    assert.equal('aboutUserId' in read, false);
    assert.equal('actorName' in read, false);
    assert.equal(read.readAt, '2026-11-15T11:00:00.000Z');
  });
  it('rejects an answer it cannot read', () => {
    assert.throws(() => toNotification({ ...row, id: 5 }), ApiError);
    assert.throws(() => toNotification('nope'), ApiError);
    assert.throws(() => toNotificationList({ unread: 'x', items: [] }), ApiError);
    assert.throws(() => toNotificationList({ unread: 1 }), ApiError);
  });
  it('reads the list with its unread count', () => {
    const result = toNotificationList({ unread: 1, items: [row] });
    assert.equal(result.unread, 1);
    assert.equal(result.items.length, 1);
  });
});

describe('HttpNotificationService', () => {
  const BASE = 'https://api.test';
  async function setup() {
    const calls: string[] = [];
    const tokens = new TokenStore(new MemorySessionStorage());
    await tokens.set({ accessToken: 'a', refreshToken: 'r' });
    const client = new ApiClient({
      baseUrl: BASE,
      tokens,
      fetch: (async (input: string, init: RequestInit = {}) => {
        const path = String(input).replace(BASE, '');
        calls.push(`${init.method ?? 'GET'} ${path}`);
        if (path === '/notifications') {
          return new Response(JSON.stringify({ unread: 1, items: [{ id: 'n-1', kind: 'permissions.changed', title: 'T', body: 'B', createdAt: '2026-11-15T10:00:00.000Z', readAt: null }] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(null, { status: 204 });
      }) as unknown as typeof fetch,
    });
    return { service: new HttpNotificationService(client), calls };
  }

  it('lists with GET /notifications', async () => {
    const { service, calls } = await setup();
    const result = await service.list();
    assert.deepEqual(calls, ['GET /notifications']);
    assert.equal(result.unread, 1);
    assert.equal(result.items[0].id, 'n-1');
  });
  it('marks one read with POST /notifications/{id}/read', async () => {
    const { service, calls } = await setup();
    await service.markRead('n 1');
    assert.deepEqual(calls, ['POST /notifications/n%201/read']);
  });
  it('marks all read with POST /notifications/read-all', async () => {
    const { service, calls } = await setup();
    await service.markAllRead();
    assert.deepEqual(calls, ['POST /notifications/read-all']);
  });
});

describe('DemoNotificationService', () => {
  it('starts with a few, newest first, some unread', async () => {
    const service = new DemoNotificationService(() => NOW.getTime());
    const result = await service.list();
    assert.ok(result.items.length >= 2);
    assert.ok(result.unread >= 1);
    for (let i = 1; i < result.items.length; i++) assert.ok(Date.parse(result.items[i - 1].createdAt) >= Date.parse(result.items[i].createdAt));
  });
  it('remembers what was read', async () => {
    const service = new DemoNotificationService(() => NOW.getTime());
    const first = (await service.list()).items.find((item) => item.readAt === null)!;
    await service.markRead(first.id);
    const afterOne = await service.list();
    assert.equal(afterOne.items.find((item) => item.id === first.id)!.readAt !== null, true);
    await service.markAllRead();
    assert.equal((await service.list()).unread, 0);
  });
});

describe('EmptyNotificationService', () => {
  it('has nothing and accepts reads', async () => {
    const service = new EmptyNotificationService();
    assert.deepEqual(await service.list(), { unread: 0, items: [] });
    await service.markRead('x');
    await service.markAllRead();
  });
});
