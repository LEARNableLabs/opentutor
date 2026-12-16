// #461: preview a lesson's reading or video in the page instead of a new tab.
// Nothing is requested until the student presses Preview: no iframe, no image, no fetch.
// The server never fetches a student-reachable URL for this (SSRF); the browser asks
// Wikipedia and arXiv itself, and the frames are YouTube's no-cookie host and Vimeo's player.

const YT_ID = /^[\w-]{11}$/;
const VIMEO_ID = /^\d{5,12}$/;
const ARXIV_ID = /^(\d{4}\.\d{4,5}|[a-z-]+(\.[A-Z]{2})?\/\d{7})(v\d+)?$/;

// Returns what a url can be previewed as, or null: the link stays as it is.
export function classifyResource(raw) {
  let url;
  try { url = new URL(raw); } catch { return null; }
  if (url.protocol !== 'https:') return null;
  const host = url.hostname.replace(/\.$/, '').toLowerCase();

  let id = null;
  if (host === 'youtu.be') id = url.pathname.slice(1);
  else if (/^(www\.|m\.)?youtube(-nocookie)?\.com$/.test(host)) {
    if (url.pathname === '/watch') id = url.searchParams.get('v');
    else id = url.pathname.match(/^\/(?:embed|shorts)\/([\w-]{11})$/)?.[1] ?? null;
  }
  if (id && YT_ID.test(id)) return { kind: 'video', provider: 'YouTube', src: `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0` };

  if (host === 'vimeo.com' || host === 'www.vimeo.com') {
    const vid = url.pathname.match(/^\/(\d+)$/)?.[1];
    if (vid && VIMEO_ID.test(vid)) return { kind: 'video', provider: 'Vimeo', src: `https://player.vimeo.com/video/${vid}?autoplay=1&dnt=1` };
  }

  if (host === 'en.wikipedia.org') {
    const m = url.pathname.match(/^\/wiki\/([^/]+)$/);
    if (m && !m[1].includes(':')) return { kind: 'wikipedia', title: m[1] };
  }

  if (host === 'arxiv.org' || host === 'www.arxiv.org') {
    const m = url.pathname.match(/^\/(?:abs|pdf)\/(.+?)(?:\.pdf)?$/);
    if (m && ARXIV_ID.test(m[1])) return { kind: 'arxiv', id: m[1] };
  }
  return null;
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function openLink(href) {
  const a = el('a', 'preview-open', 'Open');
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  a.setAttribute('aria-label', 'Open the full page in a new tab');
  return a;
}

function card(href, { title, site, text, image }) {
  const box = el('div', 'preview-card');
  if (image) {
    const img = el('img', 'preview-thumb');
    img.alt = '';
    img.loading = 'lazy';
    img.referrerPolicy = 'no-referrer';
    img.src = image;
    box.appendChild(img);
  }
  const body = el('div', 'preview-body');
  body.appendChild(el('strong', 'preview-title', title));
  if (site) body.appendChild(el('span', 'preview-site', site));
  if (text) body.appendChild(el('p', 'preview-text', text));
  body.appendChild(openLink(href));
  box.appendChild(body);
  return box;
}

async function getJson(url, signal) {
  const res = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer', signal });
  if (!res.ok) throw new Error(`status ${res.status}`);
  return res;
}

async function wikipediaCard(href, info, signal) {
  const res = await getJson(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(decodeURIComponent(info.title))}`, signal);
  const data = await res.json();
  if (!data.extract) throw new Error('no summary');
  const image = data.thumbnail?.source;
  return card(href, {
    title: data.title || decodeURIComponent(info.title),
    site: 'Wikipedia',
    text: data.extract,
    image: typeof image === 'string' && image.startsWith('https://upload.wikimedia.org/') ? image : null,
  });
}

async function arxivCard(href, info, signal) {
  const res = await getJson(`https://export.arxiv.org/api/query?id_list=${encodeURIComponent(info.id)}`, signal);
  const doc = new DOMParser().parseFromString(await res.text(), 'application/xml');
  const entry = doc.getElementsByTagName('entry')[0];
  const field = (name) => entry?.getElementsByTagName(name)[0]?.textContent.replace(/\s+/g, ' ').trim();
  const title = field('title');
  const summary = field('summary');
  if (!title || !summary || title === 'Error') throw new Error('no entry');
  const authors = [...entry.getElementsByTagName('author')].map((a) => a.getElementsByTagName('name')[0]?.textContent.trim()).filter(Boolean);
  const byline = authors.length > 3 ? `${authors.slice(0, 3).join(', ')} et al.` : authors.join(', ');
  return card(href, { title, site: `arXiv · ${byline || info.id}`, text: summary });
}

function videoFrame(info) {
  const frame = el('iframe', 'preview-video');
  frame.title = `${info.provider} video`;
  frame.src = info.src;
  frame.loading = 'lazy';
  frame.referrerPolicy = 'strict-origin-when-cross-origin';
  frame.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
  frame.setAttribute('allowfullscreen', '');
  return frame;
}

// Adds a Preview button and its panel after a resource link. Anything not previewable
// is left alone. Returns true when a control was added.
export function attachPreview(item, link) {
  const info = classifyResource(link.href);
  if (!info) return false;
  const button = el('button', 'preview-toggle', 'Preview');
  button.type = 'button';
  button.setAttribute('aria-expanded', 'false');
  const panel = el('div', 'preview-panel');
  panel.hidden = true;
  panel.id = `preview-${Math.random().toString(36).slice(2, 10)}`;
  button.setAttribute('aria-controls', panel.id);
  let loaded = false;
  let controller = null;

  button.addEventListener('click', async () => {
    const open = button.getAttribute('aria-expanded') !== 'true';
    button.setAttribute('aria-expanded', String(open));
    button.textContent = open ? 'Hide preview' : 'Preview';
    panel.hidden = !open;
    if (!open) {
      // A frame left running keeps playing after it is hidden: drop it, load again on the next click.
      if (info.kind === 'video') { panel.replaceChildren(); loaded = false; }
      return;
    }
    if (loaded) return;
    loaded = true;
    if (info.kind === 'video') { panel.replaceChildren(videoFrame(info), openLink(link.href)); return; }
    panel.replaceChildren(el('p', 'preview-status', 'Loading…'));
    controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      panel.replaceChildren(await (info.kind === 'wikipedia' ? wikipediaCard : arxivCard)(link.href, info, controller.signal));
    } catch {
      // Blocked, offline or unknown to the service: the link still works, so say nothing alarming.
      loaded = false;
      panel.replaceChildren(el('p', 'preview-status', 'No preview available. '), openLink(link.href));
    } finally { clearTimeout(timer); }
  });

  item.append(' ', button, panel);
  return true;
}
