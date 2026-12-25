import type { ExpressionKind, SpreadElementKind } from 'ast-types/gen/kinds'
import type {
  ASTPath,
  ExpressionStatement,
  JSCodeshift,
  ObjectExpression,
  ObjectMethod,
  ObjectProperty,
  Transform
} from 'jscodeshift'
import type { TestOptions } from 'jscodeshift/src/testUtils'

function wrapInAddCaseExpression(
  j: JSCodeshift,
  addCaseArgs: (ExpressionKind | SpreadElementKind)[]
) {
  const identifier = j.identifier('builder')
  return j.expressionStatement(
    j.callExpression(
      j.memberExpression(identifier, j.identifier('addCase'), false),
      addCaseArgs
    )
  )
}

// A spread has no `addCase` equivalent, so objects that contain one are left
// for the user to convert, instead of losing the spread reducers
function hasSpread(defNode: ObjectExpression) {
  return defNode.properties.some(
    (property) =>
      property.type === 'SpreadElement' || property.type === 'SpreadProperty'
  )
}

// Moving the object into a callback changes what these mean: a name that the
// callback's `builder` parameter shadows, and `await` or `yield` outside of a
// function
function dependsOnScope(j: JSCodeshift, defNode: ObjectExpression) {
  const root = j(defNode)
  const isShadowed = root
    .find(j.Identifier, { name: 'builder' })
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

// `{ increment: reducer }` handles the action type "increment", while
// `{ [increment]: reducer }` handles the value of `increment`
function getActionType(
  j: JSCodeshift,
  { key, computed }: ObjectMethod | ObjectProperty
) {
  if (key.type === 'NumericLiteral') return j.stringLiteral(String(key.value))
  return !computed && key.type === 'Identifier'
    ? j.stringLiteral(key.name)
    : key
}

export function reducerPropsToBuilderExpression(
  j: JSCodeshift,
  defNode: ObjectExpression
) {
  const caseExpressions: ExpressionStatement[] = []
  for (const property of defNode.properties) {
    let addCaseArgs: (ExpressionKind | SpreadElementKind)[] = []
    switch (property.type) {
      case 'ObjectMethod': {
        const { params, body } = property
        if (body) {
          addCaseArgs = [
            getActionType(j, property),
            j.arrowFunctionExpression(params, body)
          ]
        }
        break
      }
      case 'ObjectProperty': {
        const { value } = property
        const actionType = getActionType(j, property)

        switch (value.type) {
          case 'ArrowFunctionExpression':
          case 'FunctionExpression': {
            const { params, body } = value
            if (body) {
              addCaseArgs = [
                actionType,
                j.arrowFunctionExpression(params, body)
              ]
            }
            break
          }
          default: {
            // `addCase` accepts any expression that evaluates to a reducer
            addCaseArgs = [actionType, value as ExpressionKind]
          }
        }
      }
    }
    if (!addCaseArgs.length) {
      continue
    }
    caseExpressions.push(wrapInAddCaseExpression(j, addCaseArgs))
  }

  return j.arrowFunctionExpression(
    [j.identifier('builder')],
    j.blockStatement(caseExpressions)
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
          p.key.name === 'extraReducers' &&
          p.value.type === 'ObjectExpression' &&
          !hasSpread(p.value) &&
          !dependsOnScope(j, p.value)
      )
    })
    .forEach((path) => {
      const createSliceArgsObject = path.node.arguments[0] as ObjectExpression
      j(path).replaceWith(
        j.callExpression(j.identifier('createSlice'), [
          j.objectExpression(
            createSliceArgsObject.properties.map((p) => {
              if (
                p.type === 'ObjectProperty' &&
                p.key.type === 'Identifier' &&
                p.key.name === 'extraReducers' &&
                p.value.type === 'ObjectExpression'
              ) {
                const expressionStatement = reducerPropsToBuilderExpression(
                  j,
                  p.value as ObjectExpression
                )
                return j.objectProperty(p.key, expressionStatement)
              }
              return p
            })
          )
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
