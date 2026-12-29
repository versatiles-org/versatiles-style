/**
 * The `versatiles-style` command, built into the single file `dist/cli.mjs`. Everything it does is in
 * `run()`; this only connects it to the process.
 */
import { readFileSync } from 'node:fs';
import { run } from './run.js';

// A reader that stops early, such as `versatiles-style colorful | head`, is not an error.
process.stdout.on('error', (error: NodeJS.ErrnoException) => {
	if (error.code !== 'EPIPE') throw error;
});

// The exit code is set, not passed to `process.exit()`, which could cut off a style on its way into a pipe.
process.exitCode = run(process.argv.slice(2), {
	stdout: (text) => process.stdout.write(text),
	stderr: (text) => process.stderr.write(text),
	readFile: (path) => readFileSync(path, 'utf8'),
});
