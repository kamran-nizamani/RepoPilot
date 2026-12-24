// GitHub tree paths use forward slash separators.
const ignored=/(^|\/)(node_modules|\.git|\.next|dist|build|coverage|vendor)(\/|$)/;
const allowed=/\.(ts|tsx|js|jsx|py|java|go|rs|php|rb|json|yml|yaml|env|ini|cfg|toml|sql)$/i;
export function isScannableSourcePath(path: string): boolean {
  return !ignored.test(path) && allowed.test(path);
}
