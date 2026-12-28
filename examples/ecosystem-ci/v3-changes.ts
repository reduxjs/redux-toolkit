import type { AppChanges } from './types'

/**
 * The edits each app needs on 3.0 beyond renaming `extraReducers`. Use with
 * `--rename-extra-reducers --app-changes v3-changes.ts`.
 */

const swap = (from: string, to: string) => (source: string) => {
  if (source.split(from).length !== 2)
    throw new Error(`Expected exactly one match for: ${from}`)
  return source.replace(from, () => to)
}

/** Zetkin's lint rule wants sorted keys, so the renamed option has to move below `reducers`. */
function moveRespondToLast(source: string) {
  const start = source.search(/^  respondTo:/m)
  const end = start + source.slice(start).search(/^  initialState\b/m)
  const close = end + source.slice(end).search(/^\}\);/m)
  if (start < 0 || end <= start || close <= end)
    throw new Error('Unexpected slice layout')
  return (
    source.slice(0, start) +
    source.slice(end, close) +
    source.slice(start, end) +
    source.slice(close)
  )
}

export const changes: AppChanges = {
  flipt: [
    {
      file: 'ui/jest.config.ts',
      edit: swap(
        "testPathIgnorePatterns: ['/node_modules/', 'tests']",
        "testPathIgnorePatterns: ['/node_modules/', 'tests'],\n  transform: { '\\\\.m?[jt]sx?$': 'babel-jest' },\n  transformIgnorePatterns: ['/node_modules/(?!@reduxjs/toolkit/)']",
      ),
    },
  ],
  'mattermost-boards': [
    {
      file: 'webapp/package.json',
      edit: swap('"^.+\\\\.(t|j)sx?$"', '"^.+\\\\.m?(t|j)sx?$"'),
    },
    {
      file: 'webapp/package.json',
      edit: swap('(?!(react-dnd|', '(?!(@reduxjs/toolkit|react-dnd|'),
    },
  ],
  'cryostat-web': [
    {
      file: 'jest.config.js',
      edit: swap(
        '"^.+\\\\.(ts|tsx)$": "ts-jest"',
        '"^.+\\\\.(ts|tsx|mjs)$": "ts-jest"',
      ),
    },
    {
      file: 'jest.config.js',
      edit: swap('(?!@patternfly|', '(?!@reduxjs/toolkit|@patternfly|'),
    },
  ],
  zetkin: [
    {
      file: 'jest.config.js',
      edit: swap(
        "    '^.+\\\\.tsx?$': ['babel-jest', { configFile: './.babelrc.jest.json' }],\n  },",
        "    '^.+\\\\.(tsx?|mjs)$': ['babel-jest', { configFile: './.babelrc.jest.json' }],\n  },\n  transformIgnorePatterns: ['/node_modules/(?!@reduxjs/toolkit/)'],",
      ),
    },
    ...['breadcrumbs', 'surveys', 'tags', 'views'].map((feature) => ({
      file: `src/features/${feature}/store.ts`,
      edit: moveRespondToLast,
    })),
  ],
  'koku-ui': [
    {
      file: 'apps/koku-ui-hccm/jest.config.js',
      edit: swap("'^.+\\\\.(ts|js)x?$'", "'^.+\\\\.m?(ts|js)x?$'"),
    },
    {
      file: 'jest.config.base.js',
      edit: swap(
        '(?!(@patternfly/react-core/src|',
        '(?!(@reduxjs/toolkit|@patternfly/react-core/src|',
      ),
    },
  ],
  threechest: [
    {
      file: 'src/store/storeUtil.ts',
      edit: (source) =>
        swap(
          '  creators:',
          '  immutability: immerAdapter,\n  creators:',
        )(
          swap(
            'buildCreateSlice }',
            'buildCreateSlice, immerAdapter }',
          )(source),
        ),
    },
  ],
  albaplayer: [
    {
      file: 'client/src/store/createAppSlice.ts',
      edit: (source) =>
        swap(
          '  creators:',
          '  immutability: immerAdapter,\n  creators:',
        )(
          swap(
            'buildCreateSlice }',
            'buildCreateSlice, immerAdapter }',
          )(source),
        ),
    },
  ],
  'mpc-autofill': [
    {
      file: 'frontend/tsconfig.json',
      edit: swap('"moduleResolution": "node"', '"moduleResolution": "bundler"'),
    },
    {
      file: 'frontend/src/common/types.ts',
      edit: (source) =>
        swap(
          '  creators: {',
          '  immutability: immerAdapter,\n  creators: {',
        )(
          swap(
            '  createAsyncThunk,\n}',
            '  createAsyncThunk,\n  immerAdapter,\n}',
          )(source),
        ),
    },
    {
      file: 'frontend/jest.config.mjs',
      edit: swap('(?!(until-async)|', '(?!(@reduxjs/toolkit)|(until-async)|'),
    },
  ],
}
