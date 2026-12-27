import type {
  FetchBaseQueryError,
  FetchBaseQueryMeta,
  RetryOptions,
} from '@reduxjs/toolkit/query'
import { fetchBaseQuery, retry } from '@reduxjs/toolkit/query'

describe('type tests', () => {
  test('RetryOptions only accepts one of maxRetries or retryCondition', () => {
    // Should not complain if only `maxRetries` exists
    expectTypeOf({ maxRetries: 5 }).toExtend<RetryOptions>()

    // Should not complain if only `retryCondition` exists
    expectTypeOf({ retryCondition: () => false }).toExtend<RetryOptions>()

    // Should complain if both `maxRetries` and `retryCondition` exist at once
    expectTypeOf({
      maxRetries: 5,
      retryCondition: () => false,
    }).not.toExtend<RetryOptions>()
  })
  test('fail can be pretyped to only accept correct error and meta', () => {
    expectTypeOf(retry.fail).parameter(0).toBeUnknown()
    expectTypeOf(retry.fail).parameter(1).toEqualTypeOf<{} | undefined>()
    expectTypeOf(retry.fail).toBeCallableWith('Literally anything', {})

    const myBaseQuery = fetchBaseQuery()
    const typedFail = retry.fail<typeof myBaseQuery>

    expectTypeOf(typedFail).parameter(0).toExtend<FetchBaseQueryError>()
    expectTypeOf(typedFail)
      .parameter(1)
      .toExtend<FetchBaseQueryMeta | undefined>()

    expectTypeOf(typedFail).toBeCallableWith(
      {
        status: 401,
        data: 'Unauthorized',
      },
      { request: new Request('http://localhost') },
    )

    expectTypeOf(typedFail).parameter(0).not.toBeString()
    expectTypeOf(typedFail).parameter(1).not.toExtend<{}>()
  })
  test('backoff accepts failed result as 4th arg', () => {
    const backoff = async (
      _attempt: number,
      _maxRetries: number,
      _signal: AbortSignal | undefined,
      _result: { error: unknown; meta?: unknown } | undefined,
    ) => {}

    expectTypeOf(backoff).toExtend<NonNullable<RetryOptions['backoff']>>()
    retry(fetchBaseQuery({ baseUrl: '/' }), { backoff })
  })
})
