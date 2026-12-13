import { rate } from './report-rate';

describe('rate', () => {
  it('returns 0 when total is 0', () => {
    expect(rate(0, 0)).toBe(0);
  });

  it('rounds to two decimals', () => {
    expect(rate(1, 3)).toBe(33.33);
    expect(rate(2, 3)).toBe(66.67);
  });

  it('returns 100 when part equals total', () => {
    expect(rate(5, 5)).toBe(100);
  });
});
