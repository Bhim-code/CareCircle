import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { describeAuthError } from '../src/application/describeAuthError';
import { firstName, greetingFor } from '../src/application/greeting';
import { AuthError } from '../src/domain/errors/AuthError';

describe('describeAuthError', () => {
  it('gives a plain-language message for AuthErrors and a safe one for anything else', () => {
    assert.match(describeAuthError(new AuthError('invalid_credentials')), /do not match/);
    assert.match(describeAuthError(new AuthError('account_disabled')), /turned off\. Contact your supervisor/);
    assert.match(describeAuthError(new Error('boom')), /Something went wrong/);
    assert.match(describeAuthError('weird'), /Something went wrong/);
  });
});

describe('greeting', () => {
  it('greets by time of day', () => {
    assert.equal(greetingFor(new Date(2026, 0, 1, 8)), 'Good morning');
    assert.equal(greetingFor(new Date(2026, 0, 1, 14)), 'Good afternoon');
    assert.equal(greetingFor(new Date(2026, 0, 1, 20)), 'Good evening');
  });

  it('takes the first word of a name', () => {
    assert.equal(firstName('  Ana Maria Lopez '), 'Ana');
    assert.equal(firstName(''), '');
  });
});
