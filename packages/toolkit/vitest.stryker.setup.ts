// Timing-sensitive tests that fail under load. A flaky failure would make a
// mutant look caught, so they are skipped in mutation runs. Stryker's vitest
// runner overwrites `testNamePattern`, so they have to be skipped here.
const flakyTests = [
  /^usePrefetch /,
  /^Refetches on polling$/,
  /^refetches only first page during polling/,
]

beforeEach((ctx) => {
  if (flakyTests.some((pattern) => pattern.test(ctx.task.name))) {
    ctx.skip()
  }
})
