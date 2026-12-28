import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CalDavClient } from '@memento/core';
import { createHttpFn } from '../src/host/http.ts';

test('createHttpFn pide redirección manual solo cuando hay Authorization', async () => {
  const calls: RequestInit[] = [];
  const fetchFn = (async (_url: RequestInfo | URL, init?: RequestInit) => {
    calls.push(init ?? {});
    return new Response('ok', { status: 200 });
  }) as typeof fetch;
  const http = createHttpFn(fetchFn);

  await http({ method: 'PROPFIND', url: 'https://cal.example/', headers: { authorization: 'Basic x' } });
  await http({ method: 'GET', url: 'https://cal.example/agenda.ics', headers: {} });

  assert.equal(calls[0]?.redirect, 'manual');
  assert.equal(calls[1]?.redirect, 'follow');
});

test('CalDavClient con createHttpFn sigue una redirección dentro del host y conserva método y cuerpo', async () => {
  const seen: Array<{ method: string; url: string; body: string; redirect: string }> = [];
  const fetchFn = (async (url: RequestInfo | URL, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const body = typeof init?.body === 'string' ? init.body : '';
    seen.push({ method, url: String(url), body, redirect: String(init?.redirect) });
    if (seen.length === 1) {
      return new Response('', { status: 307, headers: { location: 'https://cal.example/otra/a.ics' } });
    }
    return new Response('', { status: 200, headers: { etag: '"e2"' } });
  }) as typeof fetch;
  const client = new CalDavClient(createHttpFn(fetchFn), async () => 'Basic test');

  const etag = await client.put('https://cal.example/a.ics', 'BEGIN:VCALENDAR', null);

  assert.equal(etag, 'e2');
  assert.equal(seen.length, 2);
  assert.ok(seen.every((request) => request.method === 'PUT'));
  assert.ok(seen.every((request) => request.body === 'BEGIN:VCALENDAR'));
  assert.ok(seen.every((request) => request.redirect === 'manual'));
  assert.equal(seen[1]?.url, 'https://cal.example/otra/a.ics');
});
