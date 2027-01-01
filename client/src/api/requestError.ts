function field(value: unknown, key: string): unknown {
  return value !== null && typeof value === 'object' && Object.prototype.hasOwnProperty.call(value, key)
    ? Reflect.get(value, key)
    : undefined;
}

export function requestFailure(error: unknown) {
  const response = field(error, 'response');
  const data = field(response, 'data');
  const message = field(error, 'message');
  const statusText = field(response, 'statusText');
  return {
    data,
    status: field(response, 'status'),
    statusText: typeof statusText === 'string' ? statusText : undefined,
    code: field(error, 'code'),
    message: typeof message === 'string' ? message : undefined,
  };
}

export function responseMessage(data: unknown, fields: readonly ('message' | 'error')[] = ['message', 'error']) {
  for (const key of fields) {
    const text = field(data, key);
    if (typeof text === 'string' && text) return text;
  }
  return undefined;
}

export function requestErrorMessage(error: unknown, fields?: readonly ('message' | 'error')[]) {
  const { data, message } = requestFailure(error);
  return responseMessage(data, fields) || message || 'Request failed';
}
