import { generateEndpoints } from '@rtk-query/codegen-openapi';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const schemaFile = resolve(__dirname, 'fixtures/query-method.json');

async function generate() {
  return generateEndpoints({
    apiFile: './fixtures/emptyApi.ts',
    schemaFile,
  });
}

function requests(source: string) {
  let endpoints: Record<string, { query: (arg: unknown) => Record<string, unknown> }> = {};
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

describe('http query method', () => {
  it('generates an endpoint for the query method of a path item', async () => {
    expect(await generate()).toContain('searchPets:');
  });

  it('sends the request with the QUERY method and its body', async () => {
    const query = requests(await generate()).searchPets.query;

    expect(query({ body: { name: 'rex' } })).toEqual({
      url: '/search',
      method: 'QUERY',
      body: { name: 'rex' },
    });
  });

  it('treats QUERY as a query, not a mutation', async () => {
    expect(await generate()).toContain('searchPets: build.query');
  });
});
