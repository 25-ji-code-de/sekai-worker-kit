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
 * 统一的 JSON 响应信封。
 *
 * 迁移前生态里有三种互不兼容的错误形状：
 *   gateway         `{ error: true, message }`
 *   nako            `{ success: false, error: { code, message } }`
 *   storage-worker  `{ error: "message" }`
 *
 * 这里收敛为 nako 的结构化形状，并**额外**保留一个顶层 `message` 镜像，
 * 使 hub / 25ji 里读 `body.message` 的客户端无需改动即可继续工作。
 *
 * 注意 storage-worker 仍保留它自己的 `{ error: string }`：nightcord 的
 * file-upload-service 直接把 `body.error` 当字符串用，换形状会打断上传报错。
 */

import { CORS_HEADERS } from './cors.js';

/** @type {Record<string, string>} */
export const JSON_HEADERS = Object.freeze({
  'Content-Type': 'application/json; charset=utf-8',
  'X-Content-Type-Options': 'nosniff',
});

/**
 * @param {unknown} data
 * @param {number} [status]
 * @param {Record<string, string>} [headers]
 * @returns {Response}
 */
export function jsonResponse(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...JSON_HEADERS, ...headers },
  });
}

/**
 * 成功响应：`{ success: true, data, message? }`
 * @param {unknown} data
 * @param {{message?: string, status?: number, headers?: Record<string, string>}} [options]
 * @returns {Response}
 */
export function successResponse(data, options = {}) {
  /** @type {{success: true, data: unknown, message?: string}} */
  const body = { success: true, data };
  if (options.message) body.message = options.message;
  return jsonResponse(body, options.status ?? 200, options.headers);
}

/**
 * 错误响应：`{ success: false, error: { code, message }, message }`
 *
 * 顶层 `message` 是给旧客户端的兼容镜像，请勿在新代码里依赖它 ——
 * 新代码读 `error.code` 与 `error.message`。
 *
 * @param {string} code 机器可读的错误码，如 `unauthorized` / `invalid_request`
 * @param {string} message 面向人的错误描述
 * @param {number} [status]
 * @param {{details?: unknown, headers?: Record<string, string>}} [options]
 * @returns {Response}
 */
export function errorResponse(code, message, status = 500, options = {}) {
  /** @type {Record<string, unknown>} */
  const error = { code, message };
  if (options.details != null) {
    // 绝不把 Error 的 stack 泄给客户端
    error.details = options.details instanceof Error ? options.details.message : options.details;
  }

  return jsonResponse(
    { success: false, error, message },
    status,
    {
      'Cache-Control': 'no-cache, no-store, must-revalidate',
      ...options.headers,
    },
  );
}

/** 401，配套 `WWW-Authenticate`。 */
export function unauthorized(message = 'Unauthorized', options = {}) {
  return errorResponse('unauthorized', message, 401, {
    ...options,
    headers: { 'WWW-Authenticate': 'Bearer', ...options.headers },
  });
}

/** 403。 */
export function forbidden(message = 'Forbidden', options = {}) {
  return errorResponse('forbidden', message, 403, options);
}

/** 404。 */
export function notFound(message = 'Not Found', options = {}) {
  return errorResponse('not_found', message, 404, options);
}

/** 400。 */
export function badRequest(message = 'Bad Request', options = {}) {
  return errorResponse('invalid_request', message, 400, options);
}

/**
 * 带 CORS 头的变体。等价于对应函数再叠加 {@link CORS_HEADERS}。
 * @param {...unknown} args
 */
export const cors = {
  /** @type {typeof successResponse} */
  success: (data, options = {}) =>
    successResponse(data, { ...options, headers: { ...CORS_HEADERS, ...options.headers } }),
  /** @type {typeof errorResponse} */
  error: (code, message, status = 500, options = {}) =>
    errorResponse(code, message, status, {
      ...options,
      headers: { ...CORS_HEADERS, ...options.headers },
    }),
};
