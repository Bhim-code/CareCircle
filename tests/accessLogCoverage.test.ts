import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { KNOWN_ACTIONS, describeAction } from '../src/application/accessLog';

const BACKEND = join(__dirname, '..', 'backend', 'app');

function pythonFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return pythonFiles(path);
    return name.endsWith('.py') ? [path] : [];
  });
}

/** Every access-log action the backend can write, read from its source code. */
function backendActions(): Set<string> {
  const found = new Set<string>();
  for (const file of pythonFiles(BACKEND)) {
    const code = readFileSync(file, 'utf8');
    // log_access(db, viewer, patient, "action", ...)
    for (const m of code.matchAll(/log_access\(\s*db,\s*[\w.]+,\s*[\w.]+,\s*"([a-z_.-]+)"/g)) found.add(m[1]);
    // _patient(db, patient_id, me, "action") in the admin routes
    for (const m of code.matchAll(/_patient\(\s*db,\s*[\w.]+,\s*me,\s*"([a-z_.-]+)"/g)) found.add(m[1]);
    // _patient(db, patient_id, me, f"export.{report}") with report: Literal["a", "b"]
    if (/me,\s*f"export\.\{report\}"/.test(code)) {
      const literal = code.match(/report:\s*Literal\[([^\]]+)\]/);
      for (const r of literal?.[1].matchAll(/"([a-z_-]+)"/g) ?? []) found.add(`export.${r[1]}`);
    }
  }
  return found;
}

describe('access log wording', () => {
  const actions = backendActions();

  it('finds the backend actions', () => {
    assert.ok(actions.size >= 30, `only found ${actions.size}`);
    assert.ok(actions.has('export.medication'));
  });

  it('has plain words for every action the backend writes', () => {
    const missing = [...actions].filter((action) => !KNOWN_ACTIONS.includes(action));
    assert.deepEqual(missing, [], `no wording for: ${missing.join(', ')}`);
  });

  it('describes a refused staff action without the code', () => {
    assert.equal(describeAction('denied:people.view'), 'Was not allowed to do something');
  });

  it('describes downloads and corrections', () => {
    assert.equal(describeAction('export.medication'), 'Downloaded your medication record');
    assert.equal(describeAction('shiftnotes.correct'), 'Corrected a shift note');
    assert.equal(describeAction('links.add'), 'Linked a caregiver to you');
  });
});
