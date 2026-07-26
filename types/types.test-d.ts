/*
 * Copyright 2026 The 25-ji-code-de Team
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * 类型声明的使用测试 —— 不在运行时执行，只由 `npm run type-check` 编译。
 * 目的是防止 types/index.d.ts 与 src/*.js 悄悄漂移。
 */

import {
  authenticate,
  extractBearerToken,
  MAX_TOKEN_LEN,
  CORS_HEADERS,
  createCorsHeaders,
  handleCors,
  withCors,
  JSON_HEADERS,
  jsonResponse,
  successResponse,
  errorResponse,
  unauthorized,
  forbidden,
  notFound,
  badRequest,
  cors,
  type SekaiUser,
} from './index.js';

// nako / gateway 的典型 Worker 入口
async function fetchHandler(request: Request, env: { AUTH_DB?: unknown }): Promise<Response> {
  const preflight: Response | null = handleCors(request);
  if (preflight) return preflight;

  const token: string | null = extractBearerToken(request);
  void token;

  const user: SekaiUser | null = await authenticate(request, env);
  if (!user) return withCors(unauthorized());

  // 迁移前从未被读取的两个字段
  const clientId: string = user.clientId;
  const scopes: string[] = user.scopes;
  void clientId;
  void scopes;

  // 收紧 scope 的用法
  const scoped: SekaiUser | null = await authenticate(request, env, {
    requireScopes: ['profile', 'email'],
  });
  void scoped;

  return withCors(successResponse({ id: user.id }, { message: 'ok' }));
}

function responses(): void {
  void jsonResponse({ a: 1 });
  void jsonResponse({ a: 1 }, 201, { 'X-Custom': 'v' });

  void successResponse({ n: 1 });
  void successResponse({ n: 1 }, { message: 'done', status: 200, headers: {} });

  void errorResponse('invalid_request', '缺少参数', 400);
  void errorResponse('server_error', 'oops', 500, { details: new Error('inner') });
  void errorResponse('server_error', 'oops', 500, { details: 'plain string' });

  void badRequest();
  void badRequest('bad');
  void unauthorized('need token');
  void forbidden();
  void notFound('没有这个东西');

  void cors.success({ a: 1 });
  void cors.error('not_found', '没有', 404);
}

function corsHelpers(): void {
  const headers: Record<string, string> = createCorsHeaders({
    origin: 'https://hub.example',
    methods: ['GET', 'POST'],
    headers: ['Content-Type'],
    maxAge: 600,
  });
  void headers;

  const origin: string = CORS_HEADERS['Access-Control-Allow-Origin'];
  const contentType: string = JSON_HEADERS['Content-Type'];
  void origin;
  void contentType;

  const max: 512 = MAX_TOKEN_LEN;
  void max;

  void withCors(new Response('x'), { 'Access-Control-Allow-Origin': '*' });
}

void fetchHandler;
void responses;
void corsHelpers;
