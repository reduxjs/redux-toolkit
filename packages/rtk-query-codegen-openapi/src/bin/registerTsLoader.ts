export type TsLoader = 'esbuild-runner' | 'ts-node' | 'tsx' | 'native';

function findLoader(requires: NodeJS.Require[], ids: string[]): NodeJS.Require | undefined {
  for (const candidate of requires) {
    try {
      for (const id of ids) candidate.resolve(id);
      return candidate;
    } catch {}
  }
  return undefined;
}

/**
 * Registers the first TypeScript loader that can be resolved from one of `requires`,
 * so that `require()` can load `.ts` config files. Returns the loader that was used,
 * or `'native'` when no external loader is installed but the current Node.js version
 * supports native type stripping.
 */
export function registerTsLoader(requires: NodeJS.Require[]): TsLoader | undefined {
  try {
    const esbuildRequire = findLoader(requires, ['esbuild', 'esbuild-runner']);
    if (esbuildRequire) {
      esbuildRequire('esbuild-runner/register');
      return 'esbuild-runner';
    }
  } catch {}

  try {
    const tsNodeRequire = findLoader(requires, ['typescript', 'ts-node']);
    if (tsNodeRequire) {
      (tsNodeRequire('ts-node') as typeof import('ts-node')).register({
        transpileOnly: true,
        compilerOptions: {
          target: 'es6',
          module: 'commonjs',
        },
      });
      return 'ts-node';
    }
  } catch {}

  try {
    const tsxRequire = findLoader(requires, ['tsx/cjs/api']);
    if (tsxRequire) {
      (tsxRequire('tsx/cjs/api') as typeof import('tsx/cjs/api')).register();
      return 'tsx';
    }
  } catch {}

  // Node >= 22.18 (and 23.6+) strips types natively by default; older Nodes
  // expose 'strip'/'transform' when the corresponding --experimental flags
  // are passed. `require()` of a `.ts` config then needs no external loader:
  // erasable syntax only in 'strip' mode, full syntax in 'transform' mode.
  const nativeTypescript = process.features.typescript;
  if (nativeTypescript === 'strip' || nativeTypescript === 'transform') {
    return 'native';
  }

  return undefined;
}
