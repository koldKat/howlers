const path = require("node:path");

const messages = [
  "Погледнахме и под дивана. Намерихме три кубчета, но страницата я няма.",
  "Тук трябваше да има бисер, но някой го е прибрал на много тайно място.",
  "Следите от пастели стигат дотук. Оттук нататък моливът е бил в почивка.",
  "Кой премести страницата? По семейна традиция всички казват „Не аз!“",
  "Страницата играе на криеница и засега печели.",
  "Отворихме тетрадката на тази страница. Вътре имаше само трохи от бисквити.",
  "Този адрес е като чорап след пране: другият е тук, а този се е изпарил.",
  "Някой е сложил отметката на грешното място. Поне знаем къде е началото.",
  "Имаме нарисувана карта, но по нея всички пътища водят до хладилника.",
  "На вратата пише „Ей сега се връщам“. Почеркът е подозрително детски.",
];

function isDocumentRequest(req, pathname) {
  if (!["GET", "HEAD"].includes(req.method) || pathname.startsWith("/api/")) return false;
  const destination = req.headers["sec-fetch-dest"];
  if (destination) return ["document", "frame", "iframe"].includes(destination);
  return /\btext\/html\b/i.test(req.headers.accept || "") || !path.extname(pathname) || path.extname(pathname) === ".html";
}

function sendNotFoundPage(req, res) {
  res.writeHead(404, {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": res.getHeader("Cache-Control") || "no-store",
    "Referrer-Policy": "no-referrer",
    "X-Robots-Tag": res.getHeader("X-Robots-Tag") || "noindex",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; img-src 'self'; style-src 'self'; base-uri 'none'; frame-ancestors 'self'",
  });
  const message = messages[Math.floor(Math.random() * messages.length)];
  res.end(req.method === "HEAD" ? undefined : `<!doctype html>
<html lang="bg"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Страницата не е намерена | Семейни бисери</title><link rel="icon" href="/favicon.svg">
<link rel="stylesheet" href="/css/not-found.css"></head>
<body><main>
<img class="error-art" src="/icons/lost-under-the-sofa.webp" width="960" height="540" alt="Дете и коте търсят изгубена страница под дивана">
<p class="error-code">404 · Страницата не е намерена</p><h1>Къде се дяна страницата?</h1>
<p class="error-message">${message}</p><a href="/">← Към Семейни бисери</a></main></body></html>`);
}

module.exports = { isDocumentRequest, sendNotFoundPage };
