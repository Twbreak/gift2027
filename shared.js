// 主控台（index.html）和開獎頁（reveal.html）共用的工具
(() => {
  'use strict';

  const reduceMotion = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  // 用 crypto 亂數，避免偏差
  function randInt(n) {
    const limit = Math.floor(0x100000000 / n) * n;
    const buf = new Uint32Array(1);
    do { crypto.getRandomValues(buf); } while (buf[0] >= limit);
    return buf[0] % n;
  }

  /* ---------- 開獎碼 ----------
     把 {v, b, g, r}（版本、批次、送禮人、收禮人）打亂成一串看不出內容的字。
     注意：這是「防不小心看到」的混淆，不是真正的加密——
     任何人拿到開獎頁都能解開任何一組碼，保密靠的是「碼只私訊給本人」。

     ⚠ 已上線（https://twbreak.github.io/gift2027/），開獎碼已經或將會傳出去：
     不要改 keystream / checksum / toB64url / fromB64url / encode / decode 的算法，
     也不要改 v: 1 的檢查——改了之後，已傳出去的連結全部會顯示「打錯了」。
     要加新欄位可以，舊碼沒有那個欄位時要能照常顯示。 */

  const te = new TextEncoder();
  const td = new TextDecoder();

  function keystream(seed) { // mulberry32
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) & 255;
    };
  }

  function checksum(bytes) { // FNV-1a 折成 16 bit，用來抓打錯或沒複製完整
    let h = 0x811c9dc5;
    for (const b of bytes) { h ^= b; h = Math.imul(h, 0x01000193); }
    return ((h >>> 16) ^ h) & 0xffff;
  }

  function toB64url(bytes) {
    let s = '';
    for (const b of bytes) s += String.fromCharCode(b);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function fromB64url(str) {
    if (!/^[A-Za-z0-9_-]+$/.test(str)) return null;
    let s = str.replace(/-/g, '+').replace(/_/g, '/');
    while (s.length % 4) s += '=';
    const bin = atob(s);
    return Uint8Array.from(bin, (c) => c.charCodeAt(0));
  }

  function encode(obj) {
    const plain = te.encode(JSON.stringify(obj));
    const seedBytes = crypto.getRandomValues(new Uint8Array(4));
    const ks = keystream(new DataView(seedBytes.buffer).getUint32(0));
    const sum = checksum(plain);
    const out = new Uint8Array(6 + plain.length);
    out.set(seedBytes, 0);
    out[4] = (sum >> 8) ^ ks();
    out[5] = (sum & 255) ^ ks();
    for (let i = 0; i < plain.length; i++) out[6 + i] = plain[i] ^ ks();
    return toB64url(out);
  }

  // 可以丟整個連結進來，只取 # 後面
  function decode(input) {
    try {
      let code = String(input).trim();
      if (code.includes('#')) code = code.slice(code.lastIndexOf('#') + 1);
      code = decodeURIComponent(code).replace(/\s+/g, '');
      const bytes = fromB64url(code);
      if (!bytes || bytes.length < 8) return null;
      const ks = keystream(new DataView(bytes.buffer).getUint32(0));
      const sum = ((bytes[4] ^ ks()) << 8) | (bytes[5] ^ ks());
      const plain = bytes.slice(6).map((b) => b ^ ks());
      if (checksum(plain) !== sum) return null;
      const obj = JSON.parse(td.decode(plain));
      if (!obj || obj.v !== 1 || typeof obj.g !== 'string' || typeof obj.r !== 'string') return null;
      return obj;
    } catch {
      return null;
    }
  }

  /* ---------- 彩帶 ---------- */

  let cv = null;
  let ctx = null;
  let parts = [];
  let raf = 0;

  function celebrate(fromEl) {
    if (reduceMotion) return;
    if (!cv) {
      cv = document.createElement('canvas');
      cv.setAttribute('aria-hidden', 'true');
      cv.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:10';
      document.body.append(cv);
      ctx = cv.getContext('2d');
    }
    const dpr = window.devicePixelRatio || 1;
    cv.width = innerWidth * dpr;
    cv.height = innerHeight * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const r = fromEl ? fromEl.getBoundingClientRect() : { left: innerWidth / 2, top: innerHeight / 3, width: 0, height: 0 };
    const ox = r.left + r.width / 2;
    const oy = r.top + r.height / 2;
    const colors = ['#f2c14e', '#f8e09a', '#e85d75', '#5cc8c2', '#ffffff'];
    for (let i = 0; i < 150; i++) {
      parts.push({
        x: ox, y: oy,
        vx: (Math.random() - 0.5) * 16,
        vy: -Math.random() * 13 - 3,
        s: Math.random() * 7 + 4,
        c: colors[i % colors.length],
        rot: Math.random() * 6,
        vr: (Math.random() - 0.5) * 0.35,
        life: 0,
      });
    }
    if (!raf) raf = requestAnimationFrame(step);
  }

  function step() {
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    parts = parts.filter((p) => p.life < 150 && p.y < innerHeight + 30);
    for (const p of parts) {
      p.vy += 0.3; p.vx *= 0.985;
      p.x += p.vx; p.y += p.vy; p.rot += p.vr; p.life++;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.globalAlpha = Math.max(0, 1 - p.life / 150);
      ctx.fillStyle = p.c;
      ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2);
      ctx.restore();
    }
    raf = parts.length ? requestAnimationFrame(step) : 0;
  }

  window.Gift = { randInt, encode, decode, celebrate, reduceMotion };
})();
