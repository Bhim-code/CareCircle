import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  MAX_GROUP_NAME_LENGTH,
  isSignUpChoice,
  requestedRole,
  validateGroupName,
} from '../src/application/signUpChoice';
import { validateSignUp } from '../src/application/validation/authValidators';
import { AuthError } from '../src/domain/errors/AuthError';
import { ApiClient } from '../src/infrastructure/http/ApiClient';
import { buildSignUpBody, HttpAuthService } from '../src/infrastructure/http/HttpAuthService';
import { TokenStore } from '../src/infrastructure/http/TokenStore';
import { DemoAuthService, DEMO_PASSWORD } from '../src/infrastructure/demo/DemoAuthService';
import { MemorySessionStorage } from '../src/infrastructure/storage/MemorySessionStorage';

const GOOD = { name: 'Fern', email: 'fern@x.co', password: 'password1', confirmation: 'password1' };

describe('the family sign-up choice', () => {
  it('is a third choice, next to patient and caregiver', () => {
    for (const choice of ['patient', 'caregiver', 'family']) assert.ok(isSignUpChoice(choice), choice);
    for (const bad of ['admin', 'supervisor', '', undefined, 3]) assert.equal(isSignUpChoice(bad), false);
  });

  it('asks for no role: the backend makes the signer a supervisor', () => {
    assert.equal(requestedRole('patient'), 'patient');
    assert.equal(requestedRole('caregiver'), 'caregiver');
    assert.equal(requestedRole('family'), undefined);
  });
});

describe('the family group name', () => {
  it('must be typed and not too long', () => {
    assert.match(validateGroupName('')!, /Enter a name/);
    assert.ok(validateGroupName('   '));
    assert.ok(validateGroupName('x'.repeat(MAX_GROUP_NAME_LENGTH + 1)));
    assert.equal(validateGroupName('x'.repeat(MAX_GROUP_NAME_LENGTH)), undefined);
    assert.equal(validateGroupName(' The Hendersons '), undefined);
  });

  it('is asked for only when the choice is family', () => {
    assert.deepEqual(Object.keys(validateSignUp({ ...GOOD, role: 'family' })), ['groupName']);
    assert.deepEqual(validateSignUp({ ...GOOD, role: 'family', groupName: 'The Hendersons' }), {});
    assert.deepEqual(validateSignUp({ ...GOOD, role: 'caregiver' }), {});
    assert.deepEqual(validateSignUp({ ...GOOD, role: 'patient', groupName: '' }), {});
  });

  it('still refuses roles that are not on the screen', () => {
    assert.ok(validateSignUp({ ...GOOD, role: 'supervisor', groupName: 'x' }).role);
  });
});

describe('the sign-up request', () => {
  const base = { name: ' Fern ', email: ' fern@x.co ', password: 'password1' };

  it('sends a family group name and no role for a family sign-up', () => {
    const body = buildSignUpBody({ ...base, family: { groupName: ' The Hendersons ' } }, 'America/St_Johns');
    assert.deepEqual(body, {
      name: 'Fern',
      email: 'fern@x.co',
      password: 'password1',
      accountType: 'family',
      familyName: 'The Hendersons',
      timezone: 'America/St_Johns',
    });
    assert.equal('role' in body, false);
  });

  it('is unchanged for patient and caregiver sign-ups', () => {
    assert.deepEqual(buildSignUpBody({ ...base, role: 'caregiver' }, undefined), {
      name: 'Fern',
      email: 'fern@x.co',
      password: 'password1',
      role: 'caregiver',
    });
    assert.deepEqual(buildSignUpBody(base, undefined), { name: 'Fern', email: 'fern@x.co', password: 'password1' });
  });
});

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function setup(role: string) {
  const seen: { path: string; body: Record<string, unknown> | undefined }[] = [];
  const tokens = new TokenStore(new MemorySessionStorage());
  const fakeFetch = (async (input: string, init: RequestInit = {}) => {
    const path = String(input).replace('https://api.test', '');
    seen.push({ path, body: typeof init.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : undefined });
    if (path === '/auth/sign-up') {
      return json(200, {
        accessToken: 'a-1',
        refreshToken: 'r-1',
        user: { id: 'u-1', email: 'fern@x.co', name: 'Fern', role },
      });
    }
    return new Response(null, { status: 204 });
  }) as unknown as typeof fetch;
  const api = new ApiClient({ baseUrl: 'https://api.test', tokens, fetch: fakeFetch });
  const heard: unknown[] = [];
  const service = new HttpAuthService(api, () => undefined);
  service.onAuthChange((user) => heard.push(user));
  return { service, tokens, seen, heard };
}

describe('HttpAuthService family sign-up', () => {
  const input = { name: 'Fern', email: 'fern@x.co', password: 'password1', family: { groupName: 'The Hendersons' } };

  it('reports the group as created, signs nobody in and keeps no tokens', async () => {
    const { service, tokens, seen, heard } = setup('supervisor');
    const result = await service.signUp(input);
    assert.deepEqual(result, { user: null, needsEmailConfirmation: false, familyCreated: true });
    assert.equal(await tokens.get(), null);
    assert.deepEqual(heard, []);
    assert.deepEqual(seen[0], {
      path: '/auth/sign-up',
      body: { name: 'Fern', email: 'fern@x.co', password: 'password1', accountType: 'family', familyName: 'The Hendersons' },
    });
    assert.ok(seen.some((s) => s.path === '/auth/sign-out'), 'the supervisor session is ended on the server');
  });

  it('carries on as a normal sign-up if the backend gives a role the app can use', async () => {
    const { service, heard } = setup('pending');
    const result = await service.signUp(input);
    assert.equal(result.familyCreated, undefined);
    assert.equal(result.user?.role, 'pending');
    assert.equal(heard.length, 1);
  });

  it('still refuses an account with a role it does not know', async () => {
    const { service } = setup('wizard');
    await assert.rejects(service.signUp(input), (e: unknown) => e instanceof AuthError && e.code === 'profile_unavailable');
  });

  it('a patient sign-up that comes back as staff is still refused, not reported as a family group', async () => {
    const { service } = setup('supervisor');
    await assert.rejects(
      service.signUp({ name: 'Fern', email: 'fern@x.co', password: 'password1', role: 'patient' }),
      (e: unknown) => e instanceof AuthError && e.code === 'staff_account',
    );
  });
});

describe('DemoAuthService family sign-up', () => {
  const input = { name: 'Fern', email: 'fern@x.co', password: 'password1', family: { groupName: 'The Hendersons' } };

  it('creates the group without signing anyone in', async () => {
    const service = new DemoAuthService(0);
    const result = await service.signUp(input);
    assert.deepEqual(result, { user: null, needsEmailConfirmation: false, familyCreated: true });
    assert.equal(await service.getCurrentUser(), null);
  });

  it('takes the email, and sends the supervisor to the admin page on sign-in', async () => {
    const service = new DemoAuthService(0);
    await service.signUp(input);
    await assert.rejects(service.signUp(input), (e: unknown) => e instanceof AuthError && e.code === 'email_taken');
    await assert.rejects(
      service.signIn('FERN@x.co', 'password1'),
      (e: unknown) => e instanceof AuthError && e.code === 'staff_account',
    );
    await assert.rejects(
      service.signUp({ name: 'Other', email: 'patient@demo.test', password: DEMO_PASSWORD, family: { groupName: 'X' } }),
      (e: unknown) => e instanceof AuthError && e.code === 'email_taken',
    );
  });
});
