import { runInNewContext } from 'node:vm';
import ts from 'typescript';

export function requests(source: string) {
  let endpoints: Record<string, { query: (arg?: unknown) => Record<string, unknown> }> = {};
  const api = {
    injectEndpoints(options: { endpoints: (builder: unknown) => typeof endpoints }) {
      endpoints = options.endpoints({ query: (definition: unknown) => definition });
      return {};
    },
  };
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } });
  runInNewContext(compiled.outputText, { exports: {}, require: () => ({ api }) });
  return endpoints;
}
