/* JEON PRO 필드레슨 매니저 (프로용) · Service Worker (PWA 오프라인 지원)
 * - 설치 시 핵심 셸(index.html · manifest.json · icons/*) 사전 캐시
 * - 코스맵(../assets/maps/*.webp): cache-first → 한 번 본 코스맵은 오프라인에서도 영구 표시
 * - index.html(네비게이션): network-first → 최신 반영 + 실패 시 캐시 fallback
 * - manifest.json·icons 등 정적 자원: stale-while-revalidate
 * - 코스맵 캐시(jp-maps-v1)는 프로용·학생용이 같은 출처에서 공유한다.
 *   앱 셸(HTML/CSS/JS)이 바뀌면 SHELL_CACHE 버전을 올린다. 코스맵 이미지가 바뀔 때만 MAP_CACHE 도 올린다.
 */
'use strict';

var APP_NAME = 'JEON PRO 필드레슨 매니저 (프로용)';
var SHELL_CACHE_PREFIX = 'jp-pro-shell-';
var SHELL_CACHE = SHELL_CACHE_PREFIX + 'v3';
var MAP_CACHE_PREFIX = 'jp-maps-';
var MAP_CACHE = MAP_CACHE_PREFIX + 'v1';

/* install 시 미리 받아 두는 핵심 셸 */
var SHELL_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/maskable-512.png',
  './icons/apple-touch-icon.png'
];

var SHELL_URL = new URL('./index.html', self.location.href).href;
var MAPS_MARK = '/assets/maps/';

/* ---- install: 셸 사전 캐시 ---- */
self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(SHELL_CACHE).then(function (cache) {
      return Promise.all(SHELL_ASSETS.map(function (url) {
        return cache.add(new Request(url, { cache: 'reload' })).catch(function () { /* 개별 실패는 무시 */ });
      }));
    }).then(function () { return self.skipWaiting(); })
  );
});

/* ---- activate: 이전 버전 셸·코스맵 캐시 정리 후 즉시 제어 ---- */
self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (key) {
        if (key.indexOf(SHELL_CACHE_PREFIX) === 0 && key !== SHELL_CACHE) return caches.delete(key);
        if (key.indexOf(MAP_CACHE_PREFIX) === 0 && key !== MAP_CACHE) return caches.delete(key);
        return undefined;
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

/* ---- 전략 1: 코스맵 이미지 cache-first ---- */
function cacheFirstMaps(request) {
  return caches.open(MAP_CACHE).then(function (cache) {
    return cache.match(request).then(function (hit) {
      if (hit) return hit;
      return fetch(request).then(function (res) {
        if (res && res.ok) {
          cache.put(request, res.clone()).catch(function () {});
        }
        return res;
      });
    });
  });
}

/* ---- 전략 2: HTML 문서 network-first (오프라인 fallback) ---- */
function networkFirstShell(request) {
  return caches.open(SHELL_CACHE).then(function (cache) {
    return fetch(request).then(function (res) {
      if (res && res.ok) {
        try { cache.put(SHELL_URL, res.clone()); } catch (e) {}
      }
      return res;
    }).catch(function () {
      return cache.match(SHELL_URL).then(function (hit) {
        if (hit) return hit;
        return new Response(
          '<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>오프라인</title>' +
          '<body style="font-family:system-ui,sans-serif;padding:24px;line-height:1.6"><h2>오프라인 상태입니다</h2>' +
          '<p>한 번 이상 온라인에서 이 앱을 열면 이후에는 오프라인에서도 열립니다.</p></body></html>',
          { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
        );
      });
    });
  });
}

/* ---- 전략 3: 정적 자원 stale-while-revalidate ---- */
function staleWhileRevalidate(request) {
  return caches.open(SHELL_CACHE).then(function (cache) {
    return cache.match(request).then(function (cached) {
      var network = fetch(request).then(function (res) {
        if (res && res.ok) {
          try { cache.put(request, res.clone()); } catch (e) {}
        }
        return res;
      }).catch(function () { return null; });
      if (cached) return cached;
      return network.then(function (res) {
        return res || new Response('', { status: 504, statusText: 'Offline' });
      });
    });
  });
}

/* ---- fetch 라우팅 ---- */
self.addEventListener('fetch', function (event) {
  var request = event.request;
  if (!request || request.method !== 'GET') return;
  var url;
  try { url = new URL(request.url); } catch (e) { return; }
  if (url.origin !== self.location.origin) return; /* 외부 링크(출처 페이지 등)는 그대로 통과 */

  /* 코스맵 WebP → cache-first */
  if (url.pathname.indexOf(MAPS_MARK) !== -1 && /\.webp$/i.test(url.pathname)) {
    event.respondWith(cacheFirstMaps(request));
    return;
  }

  /* HTML 문서(네비게이션) → network-first */
  var isNavigate = request.mode === 'navigate' || /\/$/.test(url.pathname) || /\/index\.html?$/i.test(url.pathname);
  if (isNavigate) {
    event.respondWith(networkFirstShell(request));
    return;
  }

  /* 같은 출처 정적 자원 → stale-while-revalidate */
  event.respondWith(staleWhileRevalidate(request));
});
