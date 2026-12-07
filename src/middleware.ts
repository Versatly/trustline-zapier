import type { AfterResponseMiddleware, BeforeRequestMiddleware } from 'zapier-platform-core';
import { errorMessage, isTrustlineUrl } from './trustline.js';

const addAuth: BeforeRequestMiddleware = (request, _z, bundle) => {
  const key = bundle.authData?.apiKey;
  if (key && request.url && isTrustlineUrl(request.url)) {
    request.headers = { ...request.headers, Authorization: `Bearer ${key}`, 'User-Agent': 'trustline-zapier' };
  }
  return request;
};

const handleErrors: AfterResponseMiddleware = (response, z) => {
  if (!isTrustlineUrl(response.request.url ?? '') || response.status < 400) return response;
  if (response.request.skipThrowForStatus) return response;
  let body: unknown;
  try {
    body = JSON.parse(response.content);
  } catch {
    body = undefined;
  }
  const code = (body as { error?: string } | undefined)?.error ?? `http_${response.status}`;
  const message = errorMessage(response.status, body);
  if (response.status === 401) throw new z.errors.Error(message, 'AuthenticationError', 401);
  if (response.status === 429) throw new z.errors.ThrottledError(message, 60);
  throw new z.errors.Error(message, code, response.status);
};

export const befores = [addAuth];
export const afters = [handleErrors];
