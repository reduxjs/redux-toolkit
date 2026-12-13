import { generateEndpoints, parseConfig } from '@rtk-query/codegen-openapi';
import fs from 'node:fs/promises';
import path, { resolve } from 'node:path';
import { rimraf } from 'rimraf';
import ts from 'typescript';
import { isDir, removeTempDir } from './cli.test';

const tmpDir = path.resolve(__dirname, 'tmp');

beforeAll(async () => {
  if (!(await isDir(tmpDir))) {
    await fs.mkdir(tmpDir, { recursive: true });
  }
  return removeTempDir;
});

afterEach(async () => {
  await rimraf(`${tmpDir}/*.ts`, { glob: true });
});

test('calling without `outputFile` returns the generated api', async () => {
  const api = await generateEndpoints({
    unionUndefined: true,
    apiFile: './fixtures/emptyApi.ts',
    schemaFile: resolve(__dirname, 'fixtures/petstore.json'),
  });
  expect(api).toMatchSnapshot();
});

test('should include default response type in request when includeDefault is set to true', async () => {
  const api = await generateEndpoints({
    apiFile: './fixtures/emptyApi.ts',
    schemaFile: resolve(__dirname, 'fixtures/petstore.json'),
    includeDefault: true,
  });
  // eslint-disable-next-line no-template-curly-in-string
  expect(api).toMatch(/export type CreateUserApiResponse =[\s\S/*]+status default successful operation[\s/*]+User;/);
});

test('endpoint filtering', async () => {
  const api = await generateEndpoints({
    unionUndefined: true,
    apiFile: './fixtures/emptyApi.ts',
    schemaFile: resolve(__dirname, 'fixtures/petstore.json'),
    filterEndpoints: ['loginUser', /Order/],
  });
  expect(api).toMatchSnapshot('should only have endpoints loginUser, placeOrder, getOrderById, deleteOrder');
});

test('endpoint filtering by function', async () => {
  const api = await generateEndpoints({
    unionUndefined: true,
    apiFile: './fixtures/emptyApi.ts',
    schemaFile: resolve(__dirname, 'fixtures/petstore.json'),
    filterEndpoints: (name, endpoint) => name.match(/order/i) !== null && endpoint.verb === 'get',
  });
  expect(api).toMatch(/getOrderById:/);
  expect(api).not.toMatch(/placeOrder:/);
  expect(api).not.toMatch(/loginUser:/);
});

test('negated endpoint filtering', async () => {
  const api = await generateEndpoints({
    unionUndefined: true,
    apiFile: './fixtures/emptyApi.ts',
    schemaFile: resolve(__dirname, 'fixtures/petstore.json'),
    filterEndpoints: (name) => !/user/i.test(name),
  });
  expect(api).not.toMatch(/loginUser:/);
});

describe('endpoint overrides', () => {
  it('overrides endpoint type', async () => {
    const api = await generateEndpoints({
      unionUndefined: true,
      apiFile: './fixtures/emptyApi.ts',
      schemaFile: resolve(__dirname, 'fixtures/petstore.json'),
      filterEndpoints: 'loginUser',
      endpointOverrides: [
        {
          pattern: 'loginUser',
          type: 'mutation',
        },
      ],
    });
    expect(api).not.toMatch(/loginUser: build.query/);
    expect(api).toMatch(/loginUser: build.mutation/);
    expect(api).toMatchSnapshot('loginUser should be a mutation');
  });

  it('should override parameters by string', async () => {
    const api = await generateEndpoints({
      unionUndefined: true,
      apiFile: './fixtures/emptyApi.ts',
      schemaFile: resolve(__dirname, 'fixtures/petstore.json'),
      endpointOverrides: [
        {
          pattern: /.*/,
          parameterFilter: 'status',
        },
      ],
    });
    expect(api).not.toMatch(/params: {\n.*queryArg\.\w+\b(?<!\bstatus)/);
    expect(api).toMatchSnapshot('should only have the "status" parameter from the endpoints');
  });

  it('should override parameters by regex', async () => {
    const api = await generateEndpoints({
      unionUndefined: true,
      apiFile: './fixtures/emptyApi.ts',
      schemaFile: resolve(__dirname, 'fixtures/petstore.json'),
      endpointOverrides: [
        {
          pattern: /.*/,
          parameterFilter: /e/,
        },
      ],
    });
    expect(api).not.toMatch(/params: {\n.*queryArg\.[^\We]*\W/);
    expect(api).toMatch(/params: {\n.*queryArg\.[\we]*\W/);
    expect(api).toMatchSnapshot('should only have the parameters with an "e"');
  });

  it('should filter by array of parameter strings / regex', async () => {
    const api = await generateEndpoints({
      unionUndefined: true,
      apiFile: './fixtures/emptyApi.ts',
      schemaFile: resolve(__dirname, 'fixtures/petstore.json'),
      endpointOverrides: [
        {
          pattern: /.*/,
          parameterFilter: [/e/, /f/],
        },
      ],
    });
    expect(api).not.toMatch(/params: {\n.*queryArg\.[^\Wef]*\W/);
    expect(api).toMatch(/params: {\n.*queryArg\.[\wef]*\W/);
    expect(api).toMatchSnapshot('should only have the parameters with an "e" or "f"');
  });

  it('should filter by function', async () => {
    const api = await generateEndpoints({
      unionUndefined: true,
      apiFile: './fixtures/emptyApi.ts',
      schemaFile: resolve(__dirname, 'fixtures/petstore.json'),
      endpointOverrides: [
        {
          pattern: /.*/,
          parameterFilter: (_, param) => !(param.in === 'header'),
        },
      ],
    });
    expect(api).not.toMatch(/headers: {/);
    expect(api).toMatchSnapshot('should remove any parameters from the header');
  });

  it('should apply first matching filter only', async () => {
    const api = await generateEndpoints({
      unionUndefined: true,
      apiFile: './fixtures/emptyApi.ts',
      schemaFile: resolve(__dirname, 'fixtures/petstore.json'),
      endpointOverrides: [
        { pattern: 'findPetsByStatus', parameterFilter: () => true },
        {
          pattern: /.*/,
          parameterFilter: () => false,
        },
      ],
    });

    const paramsMatches = (api?.match(/params:/) || []).length;
    expect(paramsMatches).toBe(1);
    expect(api).not.toMatch(/headers: {/);
    expect(api).toMatchSnapshot('should remove all parameters except for findPetsByStatus');
  });

  it('should override generated tags', async () => {
    const api = await generateEndpoints({
      unionUndefined: true,
      tag: true,
      apiFile: './fixtures/emptyApi.ts',
      schemaFile: resolve(__dirname, 'fixtures/petstore.json'),
      filterEndpoints: ['getPetById', 'deletePet'],
      endpointOverrides: [
        {
          pattern: 'getPetById',
          providesTags: ['CustomQueryTag'],
        },
        {
          pattern: 'deletePet',
          invalidatesTags: [],
        },
      ],
    });

    expect(api).toMatch(/getPetById: build\.query[\s\S]*providesTags: \["CustomQueryTag"\]/);
    expect(api).not.toMatch(/getPetById: build\.query[\s\S]*providesTags: \["pet"\]/);
    expect(api).toMatch(/deletePet: build\.mutation[\s\S]*invalidatesTags: \[\]/);
    expect(api).not.toMatch(/deletePet: build\.mutation[\s\S]*invalidatesTags: \["pet"\]/);
  });

  it('should allow tag overrides when tag generation is disabled', async () => {
    const api = await generateEndpoints({
      unionUndefined: true,
      apiFile: './fixtures/emptyApi.ts',
      schemaFile: resolve(__dirname, 'fixtures/petstore.json'),
      filterEndpoints: ['getPetById', 'deletePet'],
      endpointOverrides: [
        {
          pattern: 'getPetById',
          providesTags: ['ManualProvides'],
        },
        {
          pattern: 'deletePet',
          invalidatesTags: ['ManualInvalidates'],
        },
      ],
    });

    expect(api).toMatch(/getPetById: build\.query[\s\S]*providesTags: \["ManualProvides"\]/);
    expect(api).toMatch(/deletePet: build\.mutation[\s\S]*invalidatesTags: \["ManualInvalidates"\]/);
    expect(api).not.toMatch(/providesTags: \[\]/);
    expect(api).not.toMatch(/invalidatesTags: \[\]/);
  });

  it('allows overriding tags regardless of inferred endpoint type', async () => {
    const api = await generateEndpoints({
      unionUndefined: true,
      apiFile: './fixtures/emptyApi.ts',
      schemaFile: resolve(__dirname, 'fixtures/petstore.json'),
      filterEndpoints: 'loginUser',
      endpointOverrides: [
        {
          pattern: 'loginUser',
          type: 'mutation',
          providesTags: ['LoginStatus'],
        },
      ],
    });

    expect(api).toMatch(/loginUser: build\.mutation/);
    expect(api).toMatch(/providesTags: \["LoginStatus"\]/);
    expect(api).not.toMatch(/invalidatesTags:/);
  });

  it('allows overriding both providesTags and invalidatesTags simultaneously', async () => {
    const api = await generateEndpoints({
      unionUndefined: true,
      tag: true,
      apiFile: './fixtures/emptyApi.ts',
      schemaFile: resolve(__dirname, 'fixtures/petstore.json'),
      filterEndpoints: 'findPetsByStatus',
      endpointOverrides: [
        {
          pattern: 'findPetsByStatus',
          providesTags: ['CustomProvide'],
          invalidatesTags: ['CustomInvalidate'],
        },
      ],
    });

    expect(api).toMatch(/findPetsByStatus: build\.query/);
    expect(api).toMatch(/providesTags: \["CustomProvide"\]/);
    expect(api).toMatch(/invalidatesTags: \["CustomInvalidate"\]/);
    expect(api).not.toMatch(/providesTags: \["pet"\]/);
    expect(api).not.toMatch(/invalidatesTags: \["pet"\]/);
  });

  it('does not add override tags to addTagTypes when tag generation is disabled', async () => {
    const api = await generateEndpoints({
      unionUndefined: true,
      apiFile: './fixtures/emptyApi.ts',
      schemaFile: resolve(__dirname, 'fixtures/petstore.json'),
      filterEndpoints: 'getPetById',
      endpointOverrides: [
        {
          pattern: 'getPetById',
          providesTags: ['CustomTag'],
        },
      ],
    });

    // The providesTags override should be present in the generated code
    expect(api).toMatch(/providesTags: \["CustomTag"\]/);
    // But addTagTypes should not be generated when tag: false (default)
    expect(api).not.toContain('addTagTypes');
  });
});

describe('option encodePathParams', () => {
  const config = {
    apiFile: './fixtures/emptyApi.ts',
    schemaFile: resolve(__dirname, 'fixtures/petstore.json'),
    encodePathParams: true,
  };

  it('should encode path parameters', async () => {
    const api = await generateEndpoints({
      ...config,
      filterEndpoints: ['getOrderById'],
    });
    // eslint-disable-next-line no-template-curly-in-string
    expect(api).toContain('`/store/order/${encodeURIComponent(String(queryArg.orderId))}`');
  });

  it('should not encode query parameters', async () => {
    const api = await generateEndpoints({
      ...config,
      filterEndpoints: ['findPetsByStatus'],
    });
    expect(api).toContain('status: queryArg.status');
  });

  it('should not encode body parameters', async () => {
    const api = await generateEndpoints({
      ...config,
      filterEndpoints: ['addPet'],
    });
    expect(api).toContain('body: queryArg.pet');
    expect(api).not.toContain('body: encodeURIComponent(String(queryArg.pet))');
  });

  it('should work correctly with flattenArg option', async () => {
    const api = await generateEndpoints({
      ...config,
      flattenArg: true,
      filterEndpoints: ['getOrderById'],
    });
    // eslint-disable-next-line no-template-curly-in-string
    expect(api).toContain('`/store/order/${encodeURIComponent(String(queryArg))}`');
  });

  it('should not encode path parameters when encodePathParams is false', async () => {
    const api = await generateEndpoints({
      ...config,
      encodePathParams: false,
      filterEndpoints: ['findPetsByStatus', 'getOrderById'],
    });
    // eslint-disable-next-line no-template-curly-in-string
    expect(api).toContain('`/store/order/${queryArg.orderId}`');
  });
});

describe('option encodeQueryParams', () => {
  const config = {
    apiFile: './fixtures/emptyApi.ts',
    schemaFile: resolve(__dirname, 'fixtures/petstore.json'),
    encodeQueryParams: true,
  };

  it('should conditionally encode query parameters', async () => {
    const api = await generateEndpoints({
      ...config,
      filterEndpoints: ['findPetsByStatus'],
    });

    expect(api).toMatch(
      /params:\s*{\s*\n\s*status:\s*queryArg\.status\s*!=\s*null\s*\?\s*encodeURIComponent\(\s*String\(queryArg\.status\)\s*\)\s*:\s*undefined\s*,?\s*\n\s*}/s
    );
  });

  it('should not encode path parameters', async () => {
    const api = await generateEndpoints({
      ...config,
      filterEndpoints: ['getOrderById'],
    });
    // eslint-disable-next-line no-template-curly-in-string
    expect(api).toContain('`/store/order/${queryArg.orderId}`');
  });

  it('should not encode body parameters', async () => {
    const api = await generateEndpoints({
      ...config,
      filterEndpoints: ['addPet'],
    });
    expect(api).toContain('body: queryArg.pet');
    expect(api).not.toContain('body: encodeURIComponent(String(queryArg.pet))');
  });

  it('should not encode query parameters when encodeQueryParams is false', async () => {
    const api = await generateEndpoints({
      ...config,
      encodeQueryParams: false,
      filterEndpoints: ['findPetsByStatus', 'getOrderById'],
    });
    expect(api).toContain('status: queryArg.status');
  });
});

describe('option flattenArg', () => {
  const config = {
    apiFile: './fixtures/emptyApi.ts',
    schemaFile: resolve(__dirname, 'fixtures/petstore.json'),
    flattenArg: true,
  };

  it('should apply a queryArg directly in the path', async () => {
    const api = await generateEndpoints({
      ...config,
      filterEndpoints: ['getOrderById'],
    });
    // eslint-disable-next-line no-template-curly-in-string
    expect(api).toContain('`/store/order/${queryArg}`');
    expect(api).toMatch(/export type GetOrderByIdApiArg =[\s/*]+ID of order that needs to be fetched[\s/*]+number;/);
  });

  it('should apply a queryArg directly in the params', async () => {
    const api = await generateEndpoints({
      ...config,
      filterEndpoints: ['findPetsByStatus'],
    });
    expect(api).toContain('status: queryArg');
    expect(api).not.toContain('export type FindPetsByStatusApiArg = {');
  });

  it('should use the queryArg as the entire body', async () => {
    const api = await generateEndpoints({
      ...config,
      filterEndpoints: ['addPet'],
    });
    expect(api).toMatch(/body: queryArg[^.]/);
  });

  it('should not change anything if there are 2+ arguments.', async () => {
    const api = await generateEndpoints({
      ...config,
      filterEndpoints: ['uploadFile'],
    });
    expect(api).toContain('queryArg.body');
  });

  it('should flatten an optional arg as an optional type', async () => {
    const api = await generateEndpoints({
      ...config,
      filterEndpoints: 'findPetsByTags',
    });
    expect(api).toMatch(/\| undefined/);
  });

  it('should not flatten a non-optional arg with a superfluous union', async () => {
    const api = await generateEndpoints({
      ...config,
      filterEndpoints: 'getPetById',
    });
    expect(api).not.toMatch(/^\s*\|/);
  });
});

test('hooks generation', async () => {
  const api = await generateEndpoints({
    unionUndefined: true,
    apiFile: './fixtures/emptyApi.ts',
    schemaFile: resolve(__dirname, 'fixtures/petstore.json'),
    filterEndpoints: ['getPetById', 'addPet'],
    hooks: true,
  });
  expect(api).toContain('useGetPetByIdQuery');
  expect(api).toContain('useAddPetMutation');
  expect(api).toMatchSnapshot(
    'should generate an `useGetPetByIdQuery` query hook and an `useAddPetMutation` mutation hook'
  );
});

test('hooks generation with operationNameSuffix', async () => {
  const api = await generateEndpoints({
    unionUndefined: true,
    apiFile: './fixtures/emptyApi.ts',
    schemaFile: resolve(__dirname, 'fixtures/petstore.json'),
    filterEndpoints: ['getPetById', 'addPet'],
    hooks: true,
    operationNameSuffix: 'MySuffix',
  });
  expect(api).toContain('useGetPetByIdMySuffixQuery');
  expect(api).toContain('useAddPetMySuffixMutation');
  expect(api).toMatchSnapshot(
    'should generate an `useGetPetByIdMySuffixQuery` query hook and an `useAddPetMySuffixMutation` mutation hook'
  );
});

it('supports granular hooks generation that includes all query types', async () => {
  const api = await generateEndpoints({
    apiFile: './fixtures/emptyApi.ts',
    schemaFile: resolve(__dirname, 'fixtures/petstore.json'),
    filterEndpoints: ['getPetById', 'addPet'],
    hooks: {
      queries: true,
      lazyQueries: true,
      mutations: true,
    },
  });
  expect(api).toContain('useGetPetByIdQuery');
  expect(api).toContain('useLazyGetPetByIdQuery');
  expect(api).toContain('useAddPetMutation');
  expect(api).toMatchSnapshot();
});

it('supports granular hooks generation with only queries', async () => {
  const api = await generateEndpoints({
    apiFile: './fixtures/emptyApi.ts',
    schemaFile: resolve(__dirname, 'fixtures/petstore.json'),
    filterEndpoints: ['getPetById', 'addPet'],
    hooks: {
      queries: true,
      lazyQueries: false,
      mutations: false,
    },
  });
  expect(api).toContain('useGetPetByIdQuery');
  expect(api).not.toContain('useLazyGetPetByIdQuery');
  expect(api).not.toContain('useAddPetMutation');
  expect(api).toMatchSnapshot();
});

it('supports granular hooks generation with only lazy queries', async () => {
  const api = await generateEndpoints({
    apiFile: './fixtures/emptyApi.ts',
    schemaFile: resolve(__dirname, 'fixtures/petstore.json'),
    filterEndpoints: ['getPetById', 'addPet'],
    hooks: {
      queries: false,
      lazyQueries: true,
      mutations: false,
    },
  });
  expect(api).not.toContain('useGetPetByIdQuery');
  expect(api).toContain('useLazyGetPetByIdQuery');
  expect(api).not.toContain('useAddPetMutation');
  expect(api).toMatchSnapshot();
});

it('supports granular hooks generation with only mutations', async () => {
  const api = await generateEndpoints({
    apiFile: './fixtures/emptyApi.ts',
    schemaFile: resolve(__dirname, 'fixtures/petstore.json'),
    filterEndpoints: ['getPetById', 'addPet'],
    hooks: {
      queries: false,
      lazyQueries: false,
      mutations: true,
    },
  });
  expect(api).not.toContain('useGetPetByIdQuery');
  expect(api).not.toContain('useLazyGetPetByIdQuery');
  expect(api).toContain('useAddPetMutation');
  expect(api).toMatchSnapshot();
});

it('falls back to the `title` parameter for the body parameter name when no other name is available', async () => {
  const api = await generateEndpoints({
    apiFile: 'fixtures/emptyApi.ts',
    schemaFile: resolve(__dirname, 'fixtures/title-as-param-name.json'),
  });
  expect(api).not.toContain('queryArg.body');
  expect(api).toContain('queryArg.exportedEntityIds');
  expect(api).toContain('queryArg.rawData');
  expect(api).toMatchSnapshot();
});

test('descriptions containing `*/` do not close the generated comments early', async () => {
  const api = await generateEndpoints({
    apiFile: './fixtures/emptyApi.ts',
    schemaFile: resolve(__dirname, 'fixtures/comment-terminator.json'),
  });
  expect(api).toContain(String.raw`/** status 200 The stored file, any type (*\/*) */`);
  expect(api).toContain(String.raw`/** Media range, defaults to *\/* */`);
  expect(api).toContain(String.raw`/** File contents, *\/* or text/* with *\/* fallback */`);
});

test('non-string descriptions are still written to the generated comments', async () => {
  const api = await generateEndpoints({
    apiFile: './fixtures/emptyApi.ts',
    schemaFile: resolve(__dirname, 'fixtures/numeric-description.json'),
  });
  expect(api).toContain('/** status 200 200 */');
  expect(api).toContain('/** 404 */');
});

test('hooks generation uses overrides', async () => {
  const api = await generateEndpoints({
    unionUndefined: true,
    apiFile: './fixtures/emptyApi.ts',
    schemaFile: resolve(__dirname, 'fixtures/petstore.json'),
    filterEndpoints: 'loginUser',
    endpointOverrides: [
      {
        pattern: 'loginUser',
        type: 'mutation',
      },
    ],
    hooks: true,
  });
  expect(api).not.toContain('useLoginUserQuery');
  expect(api).toContain('useLoginUserMutation');
  expect(api).toMatchSnapshot('should generate an `useLoginMutation` mutation hook');
});

test('should use brackets in a querystring urls arg, when the arg contains full stops', async () => {
  const api = await generateEndpoints({
    unionUndefined: true,
    apiFile: './fixtures/emptyApi.ts',
    schemaFile: resolve(__dirname, 'fixtures/params.json'),
  });
  // eslint-disable-next-line no-template-curly-in-string
  expect(api).toContain('`/api/v1/list/${queryArg["item.id"]}`');
  expect(api).toMatchSnapshot();
});

test('duplicate parameter names must be prefixed with a path or query prefix', async () => {
  const api = await generateEndpoints({
    unionUndefined: true,
    apiFile: './fixtures/emptyApi.ts',
    schemaFile: resolve(__dirname, 'fixtures/params.json'),
  });
  // eslint-disable-next-line no-template-curly-in-string
  expect(api).toContain('pathSomeName: string');
  expect(api).toContain('querySomeName: string');
  expect(api).toMatchSnapshot();
});

test('operation suffixes are applied', async () => {
  const api = await generateEndpoints({
    unionUndefined: true,
    apiFile: './fixtures/emptyApi.ts',
    schemaFile: resolve(__dirname, 'fixtures/petstore.json'),
    operationNameSuffix: 'V2',
  });

  expect(api).toContain('AddPetV2');
  expect(api).toMatchSnapshot();
});

test('apiImport builds correct `import` statement', async () => {
  const api = await generateEndpoints({
    unionUndefined: true,
    apiFile: './fixtures/emptyApi.ts',
    schemaFile: resolve(__dirname, 'fixtures/params.json'),
    filterEndpoints: [],
    apiImport: 'myApi',
  });
  expect(api).toContain('myApi as api');
});

describe('import paths', () => {
  beforeAll(async () => {
    if (!(await isDir(tmpDir))) {
      await fs.mkdir(tmpDir, { recursive: true });
    }
  });

  afterEach(async () => {
    await rimraf(`${tmpDir}/*.ts`, { glob: true });
  });

  test('should create paths relative to `outFile` when `apiFile` is relative (different folder)', async () => {
    await generateEndpoints({
      unionUndefined: true,
      apiFile: './fixtures/emptyApi.ts',
      outputFile: './test/tmp/out.ts',
      schemaFile: resolve(__dirname, 'fixtures/petstore.json'),
      filterEndpoints: [],
      hooks: true,
      tag: true,
    });
    expect(await fs.readFile('./test/tmp/out.ts', 'utf8')).toContain('import { api } from "../../fixtures/emptyApi";');
  });

  test('should create paths relative to `outFile` when `apiFile` is relative (same folder)', async () => {
    await fs.writeFile('./test/tmp/emptyApi.ts', await fs.readFile('./test/fixtures/emptyApi.ts', 'utf8'));

    await generateEndpoints({
      unionUndefined: true,
      apiFile: './test/tmp/emptyApi.ts',
      outputFile: './test/tmp/out.ts',
      schemaFile: resolve(__dirname, 'fixtures/petstore.json'),
      filterEndpoints: [],
      hooks: true,
      tag: true,
    });
    expect(await fs.readFile('./test/tmp/out.ts', 'utf8')).toContain('import { api } from "./emptyApi";');
  });
});

describe('yaml parsing', () => {
  it('should parse a yaml schema from a URL', async () => {
    const result = await generateEndpoints({
      unionUndefined: true,
      apiFile: './tmp/emptyApi.ts',
      schemaFile: 'https://petstore3.swagger.io/api/v3/openapi.yaml',
      hooks: true,
      tag: true,
    });
    expect(result).toMatchSnapshot();
  });

  it('should be able to use read a yaml file', async () => {
    const result = await generateEndpoints({
      unionUndefined: true,
      apiFile: './tmp/emptyApi.ts',
      schemaFile: `./test/fixtures/petstore.yaml`,
      hooks: true,
      tag: true,
    });
    expect(result).toMatchSnapshot();
  });

  it("should generate params with non quoted keys if they don't contain special characters", async () => {
    const output = await generateEndpoints({
      unionUndefined: true,
      apiFile: './tmp/emptyApi.ts',
      schemaFile: './test/fixtures/fhir.yaml',
      hooks: true,
      tag: true,
    });

    expect(output).toMatchSnapshot();

    expect(output).toContain('foo: queryArg.foo,');
    expect(output).toContain('_foo: queryArg._foo,');
    expect(output).toContain('_bar_bar: queryArg._bar_bar,');
    expect(output).toContain('foo_bar: queryArg.fooBar,');
    expect(output).toContain('namingConflict: queryArg.namingConflict,');
    expect(output).toContain('naming_conflict: queryArg.naming_conflict,');
  });

  it('should generate params with quoted keys if they contain special characters', async () => {
    const output = await generateEndpoints({
      unionUndefined: true,
      apiFile: './tmp/emptyApi.ts',
      schemaFile: './test/fixtures/fhir.yaml',
      hooks: true,
      tag: true,
    });

    expect(output).toContain('"-bar-bar": queryArg["-bar-bar"],');
    expect(output).toContain('"foo:bar-foo.bar/foo": queryArg["foo:bar-foo.bar/foo"],');
  });
});

describe('tests from issues', () => {
  it('issue #2002: should be able to generate proper intersection types', async () => {
    const result = await generateEndpoints({
      apiFile: './tmp/emptyApi.ts',
      schemaFile: './test/fixtures/issue-2002.json',
      hooks: true,
    });
    expect(result).toMatchSnapshot();
  });

  it('issue #3369: discriminated unions should use enum values, not schema names', async () => {
    const result = await generateEndpoints({
      apiFile: './tmp/emptyApi.ts',
      schemaFile: './test/fixtures/issue-3369-discriminator-enum.json',
    });

    // The discriminator value should be 'engineering' and 'standard' (from enum)
    // NOT 'EngineeringAllowance' and 'StandardAllowance' (schema names)
    expect(result).toContain('allowance_type: "engineering"');
    expect(result).toContain('allowance_type: "standard"');

    // Should NOT use schema names as discriminator values
    expect(result).not.toContain('allowance_type: "EngineeringAllowance"');
    expect(result).not.toContain('allowance_type: "StandardAllowance"');

    expect(result).toMatchSnapshot();
  });

  it('issue #4824: an optional request body should generate an optional arg', async () => {
    const result = await generateEndpoints({
      apiFile: './test/fixtures/emptyApi.ts',
      schemaFile: resolve(__dirname, 'fixtures/issue-4824.json'),
    });

    // `deleteFoo` has a request body without `required: true`, so the generated arg must be optional.
    expect(result).toMatch(/export type DeleteFooApiArg = \{\s*body\?:/);

    // `createBar` explicitly sets `required: true`, so its body arg must stay required.
    expect(result).toMatch(/export type CreateBarApiArg = \{\s*body:/);
    expect(result).not.toMatch(/export type CreateBarApiArg = \{\s*body\?:/);
  });

  it('issue #4974: a 2XX response range should be used as the response type', async () => {
    const result = await generateEndpoints({
      apiFile: './test/fixtures/emptyApi.ts',
      schemaFile: resolve(__dirname, 'fixtures/issue-4974.json'),
    });

    expect(result).toMatch(/export type GetFooApiResponse =\s*\/\*\* status 2XX Success \*\/\s*Foo;/);
    expect(result).not.toMatch(/export type GetFooApiResponse =[^;]*Error/);
  });
});

describe('openapi spec', () => {
  it('readOnly / writeOnly are respected', async () => {
    const api = await generateEndpoints({
      unionUndefined: true,
      schemaFile: './test/fixtures/readOnlyWriteOnly.yaml',
      apiFile: './fixtures/emptyApi.ts',
    });
    expect(api).toMatchSnapshot();
  });
});

describe('openapi spec', () => {
  it('readOnly / writeOnly are merged', async () => {
    const api = await generateEndpoints({
      unionUndefined: true,
      schemaFile: './test/fixtures/readOnlyWriteOnly.yaml',
      apiFile: './fixtures/emptyApi.ts',
      mergeReadWriteOnly: true,
    });
    expect(api).toMatchSnapshot();
  });
});

describe('useEnumType option', () => {
  it('generates TypeScript enums when useEnumType is true', async () => {
    const api = await generateEndpoints({
      unionUndefined: true,
      schemaFile: resolve(__dirname, 'fixtures/petstore.json'),
      apiFile: './fixtures/emptyApi.ts',
      useEnumType: true,
      filterEndpoints: ['findPetsByStatus'],
    });

    expect(api).toMatch(/enum\s+\w+/);
  });
});

describe('enumStyle option', () => {
  it('generates union types when enumStyle is "union"', async () => {
    const api = await generateEndpoints({
      unionUndefined: true,
      schemaFile: resolve(__dirname, 'fixtures/petstore.json'),
      apiFile: './fixtures/emptyApi.ts',
      enumStyle: 'union',
      filterEndpoints: ['findPetsByStatus'],
    });

    expect(api).toContain('status?: "available" | "pending" | "sold"');
    expect(api).not.toMatch(/enum\s+\w+/);
    expect(api).not.toContain('as const');
  });

  it('generates TypeScript enums when enumStyle is "enum"', async () => {
    const api = await generateEndpoints({
      unionUndefined: true,
      schemaFile: resolve(__dirname, 'fixtures/petstore.json'),
      apiFile: './fixtures/emptyApi.ts',
      enumStyle: 'enum',
      filterEndpoints: ['findPetsByStatus'],
    });

    expect(api).toMatch(/enum\s+\w+/);
    expect(api).toContain('Available = "available"');
  });

  it('generates const objects with companion types when enumStyle is "as-const"', async () => {
    const api = await generateEndpoints({
      unionUndefined: true,
      schemaFile: resolve(__dirname, 'fixtures/petstore.json'),
      apiFile: './fixtures/emptyApi.ts',
      enumStyle: 'as-const',
      filterEndpoints: ['findPetsByStatus'],
    });

    expect(api).toContain('Available: "available"');
    expect(api).toContain('} as const;');
    expect(api).toContain('export type Status = (typeof Status)[keyof typeof Status];');
    expect(api).not.toMatch(/enum\s+\w+/);
  });

  it('takes precedence over useEnumType when both are specified', async () => {
    const api = await generateEndpoints({
      unionUndefined: true,
      schemaFile: resolve(__dirname, 'fixtures/petstore.json'),
      apiFile: './fixtures/emptyApi.ts',
      useEnumType: true,
      enumStyle: 'as-const',
      filterEndpoints: ['findPetsByStatus'],
    });

    expect(api).toContain('} as const;');
    expect(api).not.toMatch(/enum\s+\w+/);
  });
});

describe('query parameters', () => {
  it('parameters overridden in swagger should also be overridden in the code', async () => {
    const api = await generateEndpoints({
      schemaFile: './test/fixtures/parameterOverride.yaml',
      apiFile: './fixtures/emptyApi.ts',
    });
    expect(api).toMatchSnapshot();
  });

  it('should keep `name[]` array params as arrays and only merge `name[prop]` params into an object', async () => {
    const api = await generateEndpoints({
      apiFile: './fixtures/emptyApi.ts',
      schemaFile: resolve(__dirname, 'fixtures/bracketQueryParams.json'),
      filterEndpoints: ['getBooks'],
    });

    expect(api).not.toMatch(/""\?:/);
    expect(api).not.toContain('_queryStatus');
    expect(api).toContain('status: queryArg.status,');
    expect(api).toContain('"status[]": queryArg["status[]"],');
    expect(api).toMatch(/"status\[\]"\?: string\[\]/);
    expect(api).toMatch(/"ids\[\]"\?: number\[\]/);
    expect(api).toContain('order: queryArg.order,');
    expect(api).toMatch(/order\?: \{\s*title\?: "asc" \| "desc";\s*\}/);
  });

  it('should not merge `name[prop]` params into an object when a plain `name` param exists', async () => {
    const api = await generateEndpoints({
      apiFile: './fixtures/emptyApi.ts',
      schemaFile: resolve(__dirname, 'fixtures/bracketQueryParams.json'),
      filterEndpoints: ['getProducts'],
    });

    expect(api).not.toContain('_queryPrice');
    expect(api).toContain('price: queryArg.price,');
    expect(api).toContain('"price[gt]": queryArg["price[gt]"],');
    expect(api).toContain('"price[lt]": queryArg["price[lt]"],');
  });
});

describe('regex constants', () => {
  it('should export regex constants for patterns', async () => {
    const api = await generateEndpoints({
      unionUndefined: true,
      apiFile: './fixtures/emptyApi.ts',
      schemaFile: resolve(__dirname, 'fixtures/petstore.json'),
      outputRegexConstants: true,
    });

    expect(api).toContain(String.raw`export const tagNamePattern = /^\S+$/`);
    expect(api).toContain(String.raw`export const userEmailPattern`);
    expect(api).toContain(String.raw`/^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/`);
    expect(api).toContain(String.raw`export const userPhonePattern = /^\+?[1-9]\d{1,14}$/`);
  });

  it('should not export constants for invalid patterns', async () => {
    const api = await generateEndpoints({
      unionUndefined: true,
      apiFile: './fixtures/emptyApi.ts',
      schemaFile: resolve(__dirname, 'fixtures/petstore.json'),
      outputRegexConstants: true,
    });

    // Empty pattern should not generate a constant
    expect(api).not.toContain('userPasswordPattern');
    expect(api).not.toContain('passwordPattern');

    // Pattern on non-string property (integer) should not generate a constant
    expect(api).not.toContain('userUserStatusPattern');
    expect(api).not.toContain('userStatusPattern');
  });

  it('should export regex constants for patterns from YAML file', async () => {
    const api = await generateEndpoints({
      unionUndefined: true,
      apiFile: './fixtures/emptyApi.ts',
      schemaFile: resolve(__dirname, 'fixtures/petstore.yaml'),
      outputRegexConstants: true,
    });

    expect(api).toContain(String.raw`export const tagNamePattern = /^\S+$/`);
    expect(api).toContain(String.raw`export const userEmailPattern`);
    expect(api).toContain(String.raw`/^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/`);
    expect(api).toContain(String.raw`export const userPhonePattern = /^\+?[1-9]\d{1,14}$/`);
  });

  it('should not export regex constants when outputRegexConstants is false', async () => {
    const api = await generateEndpoints({
      unionUndefined: true,
      apiFile: './fixtures/emptyApi.ts',
      schemaFile: resolve(__dirname, 'fixtures/petstore.json'),
      outputRegexConstants: false,
    });

    expect(api).not.toContain('Pattern = /');
    expect(api).not.toContain('tagNamePattern');
    expect(api).not.toContain('userEmailPattern');
    expect(api).not.toContain('userPhonePattern');
  });

  it('should properly escape forward slashes in patterns', async () => {
    const api = await generateEndpoints({
      unionUndefined: true,
      apiFile: './fixtures/emptyApi.ts',
      schemaFile: resolve(__dirname, 'fixtures/petstore.json'),
      outputRegexConstants: true,
    });

    // The userWebsitePattern should have escaped forward slashes
    expect(api).toContain(String.raw`export const userWebsitePattern = /^https?:\/\/[^\s]+$/`);
  });

  it('should not double escape forward slashes that are already escaped', async () => {
    const api = await generateEndpoints({
      unionUndefined: true,
      apiFile: './fixtures/emptyApi.ts',
      schemaFile: resolve(__dirname, 'fixtures/petstore.yaml'),
      outputRegexConstants: true,
    });

    expect(api).toContain(String.raw`export const userWebsitePattern = /^https?:\/\/[^\s]+$/`);
  });
});

describe('esmExtensions option', () => {
  beforeAll(async () => {
    if (!(await isDir(tmpDir))) {
      await fs.mkdir(tmpDir, { recursive: true });
    }
  });

  afterEach(async () => {
    await rimraf(`${tmpDir}/*.ts`, { glob: true });
  });

  test('should convert .ts to .js when esmExtensions is true', async () => {
    await generateEndpoints({
      apiFile: './fixtures/emptyApi.ts',
      outputFile: './test/tmp/out.ts',
      schemaFile: resolve(__dirname, 'fixtures/petstore.json'),
      filterEndpoints: [],
      esmExtensions: true,
    });
    const content = await fs.readFile('./test/tmp/out.ts', 'utf8');
    expect(content).toContain('import { api } from "../../fixtures/emptyApi.js";');
  });

  test('should convert .mts to .mjs when esmExtensions is true', async () => {
    await generateEndpoints({
      apiFile: './fixtures/emptyApi.mts',
      outputFile: './test/tmp/out.ts',
      schemaFile: resolve(__dirname, 'fixtures/petstore.json'),
      filterEndpoints: [],
      esmExtensions: true,
    });
    const content = await fs.readFile('./test/tmp/out.ts', 'utf8');
    expect(content).toContain('import { api } from "../../fixtures/emptyApi.mjs";');
  });

  test('should preserve .jsx when esmExtensions is true', async () => {
    await generateEndpoints({
      apiFile: './fixtures/emptyApi.jsx',
      outputFile: './test/tmp/out.ts',
      schemaFile: resolve(__dirname, 'fixtures/petstore.json'),
      filterEndpoints: [],
      esmExtensions: true,
    });
    const content = await fs.readFile('./test/tmp/out.ts', 'utf8');
    expect(content).toContain('import { api } from "../../fixtures/emptyApi.jsx";');
  });

  test('should convert .tsx to .jsx when esmExtensions is true', async () => {
    await generateEndpoints({
      apiFile: './fixtures/emptyApi.tsx',
      outputFile: './test/tmp/out.ts',
      schemaFile: resolve(__dirname, 'fixtures/petstore.json'),
      filterEndpoints: [],
      esmExtensions: true,
    });
    const content = await fs.readFile('./test/tmp/out.ts', 'utf8');
    expect(content).toContain('import { api } from "../../fixtures/emptyApi.jsx";');
  });

  test('should strip extensions when esmExtensions is false', async () => {
    await generateEndpoints({
      apiFile: './fixtures/emptyApi.ts',
      outputFile: './test/tmp/out.ts',
      schemaFile: resolve(__dirname, 'fixtures/petstore.json'),
      filterEndpoints: [],
      esmExtensions: false,
    });
    const content = await fs.readFile('./test/tmp/out.ts', 'utf8');
    expect(content).toContain('import { api } from "../../fixtures/emptyApi";');
  });

  test('should strip extensions when esmExtensions is undefined (default)', async () => {
    await generateEndpoints({
      apiFile: './fixtures/emptyApi.ts',
      outputFile: './test/tmp/out.ts',
      schemaFile: resolve(__dirname, 'fixtures/petstore.json'),
      filterEndpoints: [],
    });
    const content = await fs.readFile('./test/tmp/out.ts', 'utf8');
    expect(content).toContain('import { api } from "../../fixtures/emptyApi";');
  });
});

describe('operationIdTransformer option', () => {
  const schemaFile = resolve(__dirname, 'fixtures', 'operationIdTransformer.yaml');
  const missingIdSchemaFile = resolve(__dirname, 'fixtures', 'operationIdTransformerMissingId.yaml');

  const baseConfig = {
    apiFile: './fixtures/emptyApi.ts',
    hooks: true,
    schemaFile,
  };

  const noneConfig = {
    ...baseConfig,
    operationIdTransformer: 'none' as const,
  };

  const prefixTransformer = <OperationIdType extends string>(operationId: OperationIdType) =>
    `custom_${operationId}` as const;

  describe('"camelCase" (default)', () => {
    test('transforms consecutive uppercase letters', async () => {
      const api = await generateEndpoints({
        ...baseConfig,
        filterEndpoints: ['fetchMyJwtPlease'],
      });

      expect.assert.isOk(api);

      expect(api).toContain('fetchMyJwtPlease:');
      expect(api).toContain('type FetchMyJwtPleaseApiResponse');
      expect(api).toContain('type FetchMyJwtPleaseApiArg');
      expect(api).toContain('useFetchMyJwtPleaseQuery');
    });

    test('does not change already-correct camelCase operationIds', async () => {
      const api = await generateEndpoints({
        ...baseConfig,
        filterEndpoints: ['addPet'],
      });

      expect.assert.isOk(api);

      expect(api).toContain('addPet:');
      expect(api).toContain('type AddPetApiResponse');
      expect(api).toContain('type AddPetApiArg');
      expect(api).toContain('useAddPetMutation');
    });

    test('does not throw when operationId is missing (backward compat)', async () => {
      await expect(
        generateEndpoints({
          apiFile: './fixtures/emptyApi.ts',
          schemaFile: missingIdSchemaFile,
        })
      ).resolves.toBeTruthy();
    });
  });

  describe('"none"', () => {
    test('preserves consecutive uppercase letters in endpoint key', async () => {
      const api = await generateEndpoints({
        ...noneConfig,
        filterEndpoints: ['fetchMyJWTPlease'],
      });

      expect.assert.isOk(api);

      expect(api).toContain('fetchMyJWTPlease:');
    });

    test('preserves consecutive uppercase letters in type names', async () => {
      const api = await generateEndpoints({
        ...noneConfig,
        filterEndpoints: ['fetchMyJWTPlease'],
      });

      expect.assert.isOk(api);

      expect(api).toContain('type FetchMyJWTPleaseApiResponse');
      expect(api).toContain('type FetchMyJWTPleaseApiArg');
    });

    test('preserves consecutive uppercase letters in hook name', async () => {
      const api = await generateEndpoints({
        ...noneConfig,
        filterEndpoints: ['fetchMyJWTPlease'],
      });

      expect.assert.isOk(api);

      expect(api).toContain('useFetchMyJWTPleaseQuery');
    });

    test('does not change already-correct camelCase operationIds', async () => {
      const api = await generateEndpoints({
        ...noneConfig,
        filterEndpoints: ['addPet'],
      });

      expect.assert.isOk(api);

      expect(api).toContain('addPet:');
      expect(api).toContain('useAddPetMutation');
    });

    test('filterEndpoints matches against the raw operationId', async () => {
      // 'fetchMyJWTPlease' should NOT match when filtering for the camelCased form
      const apiNoMatch = await generateEndpoints({
        ...noneConfig,
        filterEndpoints: ['fetchMyJwtPlease'],
      });

      expect.assert.isOk(apiNoMatch);

      expect(apiNoMatch).not.toContain('fetchMyJWTPlease:');

      // 'fetchMyJWTPlease' SHOULD match when filtering for the exact operationId
      const apiMatch = await generateEndpoints({
        ...noneConfig,
        filterEndpoints: ['fetchMyJWTPlease'],
      });

      expect.assert.isOk(apiMatch);

      expect(apiMatch).toContain('fetchMyJWTPlease:');
    });

    test('throws when an operation is missing an operationId', async () => {
      await expect(
        generateEndpoints({
          apiFile: './fixtures/emptyApi.ts',
          operationIdTransformer: 'none',
          schemaFile: missingIdSchemaFile,
        })
      ).rejects.toThrow(/operationIdTransformer.*none.*missing operationId.*GET.*\/pet/i);
    });
  });

  describe('custom function transformer', () => {
    test('applies the function to each operationId', async () => {
      const api = await generateEndpoints({
        ...baseConfig,
        filterEndpoints: ['custom_fetchMyJWTPlease', 'custom_addPet'],
        operationIdTransformer: prefixTransformer,
      });

      expect.assert.isOk(api);

      expect(api).toContain('custom_fetchMyJWTPlease:');
      expect(api).toContain('custom_addPet:');
    });

    test('uses the transformed name in type aliases', async () => {
      const api = await generateEndpoints({
        ...baseConfig,
        filterEndpoints: ['custom_fetchMyJWTPlease'],
        operationIdTransformer: prefixTransformer,
      });

      expect.assert.isOk(api);

      expect(api).toContain('type Custom_fetchMyJWTPleaseApiResponse');
      expect(api).toContain('type Custom_fetchMyJWTPleaseApiArg');
    });

    test('uses the transformed name in hook names', async () => {
      const api = await generateEndpoints({
        ...baseConfig,
        filterEndpoints: ['custom_fetchMyJWTPlease'],
        operationIdTransformer: prefixTransformer,
      });

      expect.assert.isOk(api);

      expect(api).toContain('useCustom_fetchMyJWTPleaseQuery');
    });

    test('throws when an operation is missing an operationId', async () => {
      await expect(
        generateEndpoints({
          apiFile: './fixtures/emptyApi.ts',
          operationIdTransformer: (operationId) => operationId,
          schemaFile: missingIdSchemaFile,
        })
      ).rejects.toThrow(/operationIdTransformer.*function.*missing operationId.*GET.*\/pet/i);
    });
  });
});

describe('generateEndpoints return type narrowing', () => {
  const schemaFile = resolve(__dirname, 'fixtures', 'petstore.json');

  test('returns a string when outputFile is omitted', async () => {
    const result = await generateEndpoints({
      apiFile: './fixtures/emptyApi.ts',
      schemaFile,
    });

    expect(result).toBeTypeOf('string');
  });

  test('returns void when outputFile is provided', async () => {
    const result = await generateEndpoints({
      apiFile: './fixtures/emptyApi.ts',
      outputFile: './test/tmp/out.ts',
      schemaFile,
    });

    expect(result).toBeUndefined();
  });
});

describe('exportAllSchemas options', () => {
  test.each(['fixtures/petstore.json', 'fixtures/petstore.yaml'])(
    'does not expose models not attached to any endpoint when exportAllSchemas is false',
    async () => {
      const api = await generateEndpoints({
        unionUndefined: true,
        apiFile: './fixtures/emptyApi.ts',
        schemaFile: resolve(__dirname, 'fixtures/petstore.json'),
        exportAllSchemas: false,
      });

      expect(api).not.toContain('ExtraModel');
    }
  );

  test.each(['fixtures/petstore.json', 'fixtures/petstore.yaml'])(
    'exposes models not attached to any endpoint when exportAllSchemas is true',
    async () => {
      const api = await generateEndpoints({
        unionUndefined: true,
        apiFile: './fixtures/emptyApi.ts',
        schemaFile: resolve(__dirname, 'fixtures/petstore.json'),
        exportAllSchemas: true,
      });

      expect(api).toContain('ExtraModel');
    }
  );
});

describe('outputTypesFile option', () => {
  const schemaFile = resolve(__dirname, 'fixtures/petstore.json');
  const outDir = path.resolve(tmpDir, 'outputTypesFile');

  beforeEach(async () => {
    await fs.mkdir(outDir, { recursive: true });
  });

  afterEach(async () => {
    await rimraf(outDir);
  });

  test('writes the generated types to a separate file the api file imports them from', async () => {
    await generateEndpoints({
      apiFile: './test/fixtures/emptyApi.ts',
      outputFile: './test/tmp/outputTypesFile/petApi.ts',
      outputTypesFile: './test/tmp/outputTypesFile/petTypes.ts',
      schemaFile,
      hooks: true,
    });

    const api = await fs.readFile(path.join(outDir, 'petApi.ts'), 'utf8');
    const types = await fs.readFile(path.join(outDir, 'petTypes.ts'), 'utf8');

    expect(api).toMatch(/import type \{[^}]*\bGetPetByIdApiResponse\b[^}]*\} from "\.\/petTypes";/);
    expect(api).toMatch(/import type \{[^}]*\bGetPetByIdApiArg\b[^}]*\} from "\.\/petTypes";/);
    expect(api).toContain('useGetPetByIdQuery');
    expect(api).not.toMatch(/export (type|interface|enum) /);

    expect(types).toContain('export type GetPetByIdApiResponse =');
    expect(types).toContain('export type GetPetByIdApiArg =');
    expect(types).toContain('export type Pet =');
    expect(types).not.toContain('import ');
    expect(types).not.toContain('injectEndpoints');
  });

  test('the separate files type check together', async () => {
    await fs.copyFile(path.resolve(__dirname, 'fixtures/emptyApi.ts'), path.join(outDir, 'emptyApi.ts'));
    await fs.mkdir(path.join(outDir, 'types'), { recursive: true });

    await generateEndpoints({
      apiFile: './test/tmp/outputTypesFile/emptyApi.ts',
      outputFile: './test/tmp/outputTypesFile/petApi.ts',
      outputTypesFile: './test/tmp/outputTypesFile/types/petTypes.ts',
      schemaFile,
      hooks: true,
      enumStyle: 'enum',
    });

    const api = await fs.readFile(path.join(outDir, 'petApi.ts'), 'utf8');
    expect(api).toContain('from "./types/petTypes";');

    const program = ts.createProgram([path.join(outDir, 'petApi.ts'), path.join(outDir, 'types/petTypes.ts')], {
      strict: true,
      noEmit: true,
      skipLibCheck: true,
      jsx: ts.JsxEmit.React,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      target: ts.ScriptTarget.ESNext,
      verbatimModuleSyntax: true,
    });
    const diagnostics = ts
      .getPreEmitDiagnostics(program)
      .map((diagnostic) => ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'));

    expect(diagnostics).toEqual([]);
  });

  test('moves enums, regex constants and all schemas into the types file', async () => {
    await generateEndpoints({
      apiFile: './test/fixtures/emptyApi.ts',
      outputFile: './test/tmp/outputTypesFile/petApi.ts',
      outputTypesFile: './test/tmp/outputTypesFile/petTypes.ts',
      schemaFile,
      enumStyle: 'enum',
      outputRegexConstants: true,
      exportAllSchemas: true,
    });

    const api = await fs.readFile(path.join(outDir, 'petApi.ts'), 'utf8');
    const types = await fs.readFile(path.join(outDir, 'petTypes.ts'), 'utf8');

    expect(types).toMatch(/export enum \w+/);
    expect(api).not.toMatch(/enum \w+/);
    for (const declaration of ['Available = "available"', 'export const tagNamePattern', 'export type ExtraModel']) {
      expect(types).toContain(declaration);
      expect(api).not.toContain(declaration);
    }
  });

  test('applies esmExtensions to the types import', async () => {
    await generateEndpoints({
      apiFile: './test/fixtures/emptyApi.ts',
      outputFile: './test/tmp/outputTypesFile/petApi.ts',
      outputTypesFile: './test/tmp/outputTypesFile/petTypes.ts',
      schemaFile,
      esmExtensions: true,
    });

    const api = await fs.readFile(path.join(outDir, 'petApi.ts'), 'utf8');
    expect(api).toContain('from "./petTypes.js";');
  });

  test('imports a types file in a dot-directory with a relative specifier', async () => {
    await fs.mkdir(path.join(outDir, '.generated'), { recursive: true });

    await generateEndpoints({
      apiFile: './test/fixtures/emptyApi.ts',
      outputFile: './test/tmp/outputTypesFile/petApi.ts',
      outputTypesFile: './test/tmp/outputTypesFile/.generated/petTypes.ts',
      schemaFile,
    });

    const api = await fs.readFile(path.join(outDir, 'petApi.ts'), 'utf8');
    expect(api).toContain('from "./.generated/petTypes";');
  });

  test('keeps the types in the api file when outputTypesFile is not set', async () => {
    await generateEndpoints({
      apiFile: './test/fixtures/emptyApi.ts',
      outputFile: './test/tmp/outputTypesFile/petApi.ts',
      schemaFile,
    });

    const api = await fs.readFile(path.join(outDir, 'petApi.ts'), 'utf8');
    expect(api).toContain('export type GetPetByIdApiResponse =');
    expect(api).toContain('export type Pet =');
    expect(api).not.toContain('import type');
    expect(await fs.readdir(outDir)).toEqual(['petApi.ts']);
  });

  test('throws when outputTypesFile is set without outputFile', async () => {
    await expect(
      // @ts-expect-error `outputTypesFile` is not accepted without `outputFile`
      generateEndpoints({
        apiFile: './fixtures/emptyApi.ts',
        outputTypesFile: './test/tmp/outputTypesFile/petTypes.ts',
        schemaFile,
      })
    ).rejects.toThrow('`outputTypesFile` requires `outputFile`');
  });

  test('throws when outputTypesFile is the same file as outputFile', async () => {
    await expect(
      generateEndpoints({
        apiFile: './test/fixtures/emptyApi.ts',
        outputFile: './test/tmp/outputTypesFile/petApi.ts',
        outputTypesFile: './test/tmp/outputTypesFile/petApi.ts',
        schemaFile,
      })
    ).rejects.toThrow('`outputTypesFile` must differ from `outputFile`');
  });

  test('throws when the types import would resolve to outputFile', async () => {
    await expect(
      generateEndpoints({
        apiFile: './test/fixtures/emptyApi.ts',
        outputFile: './test/tmp/outputTypesFile/petApi.ts',
        outputTypesFile: './test/tmp/outputTypesFile/petApi.tsx',
        schemaFile,
      })
    ).rejects.toThrow('would be imported as ./petApi, which resolves to `outputFile`');
  });

  test('imports types whose names start with two underscores by their declared name', async () => {
    const underscoreSchemaFile = path.join(outDir, 'underscore.json');
    await fs.writeFile(
      underscoreSchemaFile,
      JSON.stringify({
        openapi: '3.0.2',
        info: { title: 'leading underscores', version: '1.0.0' },
        paths: {
          '/foo': {
            get: {
              operationId: '__foo',
              responses: {
                '200': { description: 'ok', content: { 'application/json': { schema: { type: 'string' } } } },
              },
            },
          },
        },
      })
    );

    await generateEndpoints({
      apiFile: './test/fixtures/emptyApi.ts',
      outputFile: './test/tmp/outputTypesFile/fooApi.ts',
      outputTypesFile: './test/tmp/outputTypesFile/fooTypes.ts',
      schemaFile: underscoreSchemaFile,
      operationIdTransformer: 'none',
    });

    const api = await fs.readFile(path.join(outDir, 'fooApi.ts'), 'utf8');
    const types = await fs.readFile(path.join(outDir, 'fooTypes.ts'), 'utf8');
    expect(types).toContain('export type __fooApiResponse =');
    expect(types).toContain('export type __fooApiArg =');
    expect(api).toMatch(/import type \{[^}]*\b__fooApiResponse\b[^}]*\} from "\.\/fooTypes";/);
    expect(api).not.toContain('___foo');
  });

  test('parseConfig rejects output files sharing one outputTypesFile', () => {
    expect(() =>
      parseConfig({
        apiFile: './fixtures/emptyApi.ts',
        schemaFile,
        outputFiles: {
          './tmp/user.ts': { filterEndpoints: [/user/i], outputTypesFile: './tmp/types.ts' },
          './tmp/pet.ts': { filterEndpoints: [/pet/i], outputTypesFile: './tmp/types.ts' },
        },
      })
    ).toThrow('is used by both ./tmp/user.ts and ./tmp/pet.ts');
  });

  test('parseConfig rejects an outputTypesFile that is another output file', () => {
    expect(() =>
      parseConfig({
        apiFile: './fixtures/emptyApi.ts',
        schemaFile,
        outputFiles: {
          './tmp/user.ts': { filterEndpoints: [/user/i], outputTypesFile: './tmp/pet.ts' },
          './tmp/pet.ts': { filterEndpoints: [/pet/i] },
        },
      })
    ).toThrow('`outputTypesFile` ./tmp/pet.ts of ./tmp/user.ts would overwrite an output file.');
  });

  test('parseConfig keeps a distinct outputTypesFile per output file', () => {
    expect(
      parseConfig({
        apiFile: './fixtures/emptyApi.ts',
        schemaFile,
        outputFiles: {
          './tmp/user.ts': { filterEndpoints: [/user/i], outputTypesFile: './tmp/userTypes.ts' },
          './tmp/pet.ts': { filterEndpoints: [/pet/i], outputTypesFile: './tmp/petTypes.ts' },
        },
      }).map(({ outputFile, outputTypesFile }) => [outputFile, outputTypesFile])
    ).toEqual([
      ['./tmp/user.ts', './tmp/userTypes.ts'],
      ['./tmp/pet.ts', './tmp/petTypes.ts'],
    ]);
  });
});
