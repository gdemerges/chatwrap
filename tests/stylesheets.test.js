/**
 * @vitest-environment node
 *
 * The styles are split into ordered files: later ones override earlier ones,
 * so the order is part of the cascade. Both pages must load the same files in
 * the same order, and the service worker must precache every one of them —
 * a sheet missing from the shell is a page without styles offline.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => readFileSync(resolve(ROOT, f), 'utf8');
const sheets = (html) => [...html.matchAll(/<link rel="stylesheet" href="(css\/[\w-]+\.css)\?v=dev">/g)].map((m) => m[1]);

describe('stylesheets', () => {
    const index = sheets(read('index.html'));
    const dashboard = sheets(read('dashboard.html'));

    it('are loaded in the same order by both pages, the dashboard adding its own last', () => {
        expect(index.length).toBeGreaterThan(1);
        expect(dashboard).toEqual([...index, 'css/dashboard.css']);
    });

    it('are all on disk, and none is left unlinked', () => {
        const onDisk = readdirSync(resolve(ROOT, 'css')).filter((f) => f.endsWith('.css')).map((f) => `css/${f}`).sort();
        expect([...dashboard].sort()).toEqual(onDisk);
    });

    it('are all precached by the service worker', () => {
        const sw = read('sw.js');
        for (const sheet of dashboard) expect(sw, sheet).toContain(`'${sheet}'`);
    });
});
