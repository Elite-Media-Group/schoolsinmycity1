'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const container = 'GTM-KGQJJ7XG';
const tag = '<script async src="https://www.googletagmanager.com/gtm.js?id=' + container + '"></script>';
const skipDirectories = new Set(['node_modules', 'netlify', 'scripts', 'tools', 'docs', 'tests', 'test']);
const skipFiles = new Set(['404.html', '500.html', 'header.html', 'footer.html']);
const scripts = /<!--[\s\S]*?-->|<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;

function isContainerLoader(attrs, body) {
  if (attrs === undefined) return false;
  const src = attrs.match(/(?:^|\s)src\s*=\s*(['"])(.*?)\1/i)?.[2];
  if (!src) return body.includes(container) && /googletagmanager\.com\/gtm\.js/.test(body);
  let url;
  try { url = new URL(src, 'https://example.invalid'); } catch { return false; }
  return url.hostname === 'www.googletagmanager.com' && url.pathname === '/gtm.js' &&
    url.searchParams.get('id') === container;
}

function normalize(html) {
  let seen = false;
  const next = html.replace(scripts, (script, attrs, body) => {
    if (!isContainerLoader(attrs, body)) return script;
    if (seen) return '';
    seen = true;
    return script;
  });
  return seen ? next : next.replace(/<\/head\s*>/i, tag + '\n$&');
}

exports.onPostBuild = async ({ constants, utils }) => {
  const root = constants.PUBLISH_DIR;
  const metrics = { pages: 0, repaired: 0, excluded: 0, failures: [] };
  async function walk(dir) {
    for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!entry.name.startsWith('.') && !skipDirectories.has(entry.name)) await walk(file);
        continue;
      }
      if (!entry.isFile() || !/\.html?$/i.test(entry.name)) continue;
      const html = await fs.readFile(file, 'utf8');
      if (skipFiles.has(entry.name) || !/<html\b/i.test(html) || !/<\/head\s*>/i.test(html) ||
          /<meta\b[^>]*\bhttp-equiv\s*=\s*['"]?refresh\b/i.test(html)) {
        metrics.excluded++;
        continue;
      }
      metrics.pages++;
      const next = normalize(html);
      const count = [...next.matchAll(scripts)].filter(([, attrs, body]) => isContainerLoader(attrs, body)).length;
      if (count !== 1) metrics.failures.push(path.relative(root, file));
      else if (next !== html) {
        await fs.writeFile(file, next);
        metrics.repaired++;
      }
    }
  }
  await walk(root);
  console.log('EMG_GA4_COVERAGE ' + JSON.stringify(metrics));
  if (!metrics.pages || metrics.failures.length) utils.build.failBuild('GA4 HTML coverage failed; inspect EMG_GA4_COVERAGE');
};
