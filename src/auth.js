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
 * SEKAI Pass access token 校验。
 *
 * 直接查 SEKAI Pass 的 D1（`AUTH_DB` binding），不走 HTTP —— 省一次跨 Worker 往返。
 * 该逻辑此前在 gateway 与 nako 各有一份逐字相同的拷贝。
 */

/** Authorization 头超长时直接拒绝（防 DoS / 误粘贴）。 */
export const MAX_TOKEN_LEN = 512;

/**
 * @typedef {object} SekaiUser
 * @property {string} id
 * @property {string} username
 * @property {string} email
 * @property {string} clientId 签发该 token 的 OAuth client
 * @property {string[]} scopes  token 携带的 scope（已按空格拆分）
 */

/**
 * 从 Authorization 头取出 Bearer token。
 *
 * scheme 名按 RFC 7235 §2.1 **大小写不敏感**地比较：
 *
 *   > The scheme name is case-insensitive.
 *
 * 此前用的是 `startsWith('Bearer ')`，于是 `bearer xyz` 会被拒。方向上是
 * 安全的（拒绝而不是放行），但不合规 —— 而这个包是发出去给别人用的，
 * 接入方用什么 HTTP 客户端不由我们决定。
 *
 * 仍然要求 scheme 之后**紧跟一个空格**，所以 `BearerToken` 这种不会命中。
 *
 * @param {Request} request
 * @returns {string|null} 缺失或格式非法时返回 `null`
 */
export function extractBearerToken(request) {
  const header = request.headers.get('Authorization');
  if (!header) return null;
  if (header.slice(0, 7).toLowerCase() !== 'bearer ') return null;
  const token = header.slice(7).trim();
  if (!token || token.length > MAX_TOKEN_LEN) return null;
  return token;
}

/**
 * 校验 access token 并返回持有者。
 *
 * 任何失败路径都返回 `null` 而不抛异常 —— 调用方统一按未授权处理。
 *
 * @param {Request} request
 * @param {{AUTH_DB?: D1Database}} env
 * @param {{requireScopes?: string[]}} [options]
 *        给了就要求 token 的 scope 覆盖全部所列项；不给则不校验 scope
 *        （与迁移前的 gateway / nako 行为一致）。
 * @returns {Promise<SekaiUser|null>}
 */
export async function authenticate(request, env, options = {}) {
  const token = extractBearerToken(request);
  if (!token) return null;

  if (!env?.AUTH_DB) {
    console.error('Authentication error: AUTH_DB binding missing');
    return null;
  }

  try {
    const row = await env.AUTH_DB.prepare(
      `SELECT
         at.user_id,
         at.expires_at,
         at.client_id,
         at.scope,
         u.username,
         u.email
       FROM access_tokens at
       JOIN users u ON at.user_id = u.id
       WHERE at.token = ?`,
    )
      .bind(token)
      .first();

    if (!row) return null;

    // expires_at 是 epoch 毫秒
    const expiresAt = Number(row.expires_at);
    if (!Number.isFinite(expiresAt) || expiresAt < Date.now()) return null;

    const scopes = String(row.scope ?? '')
      .split(/\s+/)
      .filter(Boolean);

    if (options.requireScopes?.length) {
      const granted = new Set(scopes);
      if (!options.requireScopes.every((s) => granted.has(s))) return null;
    }

    return {
      id: row.user_id,
      username: row.username,
      email: row.email,
      clientId: row.client_id,
      scopes,
    };
  } catch (error) {
    console.error('Authentication error:', error);
    return null;
  }
}
