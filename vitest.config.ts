import { defineConfig } from 'vitest/config';

/**
 * For tests that hang, not a performance limit. The first `deriveOptions` call in a file prepares its
 * tables, which takes up to 5 s on a CI runner with coverage: Vitest's default, so CI failed at random.
 */
const testTimeout = 20_000;

export default defineConfig({
	test: {
		coverage: {
			provider: 'v8',
			reporter: ['lcov', 'text'],
			exclude: ['node_modules/**', 'dist/**', 'release/**', '**/*.test.ts', '**/*.config.*'],
			// Reported, not enforced. The thresholds that used to sit here were a ratchet a few points
			// under the then-current numbers, which meant any refactor that deleted well-covered code —
			// or added a module the suite reaches only indirectly — failed CI on a number nobody had
			// chosen. The lcov report still goes to Codecov, so the trend stays visible.
		},
		projects: [
			{
				test: {
					name: 'unit',
					testTimeout,
					include: ['src/**/*.test.ts', 'scripts/**/*.test.ts'],
					exclude: ['**/*.e2e.test.ts'],
					setupFiles: ['./vitest.setup.ts'],
				},
			},
			{
				test: {
					name: 'e2e',
					testTimeout,
					include: ['**/*.e2e.test.ts'],
				},
			},
		],
	},
});
