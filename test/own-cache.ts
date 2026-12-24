import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** Imported by tests that open a film without the window, so that what is made from its files stays out of the person's own cache. */
export const cache = mkdtempSync(join(tmpdir(), 'jatraa-cache-'));
process.env.JATRAA_CACHE = cache;
process.on('exit', () => rmSync(cache, { recursive: true, force: true }));
