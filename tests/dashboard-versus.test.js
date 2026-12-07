/**
 * The dashboard's side-by-side card: this conversation against the one pinned
 * in the deck.
 *
 * @vitest-environment jsdom
 */
import { describe, it, expect, beforeAll, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { parse } from '../js/parser.js';
import { compute } from '../js/stats.js';
import { serializeStats } from '../js/payload.js';
import { pinConversation } from '../js/compare.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(resolve(root, 'dashboard.html'), 'utf-8');
const statsOf = (name) => compute(parse(readFileSync(resolve(root, 'tests/fixtures', name), 'utf-8')));

const current = statsOf('ios_fr.txt');
const other = statsOf('android_it.txt');

beforeAll(async () => {
    document.body.innerHTML = html.slice(html.indexOf('<body>') + 6, html.indexOf('</body>'));
    Object.defineProperty(window.navigator, 'languages', { value: ['fr-FR'], configurable: true });
    window.matchMedia = vi.fn().mockReturnValue({ matches: false, addEventListener() {} });
    window.HTMLCanvasElement.prototype.getContext = vi.fn(() => null);

    sessionStorage.setItem('ww-stats', JSON.stringify({ stats: serializeStats(current), comparison: null }));
    pinConversation(other, 'italiens.txt');

    await import('../js/dashboard.js');
    await vi.waitFor(() => { if (!document.querySelector('.dash-hero')) throw new Error('not rendered'); });
});

describe('dashboard — versus the pinned conversation', () => {
    it('puts the pinned conversation and this one side by side', () => {
        const card = document.querySelector('#dash-versus');
        expect(card).not.toBeNull();
        const heads = [...card.querySelectorAll('thead th')].map(th => th.textContent);
        expect(heads[1]).toBe('italiens.txt');
        expect(heads[2]).toBe('Cette conversation');

        const messages = card.querySelector('tbody tr').children;
        expect(messages[1].textContent).toBe(String(other.totalMessages));
        expect(messages[2].textContent).toBe(String(current.totalMessages));
    });

    it('says nothing when the pin is this very conversation', async () => {
        pinConversation(current, 'moi.txt');
        const { setLocale } = await import('../js/i18n.js');
        setLocale('en'); // any re-render will do
        expect(document.querySelector('#dash-versus')).toBeNull();
        setLocale('fr');
    });
});
