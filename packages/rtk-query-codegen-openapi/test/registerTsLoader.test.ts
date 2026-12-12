import { createRequire } from 'node:module';
import path from 'node:path';
import { registerTsLoader } from '../src/bin/registerTsLoader';

const realRequire = createRequire(__filename);

function requireWithout(...hidden: string[]): NodeJS.Require {
  const isHidden = (id: string) => hidden.some((name) => id === name || id.startsWith(`${name}/`));
  const fakeRequire = ((id: string) => {
    if (isHidden(id)) throw new Error(`Cannot find module '${id}'`);
    return realRequire(id);
  }) as NodeJS.Require;
  fakeRequire.resolve = ((id: string) => {
    if (isHidden(id)) throw new Error(`Cannot find module '${id}'`);
    return realRequire.resolve(id);
  }) as NodeJS.RequireResolve;
  return fakeRequire;
}

function stubNativeTypeStripping(value: 'strip' | 'transform' | false) {
  const original = Object.getOwnPropertyDescriptor(process.features, 'typescript');
  Object.defineProperty(process.features, 'typescript', {
    configurable: true,
    enumerable: true,
    value,
  });
  return () => {
    if (original) {
      Object.defineProperty(process.features, 'typescript', original);
    } else {
      Reflect.deleteProperty(process.features, 'typescript');
    }
  };
}

describe('registerTsLoader', () => {
  test('falls back to tsx when esbuild-runner and ts-node are not installed', () => {
    expect(registerTsLoader([requireWithout('esbuild-runner', 'ts-node')])).toBe('tsx');

    const config = realRequire(path.resolve(__dirname, 'fixtures/tsLoaderConfig.ts'));

    expect(config.default).toEqual({
      schemaFile: './petstore.yaml',
      apiFile: './emptyApi.ts',
      outputFile: '../tmp/example.ts',
    });
  });

  test('returns undefined when no loader is installed', () => {
    const restore = stubNativeTypeStripping(false);
    try {
      expect(registerTsLoader([requireWithout('esbuild-runner', 'ts-node', 'tsx')])).toBeUndefined();
    } finally {
      restore();
    }
  });

  test('falls back to Node native type stripping when no external loader is installed', () => {
    const restore = stubNativeTypeStripping('strip');
    try {
      expect(registerTsLoader([requireWithout('esbuild-runner', 'ts-node', 'tsx')])).toBe('native');
    } finally {
      restore();
    }
  });
});
