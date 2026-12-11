'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { APP_ROOT, MIME, ROOT } = require('./config');
const { isLocalhost } = require("./http");
const { isDocumentRequest, sendNotFoundPage } = require("./not-found");
const DOMAIN_SCRIPT = path.join(APP_ROOT, 'shared', 'domain.js');

const adminPage = path.join(ROOT, "admin.html");
const adminAssets = new Set([path.join(ROOT, "css/admin.css"), path.join(ROOT, "js/admin.js")]);
const adminModules = path.join(ROOT, "js/admin") + path.sep;

function sendMissingFile(req, res, pathname) {
  if (isDocumentRequest(req, pathname)) return sendNotFoundPage(req, res);
  res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });
  res.end("Файлът не е намерен");
}

function serveFile(req, res, pathname) {
  const cleanPath = pathname === '/' ? '/index.html' : pathname;
  const filePath = pathname === '/js/domain.js'
    ? DOMAIN_SCRIPT
    : path.resolve(ROOT, cleanPath.replace(/^\/+/, ''));
  if (filePath !== DOMAIN_SCRIPT && filePath !== ROOT && !filePath.startsWith(ROOT + path.sep)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Забранен достъп');
    return;
  }
  if ((filePath === adminPage || adminAssets.has(filePath) || filePath.startsWith(adminModules)) && !isLocalhost(req)) {
    return sendMissingFile(req, res, pathname);
  }
  fs.readFile(filePath, (err, data) => {
    if (err) return sendMissingFile(req, res, pathname);
    const etag = `"${data.length}-${crypto.createHash('md5').update(data).digest('hex').slice(0, 8)}"`;
    const headers = {
      'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
      'ETag': etag,
    };
    if (req.headers['if-none-match'] === etag) {
      res.writeHead(304, headers);
      res.end();
      return;
    }
    res.writeHead(200, { ...headers, 'Content-Length': data.length });
    res.end(req.method === "HEAD" ? undefined : data);
  });
}

module.exports = { serveFile };
