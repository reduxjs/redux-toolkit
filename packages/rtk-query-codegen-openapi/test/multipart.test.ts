import { generateEndpoints } from '@rtk-query/codegen-openapi';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const baseOptions = {
  unionUndefined: true,
  apiFile: './fixtures/emptyApi.ts',
  schemaFile: resolve(__dirname, 'fixtures/multipart.json'),
};

const typecheckOnlyApiSource = `
type EndpointBuilder = {
  mutation: <Response, Arg>(definition: { query?: (queryArg: Arg) => unknown }) => unknown;
};
export declare const api: {
  injectEndpoints: (options: {
    endpoints: (build: EndpointBuilder) => Record<string, unknown>;
    overrideExisting: boolean;
  }) => unknown;
};
`;

function compileGeneratedSource(source: string, extraOptions: ts.CompilerOptions = {}) {
  const generatedFile = resolve(__dirname, 'generated-typecheck.ts');
  const typecheckOnlyApiFile = resolve(__dirname, 'fixtures/typecheckOnlyApi.ts');
  const virtualFiles = new Map([
    [generatedFile, source],
    [typecheckOnlyApiFile, typecheckOnlyApiSource],
  ]);
  const options: ts.CompilerOptions = {
    strict: true,
    noEmit: true,
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    skipLibCheck: false,
    lib: ['lib.es2022.d.ts', 'lib.dom.d.ts'],
    types: [],
    ...extraOptions,
  };
  const host = ts.createCompilerHost(options);
  const fileExists = host.fileExists.bind(host);
  const readFile = host.readFile.bind(host);
  const getSourceFile = host.getSourceFile.bind(host);

  host.fileExists = (fileName) => virtualFiles.has(fileName) || fileExists(fileName);
  host.readFile = (fileName) => virtualFiles.get(fileName) ?? readFile(fileName);
  host.getSourceFile = (fileName, languageVersion, onError, shouldCreateNewSourceFile) => {
    const virtualSource = virtualFiles.get(fileName);
    if (virtualSource !== undefined) {
      return ts.createSourceFile(fileName, virtualSource, languageVersion, true);
    }
    return getSourceFile(fileName, languageVersion, onError, shouldCreateNewSourceFile);
  };

  const program = ts.createProgram([generatedFile], options, host);
  return ts.getPreEmitDiagnostics(program).map((diagnostic) => {
    const message = ts.flattenDiagnosticMessageText(diagnostic.messageText, ' ');
    if (diagnostic.file && diagnostic.start !== undefined) {
      const position = diagnostic.file.getLineAndCharacterOfPosition(diagnostic.start);
      return `${diagnostic.file.fileName}:${position.line + 1}:${position.character + 1} TS${diagnostic.code}: ${message}`;
    }
    return `TS${diagnostic.code}: ${message}`;
  });
}

function instantiateCreateFormData(
  api: string,
  blobConstructor: unknown = Blob,
  formDataConstructor: unknown = FormData
) {
  const helperStart = api.indexOf('const createFormData');
  const helperEnd = api.indexOf('const injectedRtkApi');
  const helperJavaScript = ts.transpileModule(api.slice(helperStart, helperEnd), {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText;
  return new Function('globalThis', `${helperJavaScript}; return createFormData;`)({
    FormData: formDataConstructor,
    Blob: blobConstructor,
    Object,
    Array,
    JSON,
    String,
    TypeError,
  }) as (body: unknown, contentTypes?: Record<string, string[]>) => globalThis.FormData | undefined;
}

type ForeignRealmBlobConstructor = new (parts?: BlobPart[], options?: BlobPropertyBag) => globalThis.Blob;

function createForeignRealmBlobConstructor(): ForeignRealmBlobConstructor {
  return runInNewContext(
    `
(() => {
  class ForeignBlob extends Blob {}
  for (const key of [
    ...Object.getOwnPropertyNames(Blob.prototype),
    ...Object.getOwnPropertySymbols(Blob.prototype),
  ]) {
    if (key !== 'constructor') {
      Object.defineProperty(ForeignBlob.prototype, key, Object.getOwnPropertyDescriptor(Blob.prototype, key));
    }
  }
  Object.setPrototypeOf(ForeignBlob.prototype, null);
  Object.defineProperty(ForeignBlob.prototype, Symbol.toStringTag, {
    value: 'Blob',
    configurable: true,
  });
  return ForeignBlob;
})()
`,
    { Blob }
  ) as ForeignRealmBlobConstructor;
}

type GeneratedMultipartEndpoints = Record<
  string,
  {
    query: (queryArg: unknown) => {
      body?: globalThis.FormData;
    };
  }
>;

function instantiateEndpointQueries(api: string, formDataConstructor: unknown = FormData) {
  let endpoints: GeneratedMultipartEndpoints = {};
  const builder = {
    query: (definition: unknown) => definition,
    mutation: (definition: unknown) => definition,
  };
  const endpointApi = {
    injectEndpoints(options: { endpoints: (build: typeof builder) => Record<string, unknown> }) {
      endpoints = options.endpoints(builder) as GeneratedMultipartEndpoints;
      return {};
    },
  };
  const compiled = ts.transpileModule(api, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  runInNewContext(compiled.outputText, {
    exports: {},
    require: () => ({ api: endpointApi }),
    FormData: formDataConstructor,
    Blob,
  });
  return endpoints;
}

test('multipart/form-data request bodies are converted to FormData', async () => {
  const api = await generateEndpoints({
    ...baseOptions,
    filterEndpoints: ['uploadAvatar'],
  });
  expect(api).toContain('body: createFormData(queryArg.body)');
  expect(api).not.toContain('body: queryArg.body');
  expect(api).toMatchSnapshot();
});

test('multipart values follow the default serialization rules', async () => {
  const api = await generateEndpoints({
    ...baseOptions,
    filterEndpoints: ['uploadAvatar'],
  });
  const createFormData = instantiateCreateFormData(api);
  const file = new File(['image'], 'avatar.png', { type: 'image/png' });
  const formData = createFormData({
    file,
    caption: 'hello',
    width: 3,
    published: true,
    tags: ['one', 'two'],
    meta: { author: 'a' },
  })!;

  expect(formData.get('file')).toBe(file);
  expect(formData.get('caption')).toBe('hello');
  expect(formData.get('width')).toBe('3');
  expect(formData.get('published')).toBe('true');
  expect(formData.getAll('tags')).toEqual(['one', 'two']);
  const meta = formData.get('meta') as Blob;
  expect(meta.type).toBe('application/json');
  await expect(meta.text()).resolves.toBe('{"author":"a"}');
});

test('an optional multipart body builds FormData only when it is present', async () => {
  const api = await generateEndpoints({
    ...baseOptions,
    filterEndpoints: ['createDocument'],
  });
  let created = 0;
  class CountingFormData extends FormData {
    constructor() {
      super();
      created += 1;
    }
  }
  const { createDocument } = instantiateEndpointQueries(api, CountingFormData);

  expect(createDocument.query({}).body).toBeUndefined();
  expect(created).toBe(0);

  const request = createDocument.query({ body: { document: new Blob(['hello']) } });
  expect(created).toBe(1);
  expect(Array.from(request.body!.entries())).toHaveLength(1);
  const document = request.body!.get('document');
  expect(document).toBeInstanceOf(Blob);
  await expect((document as Blob).text()).resolves.toBe('hello');
});

test('json-only request bodies are passed through unchanged and no helper is emitted', async () => {
  const api = await generateEndpoints({
    ...baseOptions,
    filterEndpoints: ['createNote'],
  });
  expect(api).not.toContain('FormData');
  expect(api).not.toContain('createFormData');
  expect(api).toContain('body: queryArg.body');
});

test('operations offering both multipart and json content keep the json behavior', async () => {
  const api = await generateEndpoints({
    ...baseOptions,
    filterEndpoints: ['uploadOrJson'],
  });
  expect(api).not.toContain('createFormData');
  expect(api).toContain('body: queryArg.body');
});

test('the FormData conversion helper is emitted only once for several multipart endpoints', async () => {
  const api = await generateEndpoints({
    ...baseOptions,
    filterEndpoints: (name) => name === 'uploadAvatar' || name === 'createDocument',
  });
  expect(api.split('const createFormData').length - 1).toBe(1);
  expect(api.match(/createFormData\(queryArg\.body/g)?.length).toBe(2);
});

test('multipart conversion also applies with flattenArg', async () => {
  const api = await generateEndpoints({
    ...baseOptions,
    flattenArg: true,
    filterEndpoints: ['uploadAvatar'],
  });
  expect(api).toContain('body: createFormData(queryArg)');
  expect(api).not.toContain('body: queryArg,');
});

test('multipart media type matching ignores case and parameters', async () => {
  const api = await generateEndpoints({
    ...baseOptions,
    filterEndpoints: ['mixedCaseMultipart'],
  });
  expect(api).toContain('body: createFormData(queryArg.body)');
});

test('multipart serialization uses the multipart schema for the argument type', async () => {
  const api = await generateEndpoints({
    ...baseOptions,
    filterEndpoints: ['textThenMultipart'],
  });
  expect(api).toMatch(/export type TextThenMultipartApiArg = \{\s+body: \{\s+file: Blob;/);
  expect(api).not.toMatch(/export type TextThenMultipartApiArg = \{\s+body: string/);
});

test('multipart output compiles when a schema is named FormData', async () => {
  const api = await generateEndpoints({
    ...baseOptions,
    apiFile: './fixtures/typecheckOnlyApi.ts',
    filterEndpoints: ['uploadSchemaNamedFormData'],
  });
  expect(api).toContain('body instanceof globalThis.FormData');
  expect(api).toMatch(/export type FormData = \{\s+caption: string;/);
  expect(compileGeneratedSource(api)).toEqual([]);
});

test('application/json-seq does not count as an ordinary json content type', async () => {
  const api = await generateEndpoints({
    ...baseOptions,
    filterEndpoints: ['uploadOrJsonSeq'],
  });
  expect(api).toContain('body: createFormData(queryArg.body)');
  expect(api).not.toContain('body: queryArg.body');
});

test('operations offering multipart and a structured json suffix keep the json behavior', async () => {
  const api = await generateEndpoints({
    ...baseOptions,
    filterEndpoints: ['uploadOrProblemJson'],
  });
  expect(api).not.toContain('createFormData');
  expect(api).toContain('body: queryArg.body');
});

test('multipart output compiles with strict and noUncheckedIndexedAccess', async () => {
  const api = await generateEndpoints({
    ...baseOptions,
    apiFile: './fixtures/typecheckOnlyApi.ts',
    filterEndpoints: ['encodedMultipart'],
  });
  expect(compileGeneratedSource(api)).toEqual([]);
  expect(compileGeneratedSource(api, { noUncheckedIndexedAccess: true })).toEqual([]);
});

test('multipart encoding content types are passed as parsed type lists', async () => {
  const api = await generateEndpoints({
    ...baseOptions,
    filterEndpoints: ['encodedMultipart'],
  });
  expect(api).toContain('metadata: ["application/vnd.custom+json"]');
  expect(api).toContain('label: ["text/html; charset=utf-8"]');
  expect(api).toContain('file: ["image/png"]');
  expect(api).toContain(`quoted: ['text/plain; foo="a,b"', "application/json"]`);
});

test('explicit multipart content types control serialized parts and preserve file names', async () => {
  const api = await generateEndpoints({
    ...baseOptions,
    filterEndpoints: ['encodedMultipart'],
  });
  const createFormData = instantiateCreateFormData(api);
  const formData = createFormData(
    {
      metadata: { author: 'a' },
      label: 'hello',
      file: new File(['image'], 'avatar.png', { type: 'application/octet-stream' }),
    },
    {
      metadata: ['application/vnd.custom+json'],
      label: ['text/html; charset=utf-8'],
      file: ['image/png'],
    }
  )!;

  const metadataPart = formData.get('metadata') as Blob;
  expect(metadataPart.type).toBe('application/vnd.custom+json');
  await expect(metadataPart.text()).resolves.toBe('{"author":"a"}');

  const labelPart = formData.get('label') as Blob;
  expect(labelPart.type).toBe('text/html; charset=utf-8');
  await expect(labelPart.text()).resolves.toBe('hello');

  const filePart = formData.get('file') as File;
  expect(filePart.type).toBe('image/png');
  expect(filePart.name).toBe('avatar.png');
  await expect(filePart.text()).resolves.toBe('image');
});

test('explicit multipart content types control scalar part serialization', async () => {
  const api = await generateEndpoints({
    ...baseOptions,
    filterEndpoints: ['encodedMultipart'],
  });
  const createFormData = instantiateCreateFormData(api);
  const formData = createFormData(
    { count: 3, jsonString: 'hello', published: true, label: 'hello' },
    {
      count: ['application/json'],
      jsonString: ['application/json'],
      published: ['text/plain'],
      label: ['text/html'],
    }
  )!;

  const countPart = formData.get('count') as Blob;
  expect(countPart.type).toBe('application/json');
  await expect(countPart.text()).resolves.toBe('3');
  const jsonStringPart = formData.get('jsonString') as Blob;
  expect(jsonStringPart.type).toBe('application/json');
  await expect(jsonStringPart.text()).resolves.toBe('"hello"');
  expect(formData.get('published')).toBe('true');
  const labelPart = formData.get('label') as Blob;
  expect(labelPart.type).toBe('text/html');
  await expect(labelPart.text()).resolves.toBe('hello');
});

test('wildcard and media type lists are not used as concrete blob types', async () => {
  const api = await generateEndpoints({
    ...baseOptions,
    filterEndpoints: ['encodedMultipart'],
  });
  const createFormData = instantiateCreateFormData(api);
  const formData = createFormData(
    { wild: 'hello', multi: 'hello', object: { a: 1 }, image: new Blob(['x'], { type: 'image/jpeg' }) },
    {
      wild: ['image/*'],
      multi: ['text/plain', 'application/json'],
      object: ['application/xml', 'application/vnd.custom+json'],
      image: ['image/png', 'image/jpeg'],
    }
  )!;

  expect(formData.get('wild')).toBe('hello');
  expect(formData.get('multi')).toBe('hello');
  expect((formData.get('object') as Blob).type).toBe('application/vnd.custom+json');
  expect((formData.get('image') as Blob).type).toBe('image/jpeg');
});

test('bare text plain stays a string while parameterized text plain stays typed', async () => {
  const api = await generateEndpoints({
    ...baseOptions,
    filterEndpoints: ['encodedMultipart'],
  });
  const createFormData = instantiateCreateFormData(api);
  const formData = createFormData(
    {
      bare: 'hello',
      parameterized: 'hello',
      listedBare: 'hello',
      listedParameterized: 'hello',
    },
    {
      bare: ['text/plain'],
      parameterized: ['text/plain; charset=utf-8'],
      listedBare: ['text/plain', 'application/json'],
      listedParameterized: ['text/plain; charset=utf-8', 'application/json'],
    }
  )!;

  expect(formData.get('bare')).toBe('hello');
  expect((formData.get('parameterized') as Blob).type).toBe('text/plain; charset=utf-8');
  expect(formData.get('listedBare')).toBe('hello');
  expect((formData.get('listedParameterized') as Blob).type).toBe('text/plain; charset=utf-8');
});

test('characters Blob cannot represent in a content type are rejected', async () => {
  const api = await generateEndpoints({
    ...baseOptions,
    filterEndpoints: ['encodedMultipart'],
  });
  const createFormData = instantiateCreateFormData(api);
  expect(() => createFormData({ part: 'hello' }, { part: ['text/plain;\tcharset=utf-8'] })).toThrow(
    /standard Blob cannot represent it/
  );
});

test('text rejects charsets whose bytes Blob cannot produce', async () => {
  const api = await generateEndpoints({
    ...baseOptions,
    filterEndpoints: ['encodedMultipart'],
  });
  const createFormData = instantiateCreateFormData(api);
  expect(() => createFormData({ part: 'héllo' }, { part: ['text/plain; charset=iso-8859-1'] })).toThrow(
    /always encodes text as UTF-8/
  );
  expect(() => createFormData({ part: 'hello' }, { part: ['text/plain; charset=utf-16'] })).toThrow(
    /always encodes text as UTF-8/
  );
  const formData = createFormData({ part: 'hello' }, { part: ['text/plain; charset=ISO-8859-1'] })!;
  expect((formData.get('part') as Blob).type).toBe('text/plain; charset=iso-8859-1');
});

test('objects reject a multipart encoding that is not json', async () => {
  const api = await generateEndpoints({
    ...baseOptions,
    filterEndpoints: ['encodedMultipart'],
  });
  const createFormData = instantiateCreateFormData(api);
  expect(() => createFormData({ opaque: { value: 'a' } }, { opaque: ['application/octet-stream'] })).toThrow(
    /only JSON object encodings are supported/
  );
});

test('quoted parameter commas stay inside one content type', async () => {
  const api = await generateEndpoints({
    ...baseOptions,
    filterEndpoints: ['encodedMultipart'],
  });
  const createFormData = instantiateCreateFormData(api);
  const formData = createFormData({ quoted: 'hello' }, { quoted: ['text/plain; foo="a,b"', 'application/json'] })!;
  const quotedPart = formData.get('quoted') as Blob;
  expect(quotedPart.type).toBe('text/plain; foo="a,b"');
  await expect(quotedPart.text()).resolves.toBe('hello');
});

test('an existing FormData body passes through unchanged', async () => {
  const api = await generateEndpoints({
    ...baseOptions,
    filterEndpoints: ['uploadAvatar'],
  });
  const endpoints = instantiateEndpointQueries(api);
  const existing = new FormData();
  existing.append('file', new Blob(['outside'], { type: 'image/png' }), 'outside.png');
  existing.append('caption', 'already built');

  const request = endpoints.uploadAvatar.query({ body: existing });
  expect(request.body).toBe(existing);
  expect(Array.from(request.body!.entries())).toHaveLength(2);
});

test('a nullable multipart object compiles and null sends no body', async () => {
  const api = await generateEndpoints({
    ...baseOptions,
    apiFile: './fixtures/typecheckOnlyApi.ts',
    filterEndpoints: ['nullableMultipart'],
  });
  expect(compileGeneratedSource(api)).toEqual([]);

  const endpoints = instantiateEndpointQueries(api);
  expect(endpoints.nullableMultipart.query({ body: null }).body).toBeUndefined();
  expect(endpoints.nullableMultipart.query({ body: {} }).body).toBeInstanceOf(FormData);
});

test.each(['enum', 'as-const'] as const)('multipart output compiles and runs beside %s builtins', async (enumStyle) => {
  const api = await generateEndpoints({
    ...baseOptions,
    apiFile: './fixtures/typecheckOnlyApi.ts',
    enumStyle,
    filterEndpoints: ['enumBuiltinMultipart'],
  });
  expect(compileGeneratedSource(api)).toEqual([]);

  const endpoints = instantiateEndpointQueries(api);
  const request = endpoints.enumBuiltinMultipart.query({
    body: { file: new Blob(['image'], { type: 'image/png' }), objectValue: 'a' },
  });
  expect(request.body).toBeInstanceOf(FormData);
  expect(Array.from(request.body!.entries())).toHaveLength(2);
});

test('foreign-realm blobs preserve bytes on unchanged and retyping paths', async () => {
  const api = await generateEndpoints({
    ...baseOptions,
    filterEndpoints: ['encodedMultipart'],
  });
  const ForeignBlob = createForeignRealmBlobConstructor();
  const SerializerBlob = createForeignRealmBlobConstructor();
  const appended: unknown[][] = [];
  class CollectingFormData {
    append(key: string, item: unknown) {
      appended.push([key, item]);
    }
  }
  const createFormData = instantiateCreateFormData(api, SerializerBlob, CollectingFormData);
  const readBlobBytes = async (blob: unknown) => new Uint8Array(await (blob as globalThis.Blob).arrayBuffer());

  const unchangedPayload = new Uint8Array([0, 1, 2, 127, 128, 255]);
  const unchangedForeignBlob = new ForeignBlob([unchangedPayload], { type: 'image/png' });
  expect(unchangedForeignBlob instanceof SerializerBlob).toBe(false);
  createFormData({ file: unchangedForeignBlob }, { file: ['image/png'] });
  const unchangedPart = appended.pop()?.[1] as Blob;
  expect(unchangedPart).toBe(unchangedForeignBlob);
  expect(Array.from(await readBlobBytes(unchangedPart))).toEqual(Array.from(unchangedPayload));

  const retypedPayload = new Uint8Array([255, 128, 127, 2, 1, 0]);
  const retypedForeignBlob = new ForeignBlob([retypedPayload], { type: 'application/octet-stream' });
  expect(retypedForeignBlob instanceof SerializerBlob).toBe(false);
  createFormData({ file: retypedForeignBlob }, { file: ['image/png'] });
  const retypedPart = appended.pop()?.[1] as Blob;
  expect(retypedPart).not.toBe(retypedForeignBlob);
  expect(retypedPart instanceof SerializerBlob).toBe(true);
  expect(retypedPart.type).toBe('image/png');
  expect(Array.from(await readBlobBytes(retypedPart))).toEqual(Array.from(retypedPayload));
});
