import { expect, test } from '@playwright/test';
import { apiUrl } from '../src/previewApi';

test('uses one API prefix and preserves the wardrobe query', () => {
  const path = 'wardrobe/items?offset=10&limit=10';
  for (const base of ['', '  ', '/', '/api/v1/']) {
    expect(apiUrl(path, base)).toBe('/api/v1/' + path);
  }
  for (const suffix of ['', '/', '/api/v1', '/api/v1/']) {
    expect(apiUrl(path, 'https://gateway.example.test' + suffix)).toBe('https://gateway.example.test/api/v1/' + path);
  }
  expect(apiUrl('public/examples', '/proxy/')).toBe('/proxy/api/v1/public/examples');
  expect(apiUrl('auth/login', 'http://127.0.0.1:8000')).toBe('http://127.0.0.1:8000/api/v1/auth/login');
});

test('rejects invalid gateway configuration before sending credentials', () => {
  for (const base of ['wrong', 'https:wrong', '/path/..//other.test', '//other.test', 'https://user@host.test', 'https://host.test?key=x',
    'https://host.test/#frag', 'http://other.test', 'file:///tmp/api', '/\\host.test']) {
    expect(() => apiUrl('auth/login', base)).toThrow(/网关/);
  }
});
