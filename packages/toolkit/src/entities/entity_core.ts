import type { Draft } from '../draftTypes'
import type {
  DraftableEntityState,
  EntityId,
  EntityStateAdapter,
  IdSelector,
  RemoveManyFilter,
  Update,
} from './models'
import {
  createSingleArgumentStateOperator,
  createStateOperator,
} from './state_adapter'
import {
  createIdLookup,
  ensureEntitiesArray,
  getCurrent,
  isRemoveManyFilter,
  selectIdValue,
  splitAddedUpdatedEntities,
} from './utils'

export interface EntityChangeRecord<Id extends EntityId> {
  added: Id[]
  updated: Id[]
  removed: Id[]
  renamed: Record<Id, Id>
}

export function createEmptyChangeRecord<
  Id extends EntityId,
>(): EntityChangeRecord<Id> {
  return {
    added: [],
    updated: [],
    removed: [],
    renamed: {} as Record<Id, Id>,
  }
}

export function createEntityCore<T, Id extends EntityId>(
  selectId: IdSelector<T, Id>,
) {
  type R = DraftableEntityState<T, Id>

  // `1` and `'1'` share a key in `entities`, so the ID in `state.ids` for an
  // entity can differ from the one used to look it up.
  function getStoredId(id: Id, entities: Record<Id, T>): Id {
    const entity = entities[id]
    const storedId = entity ? selectId(entity) : id
    return String(storedId) === String(id) ? storedId : id
  }

  function addMany(
    newEntities: readonly T[] | Record<Id, T>,
    state: R,
    changes: EntityChangeRecord<Id> = createEmptyChangeRecord(),
  ): EntityChangeRecord<Id> {
    const entities = state.entities as Record<Id, T>
    for (const entity of ensureEntitiesArray(newEntities)) {
      const key = selectIdValue(entity, selectId)
      if (!(key in entities)) {
        entities[key] = entity
        changes.added.push(key)
      }
    }
    return changes
  }

  function setMany(
    newEntities: readonly T[] | Record<Id, T>,
    state: R,
  ): EntityChangeRecord<Id> {
    const changes = createEmptyChangeRecord<Id>()
    const entities = state.entities as Record<Id, T>
    const newItems = ensureEntitiesArray(newEntities)
    let hasId: ((id: Id) => boolean) | undefined
    let added = new Set<Id>()
    const updated = new Set<Id>()

    for (const entity of newItems) {
      const id = selectIdValue(entity, selectId)
      if (id in entities) {
        hasId ??= createIdLookup(state, newItems.length)
        const storedId =
          hasId(id) && !(id in changes.renamed) ? id : getStoredId(id, entities)
        const isAdded = added.has(storedId)
        if (storedId !== id) {
          if (isAdded) {
            added = new Set(
              Array.from(added, (key) => (key === storedId ? id : key)),
            )
          } else {
            changes.renamed[storedId] = id
            updated.delete(storedId)
          }
        }
        if (!isAdded) {
          updated.add(id)
        }
      } else {
        added.add(id)
      }
      entities[id] = entity
    }

    changes.added = Array.from(added)
    changes.updated = Array.from(updated)
    return changes
  }

  // The previous entities aren't reported in `removed`. Reading `state.ids` here
  // would create a draft of it, and Immer would then search every new entity
  // for nested drafts.
  function setAll(
    newEntities: readonly T[] | Record<Id, T>,
    state: R,
  ): EntityChangeRecord<Id> {
    Object.assign(state, { ids: [], entities: {} })
    return setMany(newEntities, state)
  }

  function selectMatchingIds(where: Partial<T>, state: R): Id[] {
    const ids = getCurrent(state.ids as Id[])
    const entities = getCurrent(state.entities as Record<Id, T>)
    const whereKeys = Object.keys(where) as (keyof T)[]
    if (whereKeys.length === 0) {
      return []
    }

    return ids.filter((id) => {
      const entity = entities[id]
      return whereKeys.every((key) => entity[key] === where[key])
    })
  }

  function removeMany(
    keysOrFilter: readonly Id[] | RemoveManyFilter<T>,
    state: R,
  ): EntityChangeRecord<Id> {
    const changes = createEmptyChangeRecord<Id>()
    const keys = isRemoveManyFilter(keysOrFilter)
      ? selectMatchingIds(keysOrFilter.where, state)
      : keysOrFilter
    for (const key of keys) {
      if (key in state.entities) {
        delete (state.entities as Record<Id, T>)[key]
        changes.removed.push(key)
      }
    }

    return changes
  }

  function updateMany(
    updates: ReadonlyArray<Update<T, Id>>,
    state: R,
    changes: EntityChangeRecord<Id> = createEmptyChangeRecord(),
  ): EntityChangeRecord<Id> {
    const entities = state.entities as Record<Id, T>
    const updatesPerEntity: { [id: string]: Update<T, Id> } = {}

    for (const update of updates) {
      // Only apply updates to entities that currently exist
      if (update.id in entities) {
        // If there are multiple updates to one entity, merge them together
        updatesPerEntity[update.id] = {
          id: update.id,
          // Spreads ignore falsy values, so this works even if there isn't
          // an existing update already at this key
          changes: {
            ...updatesPerEntity[update.id]?.changes,
            ...update.changes,
          },
        }
      }
    }

    const seenAdded = new Set<Id>(changes.added)
    const seenUpdated = new Set<Id>(changes.updated)
    const preparedUpdates: Array<{ newKey: Id; updated: T }> = []

    for (const update of Object.values(updatesPerEntity)) {
      const original: T | undefined = entities[update.id]
      if (original === undefined) {
        continue
      }

      const updated: T = Object.assign({}, original, update.changes)
      const newKey = selectIdValue(updated, selectId)
      const oldKey = getStoredId(update.id, entities)

      if (newKey !== oldKey) {
        delete entities[oldKey]

        if (seenAdded.has(oldKey)) {
          // Added earlier in this call, so report the addition at its new key.
          seenAdded.delete(oldKey)
          const addedIndex = changes.added.indexOf(oldKey)
          if (seenAdded.has(newKey)) {
            changes.added.splice(addedIndex, 1)
          } else {
            changes.added[addedIndex] = newKey
            seenAdded.add(newKey)
          }
        } else {
          changes.renamed[oldKey] = newKey
          if (seenAdded.has(newKey)) {
            // The existing entity replaces one added earlier in this call.
            seenAdded.delete(newKey)
            changes.added.splice(changes.added.indexOf(newKey), 1)
          }
        }
      }

      preparedUpdates.push({ newKey, updated })
    }

    for (const { newKey, updated } of preparedUpdates) {
      entities[newKey] = updated

      if (!seenAdded.has(newKey) && !seenUpdated.has(newKey)) {
        seenUpdated.add(newKey)
        changes.updated.push(newKey)
      }
    }

    return changes
  }

  function upsertMany(
    newEntities: readonly T[] | Record<Id, T>,
    state: R,
  ): EntityChangeRecord<Id> {
    const changes = createEmptyChangeRecord<Id>()
    const [added, updated] = splitAddedUpdatedEntities<T, Id>(
      newEntities,
      selectId,
      state,
    )

    addMany(added, state, changes)
    return updateMany(updated, state, changes)
  }

  const one =
    <Arg>(many: (args: readonly Arg[], state: R) => EntityChangeRecord<Id>) =>
    (arg: Arg, state: R) =>
      many([arg], state)

  return {
    addOne: one(addMany),
    addMany,
    setOne: one(setMany),
    setMany,
    setAll,
    removeOne: one<Id>(removeMany),
    removeMany,
    updateOne: one(updateMany),
    updateMany,
    upsertOne: one(upsertMany),
    upsertMany,
  }
}

export function getRenamedIds<T, Id extends EntityId>(
  state: DraftableEntityState<T, Id>,
  renamed: Record<Id, Id>,
  selectId: IdSelector<T, Id>,
) {
  // The first occurrence determines the position. If both 1 and '1' target
  // the same key, the final entity determines which ID to keep.
  const ids = new Map<string, Id>()
  const entities = state.entities as Record<Id, T>
  for (const id of getCurrent(state.ids as Id[])) {
    const nextId = renamed[id] ?? id
    if (nextId in entities) {
      const key = String(nextId)
      ids.set(key, ids.has(key) ? selectId(entities[nextId]) : nextId)
    }
  }
  return ids.values()
}

export function removeIdsFromState<T, Id extends EntityId>(
  state: DraftableEntityState<T, Id>,
  removed: readonly Id[],
): void {
  if (removed.length > 0 && state.ids.length > 0) {
    // `entities` keys are strings, so compare ids as strings too
    const removedIds = new Set<string>(removed.map(String))
    state.ids = getCurrent(state.ids as Id[]).filter(
      (id) => !removedIds.has(String(id)),
    ) as Id[] | Draft<Id[]>
  }
}

/**
 * Builds an entity adapter where the shared core changes `state.entities`
 * and `applyChanges` updates `state.ids` from the resulting change record.
 */
export function createCoreStateAdapter<T, Id extends EntityId>(
  selectId: IdSelector<T, Id>,
  applyChanges: (
    state: DraftableEntityState<T, Id>,
    changes: EntityChangeRecord<Id>,
  ) => void,
): EntityStateAdapter<T, Id> {
  const core = createEntityCore<T, Id>(selectId)

  function operator<Arg>(
    operation: (
      arg: Arg,
      state: DraftableEntityState<T, Id>,
    ) => EntityChangeRecord<Id>,
  ) {
    return createStateOperator<T, Id, Arg>((arg, state) =>
      applyChanges(state, operation(arg, state)),
    )
  }

  const adapter = {
    removeAll: createSingleArgumentStateOperator<T, Id>((state) => {
      core.setAll([], state)
    }),
  } as Record<string, unknown>
  for (const [name, operation] of Object.entries(core)) {
    adapter[name] = operator(operation as Parameters<typeof operator>[0])
  }
  return adapter as unknown as EntityStateAdapter<T, Id>
}
