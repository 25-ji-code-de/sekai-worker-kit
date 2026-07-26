/*
 * Copyright 2026 The 25-ji-code-de Team
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

/**
 * CORS 中间件。
 *
 * 迁移前：gateway 有独立的 middleware/cors.js，nako 把头硬编码进 response.ts
 * 并在各 handler 里重复了 4 次，storage-worker 散落 9 处。
 */

/**
 * 默认 CORS 头。所有端点都是公开可读的浏览器 API，因此用 `*`；
 * 认证走 Authorization 头而非 cookie，所以不需要 `Allow-Credentials`。
 */
export const CORS_HEADERS = Object.freeze({
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Access-Control-Max-Age': '86400',
});

/**
 * 自定义一套 CORS 头。
 * @param {{origin?: string, methods?: string[], headers?: string[], maxAge?: number}} [options]
 * @returns {Record<string, string>}
 */
export function createCorsHeaders(options = {}) {
  return {
    'Access-Control-Allow-Origin': options.origin ?? '*',
    'Access-Control-Allow-Methods':
      options.methods?.join(', ') ?? CORS_HEADERS['Access-Control-Allow-Methods'],
    'Access-Control-Allow-Headers':
      options.headers?.join(', ') ?? CORS_HEADERS['Access-Control-Allow-Headers'],
    'Access-Control-Max-Age': String(options.maxAge ?? 86400),
  };
}

/**
 * 处理 preflight。是 OPTIONS 就返回 204，否则返回 `null` 让调用方继续。
 * @param {Request} request
 * @param {Record<string, string>} [headers]
 * @returns {Response|null}
 */
export function handleCors(request, headers = CORS_HEADERS) {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers });
  }
  return null;
}

/**
 * 给已有响应补上 CORS 头。
 *
 * 会复制一份 Headers 后重建 Response —— 因为 `Response.headers` 在
 * Workers runtime 里是不可变的。
 *
 * @param {Response} response
 * @param {Record<string, string>} [headers]
 * @returns {Response}
 */
export function withCors(response, headers = CORS_HEADERS) {
  const merged = new Headers(response.headers);
  for (const [key, value] of Object.entries(headers)) {
    merged.set(key, value);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: merged,
  });
}
