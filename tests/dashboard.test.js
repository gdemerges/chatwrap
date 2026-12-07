/**
 * The dashboard page, booted on a rich conversation (the demo: four people,
 * chapters, profiles, sentiment, a year-over-year comparison) — every card,
 * the participant filter, the exports, and the side-by-side card against the
 * conversation pinned in the deck.
 *
 * @vitest-environment jsdom
 */
import { describe, it, expect, beforeAll, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { parse } from '../js/parser.js';
import { compute, compareYears } from '../js/stats.js';
import { computeSentimentML } from '../js/worker/sentiment-ml.js';
import { buildDemoBlob } from '../js/demo.js';
import { serializeStats } from '../js/payload.js';
import { pinConversation } from '../js/compare.js';
import { fmt } from '../js/format.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(resolve(root, 'dashboard.html'), 'utf-8');
const statsOf = (name) => compute(parse(readFileSync(resolve(root, 'tests/fixtures', name), 'utf-8')));

const other = statsOf('android_it.txt');

const demo = parse(await buildDemoBlob().text());
const inYear = (y) => demo.filter(m => m.datetime.getFullYear() === y);
const current = compute(inYear(2024));
current.sentiment = await computeSentimentML(inYear(2024), current.lang, () => {}, { useML: false });
const comparison = compareYears(current, compute(inYear(2023).length ? inYear(2023) : inYear(2025)));

beforeAll(async () => {
    document.body.innerHTML = html.slice(html.indexOf('<body>') + 6, html.indexOf('</body>'));
    Object.defineProperty(window.navigator, 'languages', { value: ['fr-FR'], configurable: true });
    window.matchMedia = vi.fn().mockReturnValue({ matches: false, addEventListener() {} });
    window.HTMLCanvasElement.prototype.getContext = vi.fn(() => null);

    sessionStorage.setItem('ww-stats', JSON.stringify({ stats: serializeStats(current), comparison }));
    window.URL.createObjectURL = vi.fn(() => 'blob:x');
    window.URL.revokeObjectURL = vi.fn();
    pinConversation(other, 'italiens.txt');

    await import('../js/dashboard.js');
    await vi.waitFor(() => { if (!document.querySelector('.dash-hero')) throw new Error('not rendered'); });
});

describe('dashboard — cards', () => {
    it('renders the hero and a card per section the stats can fill', () => {
        expect(document.querySelector('.dash-hero').textContent).toContain(fmt(current.totalMessages));
        const titles = [...document.querySelectorAll('.dash-card h2')].map(h => h.textContent);
        expect(titles.length).toBeGreaterThan(10);
        expect(document.querySelectorAll('tr[data-person]').length).toBeGreaterThan(0);
    });

    it('shows the year-over-year comparison it was handed', () => {
        expect(document.body.textContent).toContain('Année N vs N-1');
    });
});

describe('dashboard — participant filter', () => {
    it('lists everyone, then narrows the page to one person and back', () => {
        const select = document.querySelector('#dash-person');
        const names = [...select.options].map(o => o.value).filter(Boolean);
        expect(names.length).toBe(4);

        select.value = names[0];
        select.dispatchEvent(new window.Event('change'));
        expect(document.body.classList.contains('is-filtered')).toBe(true);
        const rows = [...document.querySelectorAll('tr[data-person]')];
        expect(rows.some(r => r.hidden)).toBe(true);
        expect(rows.filter(r => !r.hidden).every(r => r.dataset.person === names[0] || r.dataset.personB === names[0])).toBe(true);

        select.value = '';
        select.dispatchEvent(new window.Event('change'));
        expect(document.body.classList.contains('is-filtered')).toBe(false);
    });
});

describe('dashboard — exports and sharing', () => {
    it.each([['csv', 'dash-export-csv'], ['json', 'dash-export-json']])('saves a %s file and says so', (format, id) => {
        document.getElementById(id).click();
        expect(window.URL.createObjectURL).toHaveBeenCalled();
        expect(document.querySelector('#share-toast').textContent).not.toBe('');
    });

    it('opens the share sheet without image actions (there is no slide here)', () => {
        document.querySelector('#dash-share').click();
        const dialog = document.querySelector('[role="dialog"]');
        expect(dialog).not.toBeNull();
        expect(dialog.querySelector('[data-action="link"]')).not.toBeNull();
        expect(dialog.querySelector('[data-action="slide"]')).toBeNull();
        dialog.querySelector('[data-dismiss]').click();
    });
});

describe('dashboard — versus the pinned conversation', () => {
    it('puts the pinned conversation and this one side by side', () => {
        const card = document.querySelector('#dash-versus');
        expect(card).not.toBeNull();
        const heads = [...card.querySelectorAll('thead th')].map(th => th.textContent);
        expect(heads[1]).toBe('italiens.txt');
        expect(heads[2]).toBe('Cette conversation');

        const messages = card.querySelector('tbody tr').children;
        expect(messages[1].textContent).toBe(fmt(other.totalMessages));
        expect(messages[2].textContent).toBe(fmt(current.totalMessages));
    });

    it('says nothing when the pin is this very conversation', async () => {
        pinConversation(current, 'moi.txt');
        const { setLocale } = await import('../js/i18n.js');
        setLocale('en'); // any re-render will do
        expect(document.querySelector('#dash-versus')).toBeNull();
        setLocale('fr');
    });
});
