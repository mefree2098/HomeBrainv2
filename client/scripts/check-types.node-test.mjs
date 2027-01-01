import assert from 'node:assert/strict';
import test from 'node:test';
import ts from 'typescript';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

test('the production typecheck rejects a strict null error in either project', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'homebrain-type-gate-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const client = fileURLToPath(new URL('../', import.meta.url));
  const { scripts } = JSON.parse(fs.readFileSync(path.join(client, 'package.json'), 'utf8'));
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ scripts: { typecheck: scripts.typecheck } }));
  const check = () => spawnSync('npm', ['run', '--silent', 'typecheck'], {
    cwd: root, encoding: 'utf8',
    env: { ...process.env, PATH: path.join(client, 'node_modules', '.bin') + path.delimiter + process.env.PATH },
  });
  const projects = ['app', 'node'];
  for (const name of projects) {
    const { config, error } = ts.readConfigFile(path.join(client, 'tsconfig.' + name + '.json'), ts.sys.readFile);
    assert.equal(error, undefined);
    assert.equal(config.compilerOptions.strict, true);
    fs.writeFileSync(path.join(root, 'tsconfig.' + name + '.json'), JSON.stringify({
      compilerOptions: { ...config.compilerOptions, types: [] }, files: [name + '.ts'],
    }));
    fs.writeFileSync(path.join(root, name + '.ts'), 'export const value: number = 1;');
  }
  const valid = check();
  assert.equal(valid.status, 0, valid.stderr + valid.stdout);
  for (const name of projects) {
    const source = path.join(root, name + '.ts');
    fs.writeFileSync(source, 'export const value: number = null;');
    const invalid = check();
    assert.notEqual(invalid.status, 0);
    assert.ok(invalid.stdout.includes(name + '.ts(') && invalid.stdout.includes('TS2322'), invalid.stdout + invalid.stderr);
    fs.writeFileSync(source, 'export const value: number = 1;');
  }
});
