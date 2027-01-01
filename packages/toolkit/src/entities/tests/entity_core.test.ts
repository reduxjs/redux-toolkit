import type {
  Comparer,
  EntityId,
  EntityState,
  EntityStateAdapter,
  IdSelector,
  RemoveManyFilter,
  Update,
} from '@reduxjs/toolkit'
import { createEntityAdapter, createNextState } from '@reduxjs/toolkit'
import { createEntityCore } from '../entity_core'
import type { DraftableEntityState } from '../models'
import { findInsertIndex } from '../sorted_state_adapter'

interface TestItem<Id extends EntityId = string> {
  id: Id
  sortKey: number
  tag: string
  revision: number
}

type MixedIdItem = { id: number | string; order: number }

const selectTestId: IdSelector<TestItem, string> = (item) => item.id
const sortByKeyThenId: Comparer<TestItem<EntityId>> = (a, b) =>
  a.sortKey - b.sortKey || String(a.id).localeCompare(String(b.id))
const sortByKeyOnly: Comparer<TestItem<EntityId>> = (a, b) =>
  a.sortKey - b.sortKey

function createPrng(seed: number) {
  let state = seed >>> 0
  return {
    nextInt(maxExclusive: number): number {
      // xorshift32
      state ^= state << 13
      state ^= state >>> 17
      state ^= state << 5
      return (state >>> 0) % maxExclusive
    },
  }
}

type TestAdapter<Id extends EntityId> = EntityStateAdapter<TestItem<Id>, Id>
type TestState<Id extends EntityId> = EntityState<TestItem<Id>, Id>
type TestStep<Id extends EntityId> = (
  adapter: TestAdapter<Id>,
  state: DraftableEntityState<TestItem<Id>, Id>,
) => DraftableEntityState<TestItem<Id>, Id>

function runTestStep<Id extends EntityId>(
  step: TestStep<Id>,
  adapter: TestAdapter<Id>,
  state: TestState<Id>,
  useImmerDraft: boolean,
): TestState<Id> {
  if (useImmerDraft) {
    return createNextState(state, (draft) => {
      step(adapter, draft)
    })
  }
  return step(adapter, state) as TestState<Id>
}

function expectConsistentIds<Id extends EntityId>(
  { ids, entities }: TestState<Id>,
  message: string,
) {
  expect(ids.map(String).sort(), message).toEqual(Object.keys(entities).sort())
  expect(
    ids.map((id) => entities[id].id),
    message,
  ).toEqual(ids)
}

/**
 * Runs 250 seeded sequences of 30 random operations against an unsorted and a
 * sorted adapter. After every step, each adapter's `ids` must match its
 * `entities`, the sorted IDs must be in order, and both adapters must hold the
 * same entities.
 */
function runRandomOperations<Id extends EntityId>(
  idPool: readonly Id[],
  comparer: Comparer<TestItem<Id>> = sortByKeyThenId,
) {
  const tagPool = ['alpha', 'beta', 'gamma', 'delta']
  const selectId: IdSelector<TestItem<Id>, Id> = (item) => item.id
  const unsorted = createEntityAdapter<TestItem<Id>, Id>({ selectId })
  const sorted = createEntityAdapter<TestItem<Id>, Id>({
    selectId,
    sortComparer: comparer,
  })

  for (let seed = 1; seed <= 250; seed++) {
    const rng = createPrng(seed * 7919)
    let revision = 0

    const pick = <V>(values: readonly V[]): V =>
      values[rng.nextInt(values.length)]
    const makeEntity = (): TestItem<Id> => ({
      id: pick(idPool),
      sortKey: rng.nextInt(15) - 5,
      tag: pick(tagPool),
      revision: ++revision,
    })
    // The sorted adapter handles more than 16 added entities differently, so
    // some batches need to be larger than that.
    const makeEntities = () =>
      Array.from(
        {
          length: rng.nextInt(4) === 0 ? 20 + rng.nextInt(20) : rng.nextInt(6),
        },
        makeEntity,
      )
    const makeIds = () =>
      Array.from({ length: rng.nextInt(5) }, () => pick(idPool))
    const makeUpdate = (): Update<TestItem<Id>, Id> => ({
      id: pick(idPool),
      changes: {
        ...(rng.nextInt(4) === 0 ? { id: pick(idPool) } : {}),
        ...(rng.nextInt(3) !== 0 ? { sortKey: rng.nextInt(15) - 5 } : {}),
        tag: pick(tagPool),
        revision: ++revision,
      },
    })

    const makeStep = (operation: number): TestStep<Id> => {
      switch (operation) {
        case 0: {
          const entity = makeEntity()
          return (adapter, state) => adapter.addOne(state, entity)
        }
        case 1: {
          const entities = makeEntities()
          return (adapter, state) => adapter.addMany(state, entities)
        }
        case 2: {
          const entity = makeEntity()
          return (adapter, state) => adapter.setOne(state, entity)
        }
        case 3: {
          const entities = makeEntities()
          return (adapter, state) => adapter.setMany(state, entities)
        }
        case 4: {
          const entities = makeEntities()
          return (adapter, state) => adapter.setAll(state, entities)
        }
        case 5: {
          const id = pick(idPool)
          return (adapter, state) => adapter.removeOne(state, id)
        }
        case 6: {
          const ids = makeIds()
          return (adapter, state) => adapter.removeMany(state, ids)
        }
        case 7: {
          const filter: RemoveManyFilter<TestItem<Id>> = {
            where: rng.nextInt(4) === 0 ? {} : { tag: pick(tagPool) },
          }
          return (adapter, state) => adapter.removeMany(state, filter)
        }
        case 8:
          return (adapter, state) => adapter.removeAll(state)
        case 9: {
          const update = makeUpdate()
          return (adapter, state) => adapter.updateOne(state, update)
        }
        case 10: {
          const updates = Array.from({ length: rng.nextInt(4) }, makeUpdate)
          return (adapter, state) => adapter.updateMany(state, updates)
        }
        case 11: {
          const entity = makeEntity()
          return (adapter, state) => adapter.upsertOne(state, entity)
        }
        default: {
          const entities = makeEntities()
          return (adapter, state) => adapter.upsertMany(state, entities)
        }
      }
    }

    let unsortedState: TestState<Id> = unsorted.getInitialState()
    let sortedState: TestState<Id> = sorted.getInitialState()

    for (let step = 0; step < 30; step++) {
      const operation = rng.nextInt(13)
      const testStep = makeStep(operation)
      const useImmerDraft = rng.nextInt(2) === 1
      const message = `seed ${seed}, step ${step}, operation ${operation}`

      unsortedState = runTestStep<Id>(
        testStep,
        unsorted,
        unsortedState,
        useImmerDraft,
      )
      sortedState = runTestStep<Id>(
        testStep,
        sorted,
        sortedState,
        useImmerDraft,
      )

      expectConsistentIds(unsortedState, message)
      expectConsistentIds(sortedState, message)
      expect(sortedState.entities, message).toEqual(unsortedState.entities)

      const sortedEntities = sorted.getSelectors().selectAll(sortedState)
      expect(sortedEntities, message).toEqual(
        sortedEntities.slice().sort(comparer),
      )
    }
  }
}

describe('entity adapter shared core', () => {
  it('returns accurate EntityChangeRecord ({ added, updated, removed, renamed }) across operations', () => {
    const core = createEntityCore<TestItem, string>(selectTestId)
    const state: EntityState<TestItem, string> = { ids: [], entities: {} }

    const addChanges = core.addMany(
      [
        { id: 'a', sortKey: 2, tag: 'x', revision: 1 },
        { id: 'b', sortKey: 1, tag: 'y', revision: 1 },
        { id: 'a', sortKey: 99, tag: 'dup', revision: 2 },
      ],
      state,
    )
    state.ids.push(...addChanges.added)
    expect(addChanges).toEqual({
      added: ['a', 'b'],
      updated: [],
      removed: [],
      renamed: {},
    })

    const setChanges = core.setMany(
      [
        { id: 'b', sortKey: 10, tag: 'y', revision: 2 },
        { id: 'c', sortKey: 5, tag: 'z', revision: 1 },
        { id: 'c', sortKey: 6, tag: 'z', revision: 2 },
      ],
      state,
    )
    state.ids.push(...setChanges.added)
    expect(setChanges).toEqual({
      added: ['c'],
      updated: ['b'],
      removed: [],
      renamed: {},
    })

    const updateChanges = core.updateMany(
      [
        { id: 'a', changes: { tag: 'x2' } },
        { id: 'b', changes: { id: 'd', sortKey: 3 } },
        { id: 'missing', changes: { tag: 'none' } },
      ],
      state,
    )
    expect(updateChanges).toEqual({
      added: [],
      updated: ['a', 'd'],
      removed: [],
      renamed: { b: 'd' },
    })
    expect(state.entities.a?.tag).toBe('x2')
    expect(state.entities.b).toBeUndefined()
    expect(state.entities.d).toMatchObject({ id: 'd', sortKey: 3 })
    state.ids = ['a', 'd', 'c']

    const upsertChanges = core.upsertMany(
      [
        { id: 'a', sortKey: 20, tag: 'x3', revision: 3 },
        { id: 'e', sortKey: 0, tag: 'new', revision: 1 },
      ],
      state,
    )
    state.ids.push(...upsertChanges.added)
    expect(upsertChanges).toEqual({
      added: ['e'],
      updated: ['a'],
      removed: [],
      renamed: {},
    })

    const removeChanges = core.removeMany(['c', 'missing'], state)
    expect(removeChanges).toEqual({
      added: [],
      updated: [],
      removed: ['c'],
      renamed: {},
    })
    state.ids = state.ids.filter((id) => id !== 'c')

    const setAllChanges = core.setAll(
      [{ id: 'a', sortKey: 1, tag: 'kept', revision: 4 }],
      state,
    )
    expect(state.entities).toEqual({
      a: { id: 'a', sortKey: 1, tag: 'kept', revision: 4 },
    })
    expect(setAllChanges).toEqual({
      added: ['a'],
      updated: [],
      removed: [],
      renamed: {},
    })
  })

  // A small ID pool makes operations hit existing entities often. The larger
  // pools leave enough new IDs for batches that add more than 16 entities.
  it('keeps IDs, sort order and entities consistent across random operations with string IDs', () => {
    runRandomOperations(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'])
  })

  it('keeps IDs, sort order and entities consistent across random operations with numeric IDs', () => {
    runRandomOperations(Array.from({ length: 80 }, (_, i) => i))
  })

  it('keeps IDs, sort order and entities consistent across random operations when the comparer has ties', () => {
    runRandomOperations(
      Array.from({ length: 80 }, (_, i) => `id-${i}`),
      sortByKeyOnly,
    )
  })

  it('keeps findInsertIndex exported and consistent', () => {
    const items = [{ v: 1 }, { v: 3 }, { v: 5 }]
    expect(findInsertIndex(items, { v: 4 }, (a, b) => a.v - b.v)).toBe(2)
  })

  it('handles chained and swapped ID renames consistently across unsorted and sorted adapters', () => {
    const unsorted = createEntityAdapter({ selectId: selectTestId })
    const sorted = createEntityAdapter({
      selectId: selectTestId,
      sortComparer: sortByKeyThenId,
    })

    const initialItems: TestItem[] = [
      { id: 'a', sortKey: 10, tag: 'first', revision: 1 },
      { id: 'b', sortKey: 20, tag: 'second', revision: 1 },
    ]

    // Chained rename in one batch: a -> b and b -> c
    const uChained = unsorted.updateMany(
      unsorted.getInitialState(undefined, initialItems),
      [
        { id: 'a', changes: { id: 'b', sortKey: 30 } },
        { id: 'b', changes: { id: 'c', sortKey: 5 } },
      ],
    )
    const sChained = sorted.updateMany(
      sorted.getInitialState(undefined, initialItems),
      [
        { id: 'a', changes: { id: 'b', sortKey: 30 } },
        { id: 'b', changes: { id: 'c', sortKey: 5 } },
      ],
    )

    expect(uChained.ids).toEqual(['b', 'c'])
    expect(sChained.ids).toEqual(['c', 'b'])
    expect(uChained.entities).toEqual(sChained.entities)
    expect(uChained.entities).toEqual({
      b: { id: 'b', sortKey: 30, tag: 'first', revision: 1 },
      c: { id: 'c', sortKey: 5, tag: 'second', revision: 1 },
    })

    // Swapped IDs in one batch: a -> b and b -> a
    const uSwapped = unsorted.updateMany(
      unsorted.getInitialState(undefined, initialItems),
      [
        { id: 'a', changes: { id: 'b' } },
        { id: 'b', changes: { id: 'a' } },
      ],
    )
    const sSwapped = sorted.updateMany(
      sorted.getInitialState(undefined, initialItems),
      [
        { id: 'a', changes: { id: 'b' } },
        { id: 'b', changes: { id: 'a' } },
      ],
    )

    expect(uSwapped.ids).toEqual(['b', 'a'])
    expect(sSwapped.ids).toEqual(['b', 'a'])
    expect(uSwapped.entities).toEqual(sSwapped.entities)
    expect(uSwapped.entities).toEqual({
      b: { id: 'b', sortKey: 10, tag: 'first', revision: 1 },
      a: { id: 'a', sortKey: 20, tag: 'second', revision: 1 },
    })
  })

  it('keeps IDs consistent when an upsert renames an entity onto or away from a key it adds', () => {
    type Prefixed = { id?: string; prefix?: string; sortKey?: number }
    const selectId = (e: Prefixed) => (e.prefix ?? '') + (e.id ?? '')
    const unsorted = createEntityAdapter<Prefixed, string>({ selectId })
    const sorted = createEntityAdapter<Prefixed, string>({
      selectId,
      sortComparer: (a, b) => (a.sortKey ?? 0) - (b.sortKey ?? 0),
    })

    for (const adapter of [unsorted, sorted]) {
      // `{ prefix: 'a' }` updates `a`, which renames it onto the `aa` added
      // earlier in the same call
      const ontoAdded = adapter.upsertMany(
        adapter.getInitialState(undefined, [{ id: 'a' }]),
        [{ id: 'aa' }, { prefix: 'a' }],
      )
      expect(ontoAdded.ids).toEqual(['aa'])
      expect(ontoAdded.entities).toEqual({ aa: { id: 'a', prefix: 'a' } })

      // `a` is added and then renamed to `aa` in the same call
      const addedThenRenamed = adapter.upsertMany(adapter.getInitialState(), [
        { id: 'a' },
        { prefix: 'a' },
      ])
      expect(addedThenRenamed.ids).toEqual(['aa'])
      expect(addedThenRenamed.entities).toEqual({
        aa: { id: 'a', prefix: 'a' },
      })
    }
  })

  describe.each([
    ['unsorted', undefined],
    ['sorted', (a: MixedIdItem, b: MixedIdItem) => a.order - b.order],
  ])('%s adapter when 1 and "1" are both used', (_, sortComparer) => {
    const adapter = createEntityAdapter<MixedIdItem>({ sortComparer })
    const other = { id: 5, order: 0 }
    const numeric = { id: 1, order: 1 }
    const string = { id: '1', order: 2 }
    const empty = adapter.getInitialState()
    const existing = adapter.setAll(empty, [other, numeric])

    it.each([
      ['setAll', adapter.setAll(existing, [numeric, string]), ['1']],
      [
        'setAll, back to the first ID',
        adapter.setAll(empty, [numeric, string, numeric]),
        [1],
      ],
      ['setMany', adapter.setMany(empty, [numeric, string]), ['1']],
      [
        'setMany over an existing entity',
        adapter.setMany(existing, [string]),
        [5, '1'],
      ],
      [
        'setMany over an existing entity, back to the first ID',
        adapter.setMany(existing, [string, numeric]),
        [5, 1],
      ],
      ['setOne', adapter.setOne(existing, string), [5, '1']],
      [
        'updateOne that changes the ID',
        adapter.updateOne(existing, { id: '1', changes: { id: '1' } }),
        [5, '1'],
      ],
      [
        'updateOne onto an existing numeric ID using a string',
        adapter.updateOne(existing, { id: 5, changes: { id: '1' } }),
        ['1'],
      ],
      [
        'updateOne onto an earlier ID using a string',
        adapter.updateOne(existing, { id: 1, changes: { id: '5' } }),
        ['5'],
      ],
      [
        'updateMany onto the same key with different ID types',
        adapter.updateMany(existing, [
          { id: 1, changes: { id: '2' } },
          { id: 5, changes: { id: 2 } },
        ]),
        [2],
      ],
      [
        'updateOne that keeps the ID',
        adapter.updateOne(existing, { id: '1', changes: { order: 3 } }),
        [5, 1],
      ],
      [
        'upsertMany',
        adapter.upsertMany(empty, [numeric, string, string]),
        ['1'],
      ],
      [
        'upsertMany, once per ID type',
        adapter.upsertMany(empty, [numeric, string]),
        ['1'],
      ],
      ['upsertOne', adapter.upsertOne(existing, string), [5, '1']],
    ])('stores the ID of the final entity: %s', (_name, state, ids) => {
      expect(state.ids).toEqual(ids)
      expect(state.ids).toEqual(state.ids.map((id) => state.entities[id].id))
    })

    it('applies an upsert whose ID has a different type than the stored one', () => {
      expect(adapter.upsertOne(existing, string).entities[1]).toEqual(string)
      expect(adapter.upsertMany(empty, [numeric, string]).entities[1]).toEqual(
        string,
      )
    })
  })
})
