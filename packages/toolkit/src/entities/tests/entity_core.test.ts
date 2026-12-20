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
import type { Draft } from '../../draftTypes'
import { createEntityCore } from '../entity_core'
import type { DraftableEntityState } from '../models'
import { findInsertIndex, insert } from '../sorted_state_adapter'
import {
  createSingleArgumentStateOperator,
  createStateOperator,
} from '../state_adapter'
import {
  ensureEntitiesArray,
  getCurrent,
  isRemoveManyFilter,
  selectIdValue,
  splitAddedUpdatedEntities,
} from '../utils'

interface TestItem<Id extends EntityId = string> {
  id: Id
  sortKey: number
  tag: string
  revision: number
}

const selectTestId: IdSelector<TestItem, string> = (item) => item.id
const sortByKeyThenId: Comparer<TestItem<EntityId>> = (a, b) =>
  a.sortKey - b.sortKey || String(a.id).localeCompare(String(b.id))
const sortByKeyOnly: Comparer<TestItem<EntityId>> = (a, b) =>
  a.sortKey - b.sortKey

/**
 * Copy of the unsorted adapter from before the shared core, so the
 * differential test can compare random operation sequences against the
 * previous behavior.
 */
function createReferenceUnsortedAdapter<T, Id extends EntityId>(
  selectId: IdSelector<T, Id>,
): EntityStateAdapter<T, Id> {
  type R = DraftableEntityState<T, Id>

  function addOneMutably(entity: T, state: R): void {
    const key = selectIdValue(entity, selectId)
    if (key in state.entities) return
    state.ids.push(key as Id & Draft<Id>)
    ;(state.entities as Record<Id, T>)[key] = entity
  }

  function addManyMutably(
    newEntities: readonly T[] | Record<Id, T>,
    state: R,
  ): void {
    for (const entity of ensureEntitiesArray(newEntities)) {
      addOneMutably(entity, state)
    }
  }

  function setOneMutably(entity: T, state: R): void {
    const key = selectIdValue(entity, selectId)
    if (!(key in state.entities)) {
      state.ids.push(key as Id & Draft<Id>)
    }
    ;(state.entities as Record<Id, T>)[key] = entity
  }

  function setManyMutably(
    newEntities: readonly T[] | Record<Id, T>,
    state: R,
  ): void {
    for (const entity of ensureEntitiesArray(newEntities)) {
      setOneMutably(entity, state)
    }
  }

  function setAllMutably(
    newEntities: readonly T[] | Record<Id, T>,
    state: R,
  ): void {
    state.ids = []
    state.entities = {} as Record<Id, T>
    setManyMutably(newEntities, state)
  }

  function selectMatchingIds(where: Partial<T>, state: R): Id[] {
    const ids = getCurrent(state.ids as Id[])
    const entities = getCurrent(state.entities as Record<Id, T>)
    const whereKeys = Object.keys(where) as (keyof T)[]
    if (whereKeys.length === 0) return []
    return ids.filter((id) => {
      const entity = entities[id]
      return whereKeys.every((key) => entity[key] === where[key])
    })
  }

  function removeManyMutably(
    keysOrFilter: readonly Id[] | RemoveManyFilter<T>,
    state: R,
  ): void {
    const keys = isRemoveManyFilter(keysOrFilter)
      ? selectMatchingIds(keysOrFilter.where, state)
      : keysOrFilter
    const removedIds = new Set<string>()
    for (const key of keys) {
      if (key in state.entities) {
        delete (state.entities as Record<Id, T>)[key]
        removedIds.add(String(key))
      }
    }
    if (removedIds.size > 0) {
      state.ids = getCurrent(state.ids as Id[]).filter(
        (id) => !removedIds.has(String(id)),
      ) as Id[] | Draft<Id[]>
    }
  }

  function removeOneMutably(key: Id, state: R): void {
    removeManyMutably([key], state)
  }

  function removeAllMutably(state: R): void {
    Object.assign(state, { ids: [], entities: {} })
  }

  function takeNewKey(
    keys: { [id: string]: Id },
    update: Update<T, Id>,
    state: R,
  ): boolean {
    const original: T | undefined = (state.entities as Record<Id, T>)[update.id]
    if (original === undefined) return false
    const updated: T = Object.assign({}, original, update.changes)
    const newKey = selectIdValue(updated, selectId)
    const hasNewKey = newKey !== update.id
    if (hasNewKey) {
      keys[update.id] = newKey
      delete (state.entities as Record<Id, T>)[update.id]
    }
    ;(state.entities as Record<Id, T>)[newKey] = updated
    return hasNewKey
  }

  function updateManyMutably(
    updates: ReadonlyArray<Update<T, Id>>,
    state: R,
  ): void {
    const newKeys: { [id: string]: Id } = {}
    const updatesPerEntity: { [id: string]: Update<T, Id> } = {}
    updates.forEach((update) => {
      if (update.id in state.entities) {
        updatesPerEntity[update.id] = {
          id: update.id,
          changes: {
            ...updatesPerEntity[update.id]?.changes,
            ...update.changes,
          },
        }
      }
    })
    updates = Object.values(updatesPerEntity)
    if (updates.length > 0) {
      const didMutateIds =
        updates.filter((update) => takeNewKey(newKeys, update, state)).length >
        0
      if (didMutateIds) {
        const ids = new Set<Id>()
        for (const id of state.ids as Id[]) {
          const newId = newKeys[id] ?? id
          if (newId in state.entities) {
            ids.add(newId)
          }
        }
        state.ids = Array.from(ids)
      }
    }
  }

  function updateOneMutably(update: Update<T, Id>, state: R): void {
    updateManyMutably([update], state)
  }

  function upsertManyMutably(
    newEntities: readonly T[] | Record<Id, T>,
    state: R,
  ): void {
    const [added, updated] = splitAddedUpdatedEntities<T, Id>(
      newEntities,
      selectId,
      state,
    )
    addManyMutably(added, state)
    updateManyMutably(updated, state)
  }

  function upsertOneMutably(entity: T, state: R): void {
    upsertManyMutably([entity], state)
  }

  return {
    removeAll: createSingleArgumentStateOperator(removeAllMutably),
    addOne: createStateOperator(addOneMutably),
    addMany: createStateOperator(addManyMutably),
    setOne: createStateOperator(setOneMutably),
    setMany: createStateOperator(setManyMutably),
    setAll: createStateOperator(setAllMutably),
    updateOne: createStateOperator(updateOneMutably),
    updateMany: createStateOperator(updateManyMutably),
    upsertOne: createStateOperator(upsertOneMutably),
    upsertMany: createStateOperator(upsertManyMutably),
    removeOne: createStateOperator(removeOneMutably),
    removeMany: createStateOperator(removeManyMutably),
  }
}

/**
 * Copy of the sorted adapter from before the shared core.
 */
function createReferenceSortedAdapter<T, Id extends EntityId>(
  selectId: IdSelector<T, Id>,
  comparer: Comparer<T>,
): EntityStateAdapter<T, Id> {
  type R = DraftableEntityState<T, Id>
  const { removeOne, removeMany, removeAll } =
    createReferenceUnsortedAdapter(selectId)

  function areArraysEqual(a: readonly unknown[], b: readonly unknown[]) {
    if (a.length !== b.length) return false
    for (let i = 0; i < a.length; i++) {
      if (a[i] !== b[i]) return false
    }
    return true
  }

  function mergeFunction(
    state: R,
    addedItems: readonly T[],
    appliedUpdates?: boolean,
    replacedIds?: boolean,
  ): void {
    const currentEntities = getCurrent(state.entities)
    const currentIds = getCurrent(state.ids as Id[])
    const stateEntities = state.entities as Record<Id, T>

    let ids: Iterable<Id> = currentIds
    if (replacedIds) {
      ids = new Set(currentIds)
    }

    let sortedEntities: T[] = []
    for (const id of ids) {
      const entity = currentEntities[id]
      if (entity) {
        sortedEntities.push(entity)
      }
    }
    const wasPreviouslyEmpty = sortedEntities.length === 0

    for (const item of addedItems) {
      stateEntities[selectId(item)] = item
      if (!wasPreviouslyEmpty) {
        insert(sortedEntities, item, comparer)
      }
    }

    if (wasPreviouslyEmpty) {
      sortedEntities = addedItems.slice().sort(comparer)
    } else if (appliedUpdates) {
      sortedEntities.sort(comparer)
    }

    const newSortedIds = sortedEntities.map(selectId)
    if (!areArraysEqual(currentIds, newSortedIds)) {
      state.ids = newSortedIds
    }
  }

  function addManyMutably(
    newEntities: readonly T[] | Record<Id, T>,
    state: R,
    existingIds?: Id[],
  ): void {
    newEntities = ensureEntitiesArray(newEntities)
    const existingKeys = new Set<Id>(
      existingIds ?? getCurrent(state.ids as Id[]),
    )
    const addedKeys = new Set<Id>()
    const models = newEntities.filter((model) => {
      const modelId = selectIdValue(model, selectId)
      const notAdded = !addedKeys.has(modelId)
      if (notAdded) addedKeys.add(modelId)
      return !existingKeys.has(modelId) && notAdded
    })
    if (models.length !== 0) {
      mergeFunction(state, models)
    }
  }

  function addOneMutably(entity: T, state: R): void {
    addManyMutably([entity], state)
  }

  function setManyMutably(
    newEntities: readonly T[] | Record<Id, T>,
    state: R,
  ): void {
    const deduplicatedEntities = {} as Record<Id, T>
    newEntities = ensureEntitiesArray(newEntities)
    if (newEntities.length !== 0) {
      for (const item of newEntities) {
        const entityId = selectId(item)
        deduplicatedEntities[entityId] = item
        delete (state.entities as Record<Id, T>)[entityId]
      }
      newEntities = ensureEntitiesArray(deduplicatedEntities)
      mergeFunction(state, newEntities)
    }
  }

  function setOneMutably(entity: T, state: R): void {
    setManyMutably([entity], state)
  }

  function setAllMutably(
    newEntities: readonly T[] | Record<Id, T>,
    state: R,
  ): void {
    newEntities = ensureEntitiesArray(newEntities)
    state.entities = {} as Record<Id, T>
    state.ids = []
    setManyMutably(newEntities, state)
  }

  function updateManyMutably(
    updates: ReadonlyArray<Update<T, Id>>,
    state: R,
  ): void {
    let appliedUpdates = false
    let replacedIds = false
    const updatesPerEntity: { [id: string]: Update<T, Id> } = {}
    for (const update of updates) {
      if (update.id in (state.entities as Record<Id, T>)) {
        updatesPerEntity[update.id] = {
          id: update.id,
          changes: {
            ...updatesPerEntity[update.id]?.changes,
            ...update.changes,
          },
        }
      }
    }
    for (const update of Object.values(updatesPerEntity) as Update<T, Id>[]) {
      const entity: T | undefined = (state.entities as Record<Id, T>)[update.id]
      if (!entity) continue
      appliedUpdates = true
      Object.assign(entity, update.changes)
      const newId = selectId(entity)
      if (update.id !== newId) {
        replacedIds = true
        delete (state.entities as Record<Id, T>)[update.id]
        const oldIndex = (state.ids as Id[]).indexOf(update.id)
        state.ids[oldIndex] = newId
        ;(state.entities as Record<Id, T>)[newId] = entity
      }
    }
    if (appliedUpdates) {
      mergeFunction(state, [], appliedUpdates, replacedIds)
    }
  }

  function updateOneMutably(update: Update<T, Id>, state: R): void {
    updateManyMutably([update], state)
  }

  function upsertManyMutably(
    newEntities: readonly T[] | Record<Id, T>,
    state: R,
  ): void {
    const [added, updated, existingIdsArray] = splitAddedUpdatedEntities<T, Id>(
      newEntities,
      selectId,
      state,
    )
    if (added.length) {
      addManyMutably(added, state, existingIdsArray)
    }
    if (updated.length) {
      updateManyMutably(updated, state)
    }
  }

  function upsertOneMutably(entity: T, state: R): void {
    upsertManyMutably([entity], state)
  }

  return {
    removeOne,
    removeMany,
    removeAll,
    addOne: createStateOperator(addOneMutably),
    updateOne: createStateOperator(updateOneMutably),
    upsertOne: createStateOperator(upsertOneMutably),
    setOne: createStateOperator(setOneMutably),
    setMany: createStateOperator(setManyMutably),
    setAll: createStateOperator(setAllMutably),
    addMany: createStateOperator(addManyMutably),
    updateMany: createStateOperator(updateManyMutably),
    upsertMany: createStateOperator(upsertManyMutably),
  }
}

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

/**
 * Runs 250 seeded sequences of 30 random operations against the current
 * unsorted and sorted adapters and the copies of the previous ones, and
 * checks that each pair ends up with equal state after every step.
 */
function runDifferentialTest<Id extends EntityId>(
  idPool: readonly Id[],
  comparer: Comparer<TestItem<Id>> = sortByKeyThenId,
  tiesMayDiffer = false,
) {
  const tagPool = ['alpha', 'beta', 'gamma', 'delta']
  const selectId: IdSelector<TestItem<Id>, Id> = (item) => item.id
  const unsorted = createEntityAdapter({ selectId })
  const adapterPairs: [TestAdapter<Id>, TestAdapter<Id>][] = [
    [unsorted, createReferenceUnsortedAdapter(selectId)],
    [
      createEntityAdapter({ selectId, sortComparer: comparer }),
      createReferenceSortedAdapter(selectId, comparer),
    ],
  ]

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
    const makeEntities = () =>
      Array.from({ length: rng.nextInt(6) }, makeEntity)
    const makeIds = () =>
      Array.from({ length: rng.nextInt(5) }, () => pick(idPool))
    const makeUpdate = (id: Id, newId: Id): Update<TestItem<Id>, Id> => ({
      id,
      changes: {
        ...(newId !== id ? { id: newId } : {}),
        ...(rng.nextInt(3) !== 0 ? { sortKey: rng.nextInt(15) - 5 } : {}),
        tag: pick(tagPool),
        revision: ++revision,
      },
    })

    // Payloads are copied for every adapter call, because the previous sorted
    // adapter mutated entity objects in place.
    const makeStep = (operation: number): TestStep<Id> => {
      switch (operation) {
        case 0: {
          const entity = makeEntity()
          return (adapter, state) =>
            adapter.addOne(state, structuredClone(entity))
        }
        case 1: {
          const entities = makeEntities()
          return (adapter, state) =>
            adapter.addMany(state, structuredClone(entities))
        }
        case 2: {
          const entity = makeEntity()
          return (adapter, state) =>
            adapter.setOne(state, structuredClone(entity))
        }
        case 3: {
          const entities = makeEntities()
          return (adapter, state) =>
            adapter.setMany(state, structuredClone(entities))
        }
        case 4: {
          const entities = makeEntities()
          return (adapter, state) =>
            adapter.setAll(state, structuredClone(entities))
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
          const id = pick(idPool)
          const update = makeUpdate(
            id,
            rng.nextInt(4) === 0 ? pick(idPool) : id,
          )
          return (adapter, state) =>
            adapter.updateOne(state, structuredClone(update))
        }
        case 10: {
          const updates: Update<TestItem<Id>, Id>[] = []
          // The previous adapters applied renames one at a time, so chained
          // renames in one batch (a -> b, b -> c) depended on update order.
          // Keep renamed IDs out of the rest of the batch.
          const usedIds = new Set<Id>()
          const renamedIds = new Set<Id>()
          for (let i = rng.nextInt(4); i > 0; i--) {
            const id = pick(idPool)
            const newId = rng.nextInt(4) === 0 ? pick(idPool) : id
            if (renamedIds.has(id)) continue
            if (newId !== id && !usedIds.has(id) && !usedIds.has(newId)) {
              renamedIds.add(id).add(newId)
              usedIds.add(newId)
              updates.push(makeUpdate(id, newId))
            } else {
              updates.push(makeUpdate(id, id))
            }
            usedIds.add(id)
          }
          return (adapter, state) =>
            adapter.updateMany(state, structuredClone(updates))
        }
        case 11: {
          const entity = makeEntity()
          return (adapter, state) =>
            adapter.upsertOne(state, structuredClone(entity))
        }
        default: {
          const entities = makeEntities()
          return (adapter, state) =>
            adapter.upsertMany(state, structuredClone(entities))
        }
      }
    }

    let states = adapterPairs.map(() => [
      unsorted.getInitialState(),
      unsorted.getInitialState(),
    ])

    for (let step = 0; step < 30; step++) {
      const operation = rng.nextInt(13)
      const testStep = makeStep(operation)
      const useImmerDraft = rng.nextInt(2) === 1
      states = adapterPairs.map((adapters, pairIndex) => {
        const [current, previous] = adapters.map((adapter, i) =>
          runTestStep(testStep, adapter, states[pairIndex][i], useImmerDraft),
        )
        const message = `seed ${seed}, step ${step}, operation ${operation}`
        if (!tiesMayDiffer || pairIndex === 0) {
          expect(current, message).toEqual(previous)
          return [current, previous]
        }
        // The previous sorted adapter moved entities passed to setOne/setMany
        // after equal entities, while updates keep their position, so only
        // the contents and the sort order are compared.
        expect(current.entities, message).toEqual(previous.entities)
        expect([...current.ids].sort(), message).toEqual(
          [...previous.ids].sort(),
        )
        const sorted = current.ids.map((id) => current.entities[id]!)
        expect(sorted, message).toEqual(sorted.slice().sort(comparer))
        return [current, previous]
      })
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
    expect(setAllChanges).toEqual({
      added: ['a'],
      updated: [],
      removed: ['a', 'd', 'e'],
      renamed: {},
    })
  })

  it('matches the previous adapters on random operation sequences with string IDs', () => {
    runDifferentialTest(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'])
  })

  it('matches the previous adapters on random operation sequences with numeric IDs', () => {
    runDifferentialTest([0, 1, 2, 3, 4, 5, 6, 7, 8, 9])
  })

  it('matches the previous adapters when the comparer has ties', () => {
    runDifferentialTest(['a', 'b', 'c', 'd', 'e', 'f'], sortByKeyOnly, true)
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
})
