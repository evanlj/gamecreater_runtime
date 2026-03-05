import { defineConfig } from 'vitest/config'

/**
 * gamecreater_runtime 独立测试配置
 * - 避免加载主项目 tests/setup（主项目依赖 DB 与复杂上下文）
 * - 只验证 runtime 目录内部的阶段性能力
 */
export default defineConfig({
  css: {
    postcss: {
      plugins: [],
    },
  },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    globals: true,
    pool: 'forks',
    poolOptions: {
      forks: {
        minForks: 1,
        maxForks: 1,
      },
    },
    testTimeout: 15_000,
  },
})
