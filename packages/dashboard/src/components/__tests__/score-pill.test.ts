import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect } from 'vitest';

import { ScorePill } from '../score-pill';

const render = (score: number | null, threshold?: number): string =>
  renderToStaticMarkup(createElement(ScorePill, { score, threshold }));

describe('ScorePill', () => {
  it.each([[0.1], [1], [undefined]])('shows an unscored case as neutral, not as a bad or good score (threshold %s)', (threshold) => {
    const html = render(null, threshold);
    expect(html).toContain('—');
    expect(html).toContain('bg-neutral-100');
    expect(html).not.toMatch(/rose|amber|emerald/);
  });

  it('still colours real scores, including 0', () => {
    expect(render(0, 0.1)).toMatch(/rose.*0\.000/);
    expect(render(0.6, 0.1)).toMatch(/amber.*0\.600/);
    expect(render(1, 0.1)).toMatch(/emerald.*1\.000/);
  });
});
