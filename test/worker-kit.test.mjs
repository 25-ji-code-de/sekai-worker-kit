/*
 * Copyright 2026 The 25-ji-code-de Team
 * SPDX-License-Identifier: Apache-2.0
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import {
  authenticate,
  extractBearerToken,
  MAX_TOKEN_LEN,
  CORS_HEADERS,
  createCorsHeaders,
  handleCors,
  withCors,
  successResponse,
  errorResponse,
  unauthorized,
  badRequest,
  cors,
} from '../src/index.js';

/** 造一个只有 Authorization 头的最小 Request。 */
function req(authHeader, method = 'GET') {
  return new Request('https://api.example/x', {
    method,
    headers: authHeader ? { Authorization: authHeader } : {},
  });
}

/**
 * 假的 D1：`prepare().bind().first()` 返回预置行。
 * @param {object|null} row
 */
function fakeDb(row, { throws = false } = {}) {
  const calls = [];
  return {
    calls,
    prepare(sql) {
      return {
        bind(...args) {
          calls.push({ sql, args });
          return {
            async first() {
              if (throws) throw new Error('D1 exploded');
              return row;
            },
          };
        },
      };
    },
  };
}

const future = () => Date.now() + 60_000;
const past = () => Date.now() - 1;

const ROW = {
  user_id: 'u1',
  username: 'nako',
  email: 'nako@example.com',
  client_id: 'hub_client',
  scope: 'openid profile email',
  expires_at: future(),
};

describe('extractBearerToken', () => {
  test('取出 Bearer token', () => {
    assert.equal(extractBearerToken(req('Bearer abc123')), 'abc123');
  });

  test('无 Authorization 头返回 null', () => {
    assert.equal(extractBearerToken(req(null)), null);
  });

  test('非 Bearer 方案返回 null', () => {
    assert.equal(extractBearerToken(req('Basic abc123')), null);
  });

  test('空 token 返回 null', () => {
    assert.equal(extractBearerToken(req('Bearer    ')), null);
  });

  test('超长 token 直接拒绝', () => {
    assert.equal(extractBearerToken(req(`Bearer ${'a'.repeat(MAX_TOKEN_LEN + 1)}`)), null);
    assert.equal(
      extractBearerToken(req(`Bearer ${'a'.repeat(MAX_TOKEN_LEN)}`)),
      'a'.repeat(MAX_TOKEN_LEN),
    );
  });
});

describe('authenticate', () => {
  test('有效 token 返回用户，含 clientId 与拆好的 scopes', async () => {
    const db = fakeDb(ROW);
    const user = await authenticate(req('Bearer t'), { AUTH_DB: db });
    assert.deepEqual(user, {
      id: 'u1',
      username: 'nako',
      email: 'nako@example.com',
      clientId: 'hub_client',
      scopes: ['openid', 'profile', 'email'],
    });
    assert.equal(db.calls[0].args[0], 't', 'token 应作为绑定参数传入，不是拼进 SQL');
  });

  test('过期 token 返回 null', async () => {
    const user = await authenticate(req('Bearer t'), {
      AUTH_DB: fakeDb({ ...ROW, expires_at: past() }),
    });
    assert.equal(user, null);
  });

  test('expires_at 是垃圾值时返回 null', async () => {
    const user = await authenticate(req('Bearer t'), {
      AUTH_DB: fakeDb({ ...ROW, expires_at: 'soon' }),
    });
    assert.equal(user, null);
  });

  test('查不到行返回 null', async () => {
    assert.equal(await authenticate(req('Bearer t'), { AUTH_DB: fakeDb(null) }), null);
  });

  test('缺 AUTH_DB binding 返回 null 而不抛异常', async () => {
    assert.equal(await authenticate(req('Bearer t'), {}), null);
    assert.equal(await authenticate(req('Bearer t'), undefined), null);
  });

  test('D1 抛异常时返回 null', async () => {
    const user = await authenticate(req('Bearer t'), {
      AUTH_DB: fakeDb(ROW, { throws: true }),
    });
    assert.equal(user, null);
  });

  test('无 Authorization 头时不查库', async () => {
    const db = fakeDb(ROW);
    assert.equal(await authenticate(req(null), { AUTH_DB: db }), null);
    assert.equal(db.calls.length, 0);
  });

  test('requireScopes 全部满足时放行', async () => {
    const user = await authenticate(req('Bearer t'), { AUTH_DB: fakeDb(ROW) }, {
      requireScopes: ['profile', 'email'],
    });
    assert.equal(user.id, 'u1');
  });

  test('requireScopes 有缺失时拒绝', async () => {
    const user = await authenticate(req('Bearer t'), { AUTH_DB: fakeDb(ROW) }, {
      requireScopes: ['profile', 'admin'],
    });
    assert.equal(user, null);
  });

  test('不给 requireScopes 时不校验 scope（保持迁移前行为）', async () => {
    const user = await authenticate(req('Bearer t'), {
      AUTH_DB: fakeDb({ ...ROW, scope: '' }),
    });
    assert.deepEqual(user.scopes, []);
  });
});

describe('CORS', () => {
  test('OPTIONS 返回 204 与 CORS 头', () => {
    const response = handleCors(req(null, 'OPTIONS'));
    assert.equal(response.status, 204);
    assert.equal(response.headers.get('Access-Control-Allow-Origin'), '*');
    assert.equal(response.headers.get('Access-Control-Max-Age'), '86400');
  });

  test('非 OPTIONS 返回 null 让调用方继续', () => {
    assert.equal(handleCors(req(null, 'GET')), null);
  });

  test('withCors 保留原状态与原有头', async () => {
    const original = new Response('hi', {
      status: 201,
      headers: { 'X-Custom': 'kept', 'Content-Type': 'text/plain' },
    });
    const wrapped = withCors(original);
    assert.equal(wrapped.status, 201);
    assert.equal(wrapped.headers.get('X-Custom'), 'kept');
    assert.equal(wrapped.headers.get('Access-Control-Allow-Origin'), '*');
    assert.equal(await wrapped.text(), 'hi');
  });

  test('createCorsHeaders 可定制', () => {
    const headers = createCorsHeaders({
      origin: 'https://hub.example',
      methods: ['GET', 'POST'],
      maxAge: 600,
    });
    assert.equal(headers['Access-Control-Allow-Origin'], 'https://hub.example');
    assert.equal(headers['Access-Control-Allow-Methods'], 'GET, POST');
    assert.equal(headers['Access-Control-Max-Age'], '600');
  });

  test('CORS_HEADERS 是冻结的，防止被就地改写', () => {
    assert.throws(() => {
      'use strict';
      CORS_HEADERS['Access-Control-Allow-Origin'] = 'https://evil.example';
    });
  });

  test('WWW-Authenticate 被暴露给浏览器', () => {
    /*
     * `unauthorized()` 一直会发 WWW-Authenticate（RFC 6750 §3 要求），
     * 但浏览器默认只让脚本读到 CORS 安全清单里那几个头。
     *
     * 没有这一行的话，那个头**只对 curl 有用**：服务端发了、
     * DevTools 里也看得见，而客户端 `res.headers.get(...)` 返回 null。
     * 生态里的调用方全是浏览器里的 SPA。
     */
    assert.match(CORS_HEADERS['Access-Control-Expose-Headers'], /WWW-Authenticate/);
  });

  test('自定义 CORS 头时不会顺手丢掉 WWW-Authenticate 的可见性', () => {
    // 这是最容易的一种回退：不报错，只是让客户端读到 null
    const headers = createCorsHeaders({ origin: 'https://hub.example', methods: ['GET'] });
    assert.match(headers['Access-Control-Expose-Headers'], /WWW-Authenticate/);
  });

  test('调用方可以显式指定要暴露哪些头', () => {
    const headers = createCorsHeaders({ expose: ['X-Request-Id', 'WWW-Authenticate'] });
    assert.equal(headers['Access-Control-Expose-Headers'], 'X-Request-Id, WWW-Authenticate');
  });

  test('unauthorized() 发的头，正是 CORS 暴露的那个', () => {
    /*
     * 把两半钉在一起：一半发头，另一半让它可见。
     * 只改其中一半的话，这条会红 —— 而单看任一半都是"正常"的。
     */
    const response = unauthorized();
    const sent = [...response.headers.keys()].find((k) => k.toLowerCase() === 'www-authenticate');
    assert.ok(sent, 'unauthorized() 没发 WWW-Authenticate');
    assert.ok(
      CORS_HEADERS['Access-Control-Expose-Headers']
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .includes(sent.toLowerCase()),
      `发的是 ${sent}，但 CORS 暴露的不是它`,
    );
  });
});

describe('响应信封', () => {
  test('successResponse 形状与响应头', async () => {
    const response = successResponse({ n: 1 }, { message: 'ok' });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('Content-Type'), 'application/json; charset=utf-8');
    assert.equal(response.headers.get('X-Content-Type-Options'), 'nosniff');
    assert.deepEqual(await response.json(), { success: true, data: { n: 1 }, message: 'ok' });
  });

  test('errorResponse 同时给出结构化 error 和兼容用的顶层 message', async () => {
    const response = errorResponse('invalid_request', '缺少 project 参数', 400);
    assert.equal(response.status, 400);
    const body = await response.json();
    assert.equal(body.success, false);
    assert.equal(body.error.code, 'invalid_request');
    assert.equal(body.error.message, '缺少 project 参数');
    // hub / 25ji 的 API.request() 读的是这个
    assert.equal(body.message, '缺少 project 参数');
  });

  test('错误响应不可缓存', () => {
    const response = errorResponse('boom', 'x', 500);
    assert.match(response.headers.get('Cache-Control'), /no-store/);
  });

  test('details 传 Error 时只带 message，不泄 stack', async () => {
    const err = new Error('inner failure');
    const body = await errorResponse('server_error', 'oops', 500, { details: err }).json();
    assert.equal(body.error.details, 'inner failure');
    assert.ok(!JSON.stringify(body).includes('at '), '不应包含 stack');
  });

  test('details 为 null 时不出现在响应里', async () => {
    const body = await errorResponse('x', 'y', 400).json();
    assert.equal('details' in body.error, false);
  });

  test('unauthorized 带 WWW-Authenticate', async () => {
    const response = unauthorized();
    assert.equal(response.status, 401);
    assert.equal(response.headers.get('WWW-Authenticate'), 'Bearer');
    assert.equal((await response.json()).error.code, 'unauthorized');
  });

  test('badRequest 默认 400', async () => {
    const response = badRequest('bad');
    assert.equal(response.status, 400);
    assert.equal((await response.json()).error.code, 'invalid_request');
  });

  test('cors.* 变体附带 CORS 头', async () => {
    const ok = cors.success({ a: 1 });
    assert.equal(ok.headers.get('Access-Control-Allow-Origin'), '*');
    assert.equal(ok.headers.get('X-Content-Type-Options'), 'nosniff');

    const bad = cors.error('nope', 'no', 403);
    assert.equal(bad.status, 403);
    assert.equal(bad.headers.get('Access-Control-Allow-Origin'), '*');
    assert.equal((await bad.json()).error.code, 'nope');
  });
});
