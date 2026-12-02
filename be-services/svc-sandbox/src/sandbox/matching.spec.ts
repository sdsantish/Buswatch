import { matchPath, renderTemplate } from './matching.js';

describe('matchPath', () => {
  it('matches literals, params and wildcards with specificity', () => {
    expect(matchPath('/v1/payments/:id', '/v1/payments/42')).toEqual({ params: { id: '42' }, score: 8 });
    expect(matchPath('/v1/payments/latest', '/v1/payments/latest')!.score).toBeGreaterThan(matchPath('/v1/payments/:id', '/v1/payments/latest')!.score);
    expect(matchPath('/callbacks/*', '/callbacks/a/b%20c')).toEqual({ params: { '*': 'a/b c' }, score: 3 });
    expect(matchPath('/v1/payments/:id', '/v1/payments')).toBeNull();
    expect(matchPath('/v1/payments', '/v1/payments/42')).toBeNull();
    expect(matchPath('/', '/')).toEqual({ params: {}, score: 1 });
    expect(matchPath('/keys/@EXPORT', '/keys/%40EXPORT')).toEqual({ params: {}, score: 7 });
    expect(matchPath('/keys/a%zz', '/keys/a%zz')).toEqual({ params: {}, score: 7 });
  });
});

describe('renderTemplate', () => {
  it('fills request values and helpers', () => {
    const out = renderTemplate('{"id":"{{request.params.id}}","q":"{{ request.query.x }}","h":"{{request.headers.X-Trace}}","amount":{{request.body.payment.amount}},"u":"{{uuid}}","keep":"{{other}}"}', {
      params: { id: '7' },
      query: { x: 'y' },
      headers: { 'x-trace': 't-1' },
      body: { payment: { amount: 15 } },
    });
    const parsed = JSON.parse(out);
    expect(parsed).toMatchObject({ id: '7', q: 'y', h: 't-1', amount: 15, keep: '{{other}}' });
    expect(parsed.u).toMatch(/^[0-9a-f-]{36}$/);
  });
});
