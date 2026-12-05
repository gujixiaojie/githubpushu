/* 离线缓存 v3
 * 2026-12-05 修复：旧版对所有请求用「缓存优先」（cached || network），
 * 而注释写的是网络优先，导致页面/数据永远滞后一个版本 —— 用户更新后
 * 第一次打开看到的仍是旧 HTML（表现为修好的页面依旧报 Failed to fetch）。
 * 现在：HTML 与 JSON 走网络优先（4 秒超时回落缓存），静态图标走缓存优先。
 */
var CACHE = "gh-tools-v3";
var SHELL = [
  "./", "./index.html", "./digest.html",
  "./manifest.webmanifest", "./icon.svg",
  "./data/projects.json", "./data/classic.json",
  "./data/star_history.json", "./hello.json"
];
var NET_TIMEOUT = 4000;

self.addEventListener("install", function (e) {
  // 逐个缓存：旧版用 addAll，只要某个文件 404/超时就整体失败，导致完全没有离线能力
  e.waitUntil(
    caches.open(CACHE).then(function (c) {
      return Promise.all(SHELL.map(function (u) {
        return c.add(new Request(u, { cache: "reload" })).catch(function () { return null; });
      }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener("activate", function (e) {
  e.waitUntil(
    caches.keys()
      .then(function (keys) {
        return Promise.all(keys.filter(function (k) { return k !== CACHE; })
          .map(function (k) { return caches.delete(k); }));
      })
      .then(function () { return self.clients.claim(); })
  );
});

function isFreshFirst(url, req) {
  if (req.mode === "navigate") return true;
  var p = url.pathname;
  if (/\.html?$/.test(p) || p.endsWith("/")) return true;
  if (/\/data\/[^/]+\.json$/.test(p)) return true;
  if (/\/hello\.json$/.test(p)) return true;
  return false;
}

function putCache(req, res) {
  if (!res || res.status !== 200) return;
  var copy = res.clone();
  caches.open(CACHE).then(function (c) { c.put(req, copy); }).catch(function () {});
}

self.addEventListener("fetch", function (e) {
  var req = e.request;
  if (req.method !== "GET") return;
  var url = new URL(req.url);
  if (url.origin !== location.origin) return;

  if (!isFreshFirst(url, req)) {
    // 静态资源：缓存优先 + 后台更新
    e.respondWith(
      caches.match(req).then(function (cached) {
        var net = fetch(req).then(function (res) { putCache(req, res); return res; })
          .catch(function () { return cached; });
        return cached || net;
      })
    );
    return;
  }

  // 页面与数据：网络优先，超时或失败才用缓存
  e.respondWith(
    new Promise(function (resolve) {
      var done = false;
      var timer = setTimeout(function () {
        if (done) return;
        done = true;
        caches.match(req).then(function (c) {
          resolve(c || fetch(req).catch(function () {
            return new Response("离线且无缓存", { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } });
          }));
        });
      }, NET_TIMEOUT);

      fetch(req).then(function (res) {
        if (done) { putCache(req, res); return; }
        done = true;
        clearTimeout(timer);
        putCache(req, res);
        resolve(res);
      }).catch(function () {
        if (done) return;
        done = true;
        clearTimeout(timer);
        caches.match(req).then(function (c) {
          resolve(c || new Response("网络不可用且无缓存", { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } }));
        });
      });
    })
  );
});
