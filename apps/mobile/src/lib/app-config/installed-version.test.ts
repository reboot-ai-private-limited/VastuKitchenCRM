import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

test('reports the installed version and tolerates missing ExpoApplication', () => {
  const compiled = ts.transpileModule(
    readFileSync(join(__dirname, 'installed-version.ts'), 'utf8'),
    {
      compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true },
    },
  ).outputText;
  function version(native: string | null, executionEnvironment = 'standalone') {
    const exports: { APP_VERSION?: string } = {};
    runInNewContext(compiled, {
      exports,
      require: (name: string) =>
        name === 'expo'
          ? {
              requireOptionalNativeModule: () =>
                native ? { nativeApplicationVersion: native } : null,
            }
          : { executionEnvironment, expoConfig: { version: '0.1.0' } },
    });
    return exports.APP_VERSION;
  }
  assert.equal(version('0.1.6'), '0.1.6');
  assert.equal(version(null), '0.1.0');
  assert.equal(version('58.0.0', 'storeClient'), '0.1.0');
});
