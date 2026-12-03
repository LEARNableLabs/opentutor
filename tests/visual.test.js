import { expect, it, vi } from 'vitest';
import { generateVisual, sanitizeSvg, visualAlt } from '../lib/media/index.js';

const svg = (body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100">${body}</svg>`;

// #533: The model only supplies artwork. It cannot add executable markup or network requests.
it.each([
  '<script>alert(1)</script>',
  '<rect onload="alert(1)"/>',
  '<foreignObject><div>Content</div></foreignObject>',
  '<a href="javascript:alert(1)"><text>Go</text></a>',
  '<image href="https://example.test/image.svg"/>',
  '<rect style="fill:url(https://example.test/a.svg)"/>',
  '<rect fill="u&#114;l(https://example.test/a.svg)"/>',
  '<style>@import "https://example.test/style.css";</style>',
  '<rect><animate attributeName="href" values="javascript:alert(1)" dur="6s"/></rect>',
  '<rect><animate attributeName="fill" values="red;url(https://example.test/a)" dur="6s"/></rect>',
  '<g xmlns="http://www.w3.org/1999/xhtml"><rect/></g>',
  '<rect width="5" width="10"/>',
  '<g><rect></g></rect>',
  '<desc>&unknown;</desc>',
])('rejects an entire SVG containing %s', (payload) => {
  expect(sanitizeSvg(svg(payload))).toBeNull();
});

it.each([
  '<!DOCTYPE svg><svg xmlns="http://www.w3.org/2000/svg"/>',
  '<?xml-stylesheet href="https://example.test/style.css"?>' + svg('<rect/>'),
  svg('<rect/>') + svg('<circle/>'),
  svg('<text>' + 'é'.repeat(32_000) + '</text>'),
])('rejects non-SVG wrappers, extra roots, or oversized input (%#)', (source) => {
  expect(sanitizeSvg(source)).toBeNull();
});

it('accepts a looping SMIL diagram and reads a plain-text description from it', async () => {
  const art = svg('<desc>A &amp; B move apart.</desc><circle cx="10" cy="10" r="5" fill="#aabbcc"><animate attributeName="cx" values="10;190;10" dur="6s" repeatCount="indefinite"/></circle>');
  const adapter = { generate: vi.fn().mockResolvedValue({ text: '\`\`\`svg\n' + art + '\n\`\`\`' }) };
  expect(await generateVisual({ concept: 'Motion', context: 'Distance changes' }, adapter)).toBe(art);
  expect(adapter.generate).toHaveBeenCalledWith(expect.any(String), [
    { role: 'user', content: expect.stringContaining('Distance changes') },
  ], expect.objectContaining({ model: 'visual' }));
  expect(visualAlt(art)).toBe('A & B move apart.');
  adapter.generate.mockResolvedValue({ text: svg('<script/>') });
  expect(await generateVisual({ concept: 'Motion' }, adapter)).toBeNull();
});

// #533: Fable offsets tspan labels with dx/dy; refusing them rejected one real output in three.
it('accepts tspan offsets', () => {
  const art = svg('<text x="10" y="20">CO<tspan font-size="8" dy="3">2</tspan><tspan dx="-2" dy="-3"> in</tspan></text>');
  expect(sanitizeSvg(art)).toBe(art);
  expect(sanitizeSvg(svg('<text dy="javascript:1">x</text>'))).toBeNull();
});
