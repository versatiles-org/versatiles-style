#!/usr/bin/env node
import { runCli } from './cli-main.js';

declare const process: {
	argv: string[];
	exitCode?: number;
	stdout: { write(text: string): void };
	stderr: { write(text: string): void };
};

process.exitCode = await runCli(process.argv.slice(2), {
	stdout: (text) => process.stdout.write(text),
	stderr: (text) => process.stderr.write(text),
});
