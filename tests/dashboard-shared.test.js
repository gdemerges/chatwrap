/**
 * The dashboard opened from a shared link: a two-person conversation arriving
 * in the `#share=` fragment rather than from this visitor's own analysis.
 *
 * LZString is a CDN script, so a reversible stand-in replaces it here, as in
 * tests/share.test.js.
 *
 * @vitest-environment jsdom
 */
import { describe, it, expect, beforeAll, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

vi.mock('../js/vendor.js', () => ({
    ensureLZString: vi.fn(async () => {
        window.LZString = { decompressFromEncodedURIComponent: (s) => decodeURIComponent(s) };
    }),
}));

import { parse } from '../js/parser.js';
import { compute } from '../js/stats.js';
import { serializeStats } from '../js/payload.js';
import { pinConversation } from '../js/compare.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(resolve(root, 'dashboard.html'), 'utf-8');

/** Two people, a few weeks, replies both ways — enough for the duo cards. */
function duo() {
    const lines = [];
    for (let d = 1; d <= 28; d++) {
        const day = String(d).padStart(2, '0');
        lines.push(`[${day}/02/2024, 09:00:00] Alice: bonjour Bob, tu viens ce soir ? 😀`);
        lines.push(`[${day}/02/2024, 09:0${d % 9}:00] Bob: oui avec plaisir https://youtube.com/watch?v=${d}`);
        if (d % 3 === 0) lines.push(`[${day}/02/2024, 23:30:00] Bob: image absente`);
        if (d % 4 === 0) lines.push(`[${day}/02/2024, 13:00:00] Alice: haha génial 😂`);
    }
    return compute(parse(lines.join('\n')));
}

const stats = duo();

beforeAll(async () => {
    document.body.innerHTML = html.slice(html.indexOf('<body>') + 6, html.indexOf('</body>'));
    Object.defineProperty(window.navigator, 'languages', { value: ['fr-FR'], configurable: true });
    window.matchMedia = vi.fn().mockReturnValue({ matches: false, addEventListener() {} });
    window.HTMLCanvasElement.prototype.getContext = vi.fn(() => null);

    // The visitor has a pinned conversation of their own: it must not be
    // compared to somebody else's.
    pinConversation(compute(parse(readFileSync(resolve(root, 'tests/fixtures/ios_fr.txt'), 'utf-8'))), 'moi.txt');
    window.location.hash = `#share=${encodeURIComponent(JSON.stringify({ s: serializeStats(stats), c: null }))}`;

    await import('../js/dashboard.js');
    await vi.waitFor(() => { if (!document.querySelector('.dash-hero')) throw new Error('not rendered'); });
});

describe('dashboard — from a shared link', () => {
    it('renders the conversation carried by the link', () => {
        expect(document.querySelectorAll('#dash-person option').length).toBe(3); // everyone + 2
        expect(document.querySelectorAll('.dash-card').length).toBeGreaterThan(8);
    });

    it("does not set it against the visitor's own pinned conversation", () => {
        expect(document.querySelector('#dash-versus')).toBeNull();
    });

    it('builds the person card for whoever is selected', () => {
        const select = document.querySelector('#dash-person');
        select.value = 'Bob';
        select.dispatchEvent(new window.Event('change'));
        expect(document.body.textContent).toContain('Bob');
        expect(document.body.classList.contains('is-filtered')).toBe(true);
    });

    it('re-renders in another language without losing the selection', async () => {
        const { setLocale } = await import('../js/i18n.js');
        setLocale('en');
        expect(document.querySelector('#dash-person').value).toBe('Bob');
        setLocale('fr');
    });
});
