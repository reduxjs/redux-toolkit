import { copyWithStructuralSharing } from '@reduxjs/toolkit/query'

test('equal object from JSON Object', () => {
  const json = JSON.stringify({
    a: { b: { c: { d: 1, e: '2', f: true }, g: false }, h: null },
    i: null,
  })
  const objA = JSON.parse(json)
  const objB = JSON.parse(json)
  expect(objA).toStrictEqual(objB)
  expect(objA).not.toBe(objB)
  const newCopy = copyWithStructuralSharing(objA, objB)
  expect(newCopy).toBe(objA)
  expect(newCopy).not.toBe(objB)
  expect(newCopy).toStrictEqual(objB)
})

test('equal object from JSON Object', () => {
  const json = JSON.stringify({
    a: { b: { c: { d: 1, e: '2', f: true }, g: false }, h: null },
    i: null,
  })
  const objA = JSON.parse(json)
  const objB = JSON.parse(json)
  objB.a.h = 4
  expect(objA).not.toStrictEqual(objB)
  expect(objA).not.toBe(objB)
  expect(objA.a.b).toStrictEqual(objB.a.b)
  expect(objA.a.b).not.toBe(objB.a.b)

  const newCopy = copyWithStructuralSharing(objA, objB)
  expect(newCopy).not.toBe(objA)
  expect(newCopy).not.toStrictEqual(objA)
  expect(newCopy).toStrictEqual(objB)

  expect(newCopy.a.b).toBe(objA.a.b)
  expect(newCopy.a.b).not.toBe(objB.a.b)
  expect(newCopy.a.b).toStrictEqual(objB.a.b)
})

test('equal object from JSON Array', () => {
  const json = JSON.stringify([
    1,
    'a',
    { 2: 'b' },
    { 3: { 4: 'c' }, d: null },
    null,
    5,
  ])
  const objA = JSON.parse(json)
  const objB = JSON.parse(json)

  expect(objA).toStrictEqual(objB)
  expect(objA).not.toBe(objB)
  const newCopy = copyWithStructuralSharing(objA, objB)
  expect(newCopy).toBe(objA)
  expect(newCopy).not.toBe(objB)
  expect(newCopy).toStrictEqual(objB)
})

test('equal object from JSON Array', () => {
  const json = JSON.stringify([
    1,
    'a',
    { 2: 'b' },
    { 3: { 4: 'c' }, d: null },
    null,
    5,
  ])
  const objA = JSON.parse(json)
  const objB = JSON.parse(json)
  objB[2][2] = 'x'

  expect(objA).not.toStrictEqual(objB)
  expect(objA).not.toBe(objB)
  const newCopy = copyWithStructuralSharing(objA, objB)
  expect(newCopy).not.toBe(objA)
  expect(newCopy).not.toBe(objB)
  expect(newCopy).toStrictEqual(objB)

  expect(newCopy[3]).toBe(objA[3])
  expect(newCopy[3]).not.toBe(objB[3])
  expect(newCopy[3]).toStrictEqual(objB[3])

  expect(newCopy[2]).not.toBe(objA[2])
  expect(newCopy[2]).not.toBe(objB[2])
  expect(newCopy[2]).toStrictEqual(objB[2])
})

test('equal objects containing NaN preserve identity', () => {
  const objA = { a: NaN, b: { c: NaN, d: 1 } }
  const objB = { a: NaN, b: { c: NaN, d: 1 } }

  const newCopy = copyWithStructuralSharing(objA, objB)
  expect(newCopy).toBe(objA)
})

test('unequal objects containing NaN still share unchanged branches', () => {
  const objA = { a: { b: NaN }, c: 1 }
  const objB = { a: { b: NaN }, c: 2 }

  const newCopy = copyWithStructuralSharing(objA, objB)
  expect(newCopy).not.toBe(objA)
  expect(newCopy).not.toBe(objB)
  expect(newCopy.c).toBe(2)
  expect(newCopy.a).toBe(objA.a)
})

test('objects with the same key count but different keys are not treated as equal', () => {
  const objA: Record<string, unknown> = { a: '1' }
  const objB: Record<string, unknown> = { b: undefined }

  const newCopy = copyWithStructuralSharing(objA, objB)
  expect(newCopy).not.toBe(objA)
  expect(newCopy).toStrictEqual(objB)

  const nestedA = { x: { a: undefined }, y: 1 }
  const nestedB = { x: { b: undefined }, y: 1 }

  const nestedCopy = copyWithStructuralSharing(nestedA, nestedB)
  expect(nestedCopy).not.toBe(nestedA)
  expect(nestedCopy.x).not.toBe(nestedA.x)
  expect(nestedCopy).toStrictEqual(nestedB)
})

// https://github.com/TanStack/query/pull/11512
test('shares unchanged objects that have their own `constructor` field', () => {
  const objA = { team: { constructor: 'Ferrari', points: 1 }, round: 1 }
  const objB = { team: { constructor: 'Ferrari', points: 1 }, round: 2 }

  const newCopy = copyWithStructuralSharing(objA, objB)
  expect(newCopy).toEqual(objB)
  expect(newCopy.team).toBe(objA.team)
})

// https://github.com/TanStack/query/pull/10032
test('handles data nested 1000 levels deep', () => {
  const nest = () => {
    let value: Record<string, unknown> = { leaf: true }
    for (let i = 0; i < 1000; i++) value = { value }
    return value
  }
  const objA = nest()
  expect(copyWithStructuralSharing(objA, nest())).toBe(objA)
})
