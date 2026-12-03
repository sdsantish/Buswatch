import { describe, expect, it } from 'vitest';
import { API_KEY_BAGGAGE, apiKeyBaggage } from './ingress.service.js';

describe('apiKeyBaggage', () => {
  it('leaves requests without x-api-key untouched', () => {
    expect(apiKeyBaggage({})).toEqual({});
    expect(apiKeyBaggage({ baggage: 'foo=bar' })).toEqual({});
  });

  it('adds the marker without copying the key', () => {
    expect(apiKeyBaggage({ 'x-api-key': 'secret' })).toEqual({ baggage: API_KEY_BAGGAGE });
  });

  it('keeps the entries the caller already sent', () => {
    expect(apiKeyBaggage({ 'x-api-key': 'secret', baggage: 'foo=bar' })).toEqual({ baggage: `foo=bar,${API_KEY_BAGGAGE}` });
    expect(apiKeyBaggage({ 'x-api-key': 'secret', baggage: `${API_KEY_BAGGAGE};meta` })).toEqual({ baggage: `${API_KEY_BAGGAGE};meta` });
  });
});
