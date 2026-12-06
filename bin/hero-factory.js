#!/usr/bin/env node
// The npm entry point (npx hero-factory ...). Runs the built CLI in dist/.
import { main } from '../dist/cli.js';
process.exitCode = await main(process.argv.slice(2));
