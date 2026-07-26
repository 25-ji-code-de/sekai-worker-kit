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
 * @25-ji-code-de/sekai-worker-kit
 *
 * SEKAI 生态 Cloudflare Worker 的共享中间件：SEKAI Pass token 校验、
 * CORS、统一 JSON 信封。取代 gateway 与 nako 中重复的实现。
 */

export { authenticate, extractBearerToken, MAX_TOKEN_LEN } from './auth.js';

export { CORS_HEADERS, createCorsHeaders, handleCors, withCors } from './cors.js';

export {
  JSON_HEADERS,
  jsonResponse,
  successResponse,
  errorResponse,
  unauthorized,
  forbidden,
  notFound,
  badRequest,
  cors,
} from './response.js';
