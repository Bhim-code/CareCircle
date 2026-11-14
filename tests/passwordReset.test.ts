import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readResetToken, validateNewPassword } from '../src/application/passwordReset';

describe('readResetToken', () => {
  it('reads the token from the link', () => {
    assert.equal(readResetToken('abc123'), 'abc123');
    assert.equal(readResetToken(['abc123', 'other']), 'abc123');
  });

  it('treats a missing, empty or impossible token as no token', () => {
    assert.equal(readResetToken(undefined), null);
    assert.equal(readResetToken('   '), null);
    assert.equal(readResetToken('x'.repeat(201)), null);
  });
});

describe('validateNewPassword', () => {
  it('accepts 8 or more characters typed the same twice', () => {
    assert.deepEqual(validateNewPassword('new-secret', 'new-secret'), {});
  });

  it('asks for at least 8 characters', () => {
    assert.match(validateNewPassword('short', 'short').password ?? '', /at least 8/);
  });

  it('refuses more than 128 characters, like the server', () => {
    const long = 'a'.repeat(129);
    assert.match(validateNewPassword(long, long).password ?? '', /128/);
  });

  it('says when the two passwords differ', () => {
    assert.match(validateNewPassword('new-secret', 'new-secreT').repeat ?? '', /do not match/);
  });

  it('asks for the password again when the second field is empty', () => {
    assert.ok(validateNewPassword('new-secret', '').repeat);
  });
});
