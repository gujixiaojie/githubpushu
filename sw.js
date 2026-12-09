/* 离线缓存 v4（2026-12-09 重写）
 * v3 的问题：
 *   1) install 时预缓存 4 个数据 JSON（合计 6MB），新访客一进来就被强制下载全部数据；
 *   2) 页面 fetch 用 cache:"no-store"，Service Worker 又是网络优先，等于每次访问都重下 6MB。
 *
 * v4 策略：
 *   - install 只缓存页面骨架（HTML/图标 ~150KB），数据全部按需缓存；
 *   - 页面：网络优先 + 4 秒超时回落缓存（保证版本更新不滞后）；
 *   - 数据 JSON：stale-while-revalidate（先给缓存秒开，后台更新），
 *     数据本身有 max-age=600 + ETag，后台请求基本是 304，几乎不耗流量；
 *   - 静态资源：缓存优先 + 后台更新。
 */
var CACHE = "gh-tools-v4";
var SHELL = [
  "./", "./index.html", "./digest.html",
  "./manifest.webmanifest", "./icon.svg"
];
var NET_TIMEOUT = 4000;

/* 页面会给数据 URL 拼 ?v=10分钟桶 来绕 HTTP 缓存；缓存键要忽略 query，
   否则每 10 分钟就多存一份 6MB 数据，Cache Storage 会无限膨胀。 */
function keyFor(req) {
  var u = new URL(req.url);
  return new Request(u.origin + u.pathname, { method: "GET" });
}

function putCache(req, res) {
  if (!res || res.status !== 200) return;
  var copy = res.clone();
  caches.open(CACHE).then(function (c) { c.put(req, copy); }).catch(function () {});
}

self.addEventListener("install", function (e) {
  // 逐个缓存：旧版用 addAll，只要某个文件 404 就整体失败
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

function isPage(url, req) {
  if (req.mode === "navigate") return true;
  var p = url.pathname;
  return /\.html?$/.test(p) || p.endsWith("/");
}

function isData(url) {
  return /\.json$/.test(url.pathname);
}

self.addEventListener("fetch", function (e) {
  var req = e.request;
  if (req.method !== "GET") return;
  var url = new URL(req.url);
  if (url.origin !== location.origin) return;

  // 页面：网络优先，超时/失败回落缓存
  if (isPage(url, req)) {
    e.respondWith(new Promise(function (resolve) {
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
    }));
    return;
  }

  // 数据 JSON：先给缓存，后台静默更新（stale-while-revalidate）
  if (isData(url)) {
    var key = keyFor(req);
    e.respondWith(caches.open(CACHE).then(function (c) {
      return c.match(key).then(function (cached) {
        var net = fetch(req).then(function (res) {
          if (res && res.status === 200) c.put(key, res.clone());
          return res;
        });
        if (cached) {
          net.catch(function () {});
          return cached;
        }
        return net.catch(function () {
          return new Response("离线且无缓存", { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } });
        });
      });
    }));
    return;
  }

  // 其它静态资源：缓存优先 + 后台更新
  e.respondWith(caches.match(req).then(function (cached) {
    var net = fetch(req).then(function (res) { putCache(req, res); return res; })
      .catch(function () { return cached || new Response("离线且无缓存", { status: 503 }); });
    return cached || net;
  }));
});
