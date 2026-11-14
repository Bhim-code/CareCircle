import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ApiClient } from '../src/infrastructure/http/ApiClient';
import { ApiError } from '../src/infrastructure/http/ApiError';
import { HttpHealthRecordService } from '../src/infrastructure/http/HttpHealthRecordService';
import { HttpRecordEntryService } from '../src/infrastructure/http/HttpRecordEntryService';
import { TokenStore } from '../src/infrastructure/http/TokenStore';
import { makeWebFileAppender, makeWebPhotoAppender } from '../src/infrastructure/http/webFiles';
import { MemorySessionStorage } from '../src/infrastructure/storage/MemorySessionStorage';
import { describeDocumentError } from '../src/application/documents';
import { describeEntryError } from '../src/application/recordEntries';

const PDF = { uri: 'blob:http://localhost/abc', name: 'lab.pdf', mimeType: 'application/pdf', sizeBytes: 3 };

async function sentFile(form: FormData): Promise<File> {
  const sent = form.get('file');
  assert.ok(sent instanceof Blob, 'the form holds real file bytes, not an address');
  return sent as File;
}

describe('web document files', () => {
  it('reads the file and sends its bytes with the chosen name', async () => {
    const reads: string[] = [];
    const append = makeWebFileAppender(async (uri) => {
      reads.push(uri);
      return new Blob(['%PDF'], { type: 'application/pdf' });
    });
    const form = new FormData();
    await append(form, PDF);
    const file = await sentFile(form);
    assert.deepEqual(reads, [PDF.uri]);
    assert.equal(file.name, 'lab.pdf');
    assert.equal(file.type, 'application/pdf');
    assert.equal(await file.text(), '%PDF');
  });

  it('uses the picker\'s type when the browser gave the file none', async () => {
    const append = makeWebFileAppender(async () => new Blob(['%PDF']));
    const form = new FormData();
    await append(form, PDF);
    assert.equal((await sentFile(form)).type, 'application/pdf');
  });

  it('falls back to a plain binary type when nothing says what the file is', async () => {
    const append = makeWebFileAppender(async () => new Blob(['x']));
    const form = new FormData();
    await append(form, { ...PDF, mimeType: null });
    assert.equal((await sentFile(form)).type, 'application/octet-stream');
  });

  it('says so plainly when the file cannot be read', async () => {
    const append = makeWebFileAppender(async () => {
      throw new TypeError('Failed to fetch');
    });
    await assert.rejects(append(new FormData(), PDF), (e: ApiError) => {
      assert.equal(e.code, 'file_unreadable');
      assert.equal(describeDocumentError(e), 'We could not read that file. Please choose it again.');
      assert.match(describeEntryError(e), /read that photo/);
      return true;
    });
  });
});

describe('web record photos', () => {
  it('sends a PNG as a png and anything else as a jpg', async () => {
    const png = new FormData();
    await makeWebPhotoAppender(async () => new Blob(['x'], { type: 'image/png' }))(png, 'blob:http://localhost/1');
    assert.equal((await sentFile(png)).name, 'photo.png');
    assert.equal((await sentFile(png)).type, 'image/png');

    const other = new FormData();
    await makeWebPhotoAppender(async () => new Blob(['x'], { type: 'image/heic' }))(other, 'blob:http://localhost/2');
    assert.equal((await sentFile(other)).name, 'photo.jpg');
    assert.equal((await sentFile(other)).type, 'image/jpeg');
  });
});

describe('the services wait for the file to be read', () => {
  async function client(sent: FormData[]) {
    const tokens = new TokenStore(new MemorySessionStorage());
    await tokens.set({ accessToken: 'a', refreshToken: 'r' });
    return new ApiClient({
      baseUrl: 'https://api.test',
      tokens,
      fetch: (async (_input: string, init: RequestInit = {}) => {
        if (init.body instanceof FormData) sent.push(init.body);
        return new Response(JSON.stringify({ id: 'd-1', title: 't', category: 'other', patientId: 'p-1', photoUri: '/files/photos/x.jpg', uploadedAt: '2026-11-06T10:00:00Z' }), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        });
      }) as unknown as typeof fetch,
    });
  }

  it('a document upload carries the bytes read after the wait', async () => {
    const sent: FormData[] = [];
    const slow = makeWebFileAppender(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      return new Blob(['%PDF'], { type: 'application/pdf' });
    });
    const service = new HttpHealthRecordService(await client(sent), slow);
    await service.upload('p-1', { title: 't', category: 'other', recordedOn: null, file: PDF });
    assert.equal(sent.length, 1);
    assert.equal(await (await sentFile(sent[0])).text(), '%PDF');
  });

  it('a record photo upload carries the bytes read after the wait', async () => {
    const sent: FormData[] = [];
    const slow = makeWebPhotoAppender(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      return new Blob(['img'], { type: 'image/png' });
    });
    const service = new HttpRecordEntryService(await client(sent), slow);
    await (service as unknown as { photoLink(uri: string): Promise<string | null> }).photoLink('blob:http://localhost/9');
    assert.equal(sent.length, 1);
    assert.equal(await (await sentFile(sent[0])).text(), 'img');
  });
});
