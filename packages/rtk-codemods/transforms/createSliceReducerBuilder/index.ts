import type { ExpressionKind } from 'ast-types/gen/kinds'
import type {
  ASTPath,
  JSCodeshift,
  ObjectExpression,
  ObjectProperty,
  Transform
} from 'jscodeshift'
import type { TestOptions } from 'jscodeshift/src/testUtils'

type CreatorCallRestArguments =
  | [type: 'reducer', reducer: ExpressionKind]
  | [type: 'preparedReducer', prepare: ExpressionKind, reducer: ExpressionKind]

function creatorCall(j: JSCodeshift, ...rest: CreatorCallRestArguments) {
  const [type, ...restArgs] = rest

  return j.callExpression(
    j.memberExpression(j.identifier('create'), j.identifier(type)),
    restArgs
  )
}

// Moving the object into a callback changes what these mean: a name that the
// callback's `create` parameter shadows, and `await` or `yield` outside of a
// function
function dependsOnScope(j: JSCodeshift, defNode: ObjectExpression) {
  const root = j(defNode)
  const isShadowed = root
    .find(j.Identifier, { name: 'create' })
    .some(({ name, parent }) => {
      const isPropertyName =
        (name === 'key' || name === 'property') && !parent.node.computed
      return !isPropertyName
    })
  const isInFunction = (path: ASTPath) => {
    for (let p = path; p.parent; p = p.parent) {
      // The computed key of a method is not part of its function
      if (j.Function.check(p.parent.node) && p.name !== 'key') return true
    }
    return false
  }
  return (
    isShadowed ||
    root.find(j.AwaitExpression).some((path) => !isInFunction(path)) ||
    root.find(j.YieldExpression).some((path) => !isInFunction(path))
  )
}

/**
 * Returns `undefined` if any reducer can not be converted, so that the slice is
 * left as it is instead of losing that reducer.
 */
export function reducerPropsToBuilderExpression(
  j: JSCodeshift,
  defNode: ObjectExpression
) {
  const returnedObject = j.objectExpression([])
  for (const property of defNode.properties) {
    let finalProp: ObjectProperty | undefined
    switch (property.type) {
      case 'ObjectMethod': {
        const { key, params, body } = property
        finalProp = j.objectProperty(
          key,
          creatorCall(j, 'reducer', j.arrowFunctionExpression(params, body))
        )
        break
      }
      case 'ObjectProperty': {
        const { key } = property

        switch (property.value.type) {
          case 'ObjectExpression': {
            const preparedReducerParams: {
              prepare?: ExpressionKind
              reducer?: ExpressionKind
            } = {}

            for (const objProp of property.value.properties) {
              switch (objProp.type) {
                case 'ObjectMethod': {
                  const { key, params, body } = objProp
                  if (
                    key.type === 'Identifier' &&
                    (key.name === 'reducer' || key.name === 'prepare')
                  ) {
                    preparedReducerParams[key.name] = j.arrowFunctionExpression(
                      params,
                      body
                    )
                    break
                  }
                  return undefined
                }
                case 'ObjectProperty': {
                  const { key, value } = objProp

                  let finalExpression: ExpressionKind | undefined = undefined

                  switch (value.type) {
                    case 'ArrowFunctionExpression':
                    case 'FunctionExpression':
                    case 'Identifier':
                    case 'MemberExpression':
                    case 'CallExpression': {
                      finalExpression = value
                    }
                  }

                  if (
                    key.type === 'Identifier' &&
                    (key.name === 'reducer' || key.name === 'prepare') &&
                    finalExpression
                  ) {
                    preparedReducerParams[key.name] = finalExpression
                    break
                  }
                  return undefined
                }
                default:
                  return undefined
              }
            }

            if (
              preparedReducerParams.prepare &&
              preparedReducerParams.reducer
            ) {
              finalProp = j.objectProperty(
                key,
                creatorCall(
                  j,
                  'preparedReducer',
                  preparedReducerParams.prepare,
                  preparedReducerParams.reducer
                )
              )
            } else if (preparedReducerParams.reducer) {
              finalProp = j.objectProperty(
                key,
                creatorCall(j, 'reducer', preparedReducerParams.reducer)
              )
            }
            break
          }
          case 'ArrowFunctionExpression':
          case 'FunctionExpression':
          case 'Identifier':
          case 'MemberExpression':
          case 'CallExpression': {
            const { value } = property
            finalProp = j.objectProperty(key, creatorCall(j, 'reducer', value))
            break
          }
        }
        break
      }
    }
    if (!finalProp) {
      return undefined
    }
    if ('computed' in property) {
      finalProp.computed = property.computed
    }
    returnedObject.properties.push(finalProp)
  }

  return j.arrowFunctionExpression(
    [j.identifier('create')],
    returnedObject,
    true
  )
}

const transform: Transform = (file, api) => {
  const j = api.jscodeshift

  return j(file.source)
    .find(j.CallExpression, {
      callee: { name: 'createSlice' },
      arguments: [{ type: 'ObjectExpression' }]
    })

    .filter((path) => {
      const createSliceArgsObject = path.node.arguments[0] as ObjectExpression
      return createSliceArgsObject.properties.some(
        (p) =>
          p.type === 'ObjectProperty' &&
          p.key.type === 'Identifier' &&
          p.key.name === 'reducers' &&
          p.value.type === 'ObjectExpression' &&
          !dependsOnScope(j, p.value)
      )
    })
    .forEach((path) => {
      const createSliceArgsObject = path.node.arguments[0] as ObjectExpression
      const properties: ObjectExpression['properties'] = []
      for (const p of createSliceArgsObject.properties) {
        if (
          p.type === 'ObjectProperty' &&
          p.key.type === 'Identifier' &&
          p.key.name === 'reducers' &&
          p.value.type === 'ObjectExpression'
        ) {
          const expressionStatement = reducerPropsToBuilderExpression(
            j,
            p.value
          )
          if (!expressionStatement) return
          properties.push(j.objectProperty(p.key, expressionStatement))
        } else {
          properties.push(p)
        }
      }
      j(path).replaceWith(
        j.callExpression(j.identifier('createSlice'), [
          j.objectExpression(properties)
        ])
      )
    })
    .toSource({
      arrowParensAlways: true,
      lineTerminator: '\n'
    })
}

export const parser = 'tsx' satisfies TestOptions['parser']

export default transform
