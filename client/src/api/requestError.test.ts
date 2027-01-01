import { expect, test } from 'vitest';
import { requestErrorMessage, requestFailure } from './requestError';

test('keeps the endpoint-specific priority of API error fields', () => {
  const failure = { response: { data: { message: 'detail', error: 'reason' } }, message: 'transport' };
  expect(requestErrorMessage(failure)).toBe('detail');
  expect(requestErrorMessage(failure, ['error', 'message'])).toBe('reason');
  expect(requestErrorMessage({ response: { data: { error: 'reason' } }, message: 'transport' }, ['message'])).toBe('transport');
});

test('handles arbitrary thrown values without exposing raw response bodies', () => {
  expect(requestErrorMessage(null)).toBe('Request failed');
  expect(requestErrorMessage(new Error('offline'))).toBe('offline');
  expect(requestErrorMessage({ response: { data: '<html>private</html>' } })).toBe('Request failed');
  expect(requestErrorMessage({ response: { data: { message: {}, error: 'failed' } } })).toBe('failed');
});

test('keeps binary data and status available for audio endpoints', () => {
  const data = new Blob(['{"message":"unavailable"}']);
  const failure = requestFailure({ response: { status: 503, data }, code: 'ERR_BAD_RESPONSE' });
  expect(failure.data).toBe(data);
  expect(failure.status).toBe(503);
  expect(failure.code).toBe('ERR_BAD_RESPONSE');
});
