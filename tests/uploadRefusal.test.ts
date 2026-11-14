import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { uploadRefusal } from '../src/application/uploadRefusal';
import { ApiError } from '../src/infrastructure/http/ApiError';

const DEFAULTS = { tooBig: 'Too big. The most allowed is 10 MB.', wrongType: 'Wrong type. Use a PDF.' };

describe('uploadRefusal', () => {
  it('uses the app\'s own sentence, with the limit, when the server sent none', () => {
    assert.equal(uploadRefusal(new ApiError(413, 'too_large', 'That file is too large.'), DEFAULTS), DEFAULTS.tooBig);
    assert.equal(uploadRefusal(new ApiError(415, 'unsupported_media_type', 'That kind of file cannot be added.'), DEFAULTS), DEFAULTS.wrongType);
  });

  it('keeps the server\'s sentence when it sent one', () => {
    assert.equal(uploadRefusal(new ApiError(413, 'payload_too_large', 'Up to 8 MB.', { serverMessage: true }), DEFAULTS), 'Up to 8 MB.');
    assert.equal(uploadRefusal(new ApiError(415, 'unsupported_media_type', 'No scripts.', { serverMessage: true }), DEFAULTS), 'No scripts.');
  });

  it('prefers the note about the file field over the general sentence', () => {
    const error = new ApiError(415, 'unsupported_media_type', 'No.', { fields: { file: 'Only PDF, JPEG, PNG or HEIC.' }, serverMessage: true });
    assert.equal(uploadRefusal(error, DEFAULTS), 'Only PDF, JPEG, PNG or HEIC.');
  });

  it('recognises a refusal by its code when the status was lost', () => {
    assert.equal(uploadRefusal({ status: 0, code: 'payload_too_large', message: 'x' }, DEFAULTS), DEFAULTS.tooBig);
    assert.equal(uploadRefusal({ status: 0, code: 'unsupported_media_type', message: 'x' }, DEFAULTS), DEFAULTS.wrongType);
  });

  it('ignores a blank server sentence', () => {
    assert.equal(uploadRefusal(new ApiError(413, 'payload_too_large', '   ', { serverMessage: true }), DEFAULTS), DEFAULTS.tooBig);
  });

  it('returns null for any other failure, and for things that are not errors', () => {
    assert.equal(uploadRefusal(new ApiError(500, 'error', 'x'), DEFAULTS), null);
    assert.equal(uploadRefusal(new ApiError(422, 'invalid', 'x'), DEFAULTS), null);
    assert.equal(uploadRefusal(null, DEFAULTS), null);
    assert.equal(uploadRefusal('boom', DEFAULTS), null);
  });
});
