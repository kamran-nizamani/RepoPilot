import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isScannableSourcePath } from '../app/api/security/source-paths.ts';

test('accepts source extensions at root or in nested paths, regardless of case', () => {
  for (const path of [
    'main.ts', 'src/main.ts', 'src/deep/file.py', 'app/page.TSX',
    'config/app.yml', 'settings.toml', 'schema.SQL',
  ]) {
    assert.equal(isScannableSourcePath(path), true, path);
  }
});

test('rejects generated and dependency directories at any depth', () => {
  for (const dir of ['node_modules', '.git', '.next', 'dist', 'build', 'coverage', 'vendor']) {
    for (const prefix of ['', 'packages/web/']) {
      const path = prefix + dir + '/index.ts';
      assert.equal(isScannableSourcePath(path), false, path);
    }
  }
});

test('directory patterns are literal, not wildcard or substring matches', () => {
  for (const path of [
    'src/xgit/file.ts', 'src/xnext/file.js', 'src/distributed/file.ts',
    'build-tools/compile.js', 'vendorized/module.py',
  ]) {
    assert.equal(isScannableSourcePath(path), true, path);
  }
});

test('requires a supported extension at the end of the file name', () => {
  for (const path of [
    'README.md', 'image.png', 'fileXts', 'src/file.ts.bak', 'src/ts',
  ]) {
    assert.equal(isScannableSourcePath(path), false, path);
  }
});
