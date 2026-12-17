import serverless from 'serverless-http';
import { app } from '../../server.ts';

interface NetlifyEvent {
  path?: string;
  rawUrl?: string;
  httpMethod?: string;
  headers?: Record<string, string | undefined>;
  queryStringParameters?: Record<string, string | undefined> | null;
  rawQuery?: string;
  body?: string | null;
  isBase64Encoded?: boolean;
}

const serverlessHandler = serverless(app);

function normalizeApiPath(rawPath: string | undefined): string {
  const pathVal = rawPath || '/';
  if (pathVal.startsWith('/.netlify/functions/api/api/')) {
    return '/api/' + pathVal.slice('/.netlify/functions/api/api/'.length);
  }
  if (pathVal.startsWith('/.netlify/functions/api/')) {
    return '/api/' + pathVal.slice('/.netlify/functions/api/'.length);
  }
  if (pathVal === '/.netlify/functions/api') {
    return '/api';
  }
  if (pathVal.startsWith('/api/api/')) {
    return '/api/' + pathVal.slice('/api/api/'.length);
  }
  return pathVal;
}

export const handler = async (event: NetlifyEvent, context: Record<string, unknown>) => {
  const normalizedPath = normalizeApiPath(event.path);
  let normalizedRawUrl = event.rawUrl;
  if (typeof normalizedRawUrl === 'string' && normalizedRawUrl.length > 0) {
    try {
      const parsed = new URL(normalizedRawUrl);
      parsed.pathname = normalizeApiPath(parsed.pathname);
      normalizedRawUrl = parsed.toString();
    } catch {
      // ignore invalid URL
    }
  }

  return serverlessHandler(
    {
      ...event,
      path: normalizedPath,
      ...(normalizedRawUrl ? { rawUrl: normalizedRawUrl } : {}),
    } as Parameters<typeof serverlessHandler>[0],
    context as Parameters<typeof serverlessHandler>[1]
  );
};
