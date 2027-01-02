import { selectLessonVideo } from '../lesson-video.js';
import { validateLessonScene } from '../lesson-scene.js';
import { validateLessonDashboard } from '../lesson-dashboard.js';
import { validateLessonSandbox } from '../lesson-sandbox.js';

const UPLOAD = 'upload.wikimedia.org';
const COMMONS = 'commons.wikimedia.org';
const COMMONS_PATH = '/wikipedia/commons/';

function title(value) {
  if (typeof value !== 'string') return null;
  const name = value.trim();
  return name && name.length <= 255 && !/[|<>[\]{}#\x00-\x1f]/u.test(name) ? name : null;
}

function webUrl(value) {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password && !url.port ? url : null;
  } catch { return null; }
}

function commonsImage(value, thumbnail = false) {
  const url = webUrl(value);
  if (url?.protocol !== 'https:' || !url.pathname.startsWith(COMMONS_PATH)) return null;
  // #285: Commons serves the same thumbnail path on the permitted upload host.
  if (thumbnail && url.hostname === 'thumb.wikimedia.org' && url.pathname.startsWith(COMMONS_PATH + 'thumb/')) {
    url.hostname = UPLOAD;
  }
  return url.hostname === UPLOAD ? url.origin + url.pathname : null;
}

async function wikiPage(host, titles, properties, signal) {
  const url = new URL(`https://${host}/w/api.php`);
  url.search = new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', redirects: '1', titles, ...properties });
  const response = await fetch(url, {
    redirect: 'error', signal,
    headers: { 'User-Agent': 'OpenTutor/1.0 (https://github.com/LEARNableLabs/opentutor)' },
  });
  if (!response.ok) {
    await response.body?.cancel();
    return null;
  }
  return (await response.json()).query?.pages?.[0];
}

function plainMetadata(value) {
  if (typeof value !== 'string') return '';
  const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
  return value.replace(/<[^>]*>/g, '').replace(/&(amp|lt|gt|quot|apos|nbsp|#\d+|#x[\da-f]+);/gi, (entity, key) => {
    if (Object.hasOwn(entities, key)) return entities[key];
    const point = Number(key.replace(/^#x/i, '0x').replace(/^#/, ''));
    return point > 0 && point <= 0x10ffff && (point < 0xd800 || point > 0xdfff) ? String.fromCodePoint(point) : entity;
  }).replace(/\s+/g, ' ').trim().slice(0, 200);
}

async function resolveLessonImage(selection) {
  const article = title(selection.article);
  let file = title(selection.file);
  if (file ? !/^File:.+/i.test(file) : !article || /^(?:https?:|\/\/)/i.test(article)) return null;

  try {
    // #285: Both calls, including response bodies, share one planning-time budget.
    const signal = AbortSignal.timeout(3500);
    let lead;
    if (!file) {
      const page = await wikiPage('en.wikipedia.org', article, { prop: 'pageimages', piprop: 'name|original' }, signal);
      lead = commonsImage(page?.original?.source);
      const name = title(page?.pageimage);
      if (!lead || !name) return null;
      file = `File:${name}`;
    }

    const page = await wikiPage(COMMONS, file, {
      prop: 'imageinfo', iiprop: 'url|mime|extmetadata', iiurlwidth: '640',
      iiextmetadatafilter: 'Artist|LicenseShortName|LicenseUrl',
    }, signal);
    const info = page?.imageinfo?.[0];
    const original = commonsImage(info?.url);
    // #285: An English Wikipedia file can shadow a different Commons file of the same name.
    if (!original || (lead && original !== lead) || !info.mime?.startsWith('image/')) return null;
    const filePage = webUrl(info.descriptionurl);
    if (filePage?.origin !== `https://${COMMONS}` || !filePage.pathname.startsWith('/wiki/File:')) return null;

    const meta = info.extmetadata;
    const license = plainMetadata(meta?.LicenseShortName?.value);
    if (!license) return null;
    const artist = plainMetadata(meta?.Artist?.value);
    // #285: Commons omits LicenseUrl for some public-domain files.
    const licenseUrl = webUrl(meta?.LicenseUrl?.value)?.href;
    const url = commonsImage(info.thumburl, true) || original;
    const caption = typeof selection.caption === 'string' ? selection.caption.trim().slice(0, 200) : '';
    return { kind: 'image', url, caption, attribution: { artist, license, ...(licenseUrl && { licenseUrl }), fileUrl: filePage.href } };
  } catch { return null; } // #285: A missing illustration must leave the lesson playable.
}

export function selectSceneVisual(selection) {
  const scene = selection?.kind === 'scene' && validateLessonScene(selection.scene);
  return scene ? { visual: { kind: 'scene', scene } } : null;
}

export function selectDashboardVisual(selection) {
  const dashboard = selection?.kind === 'dashboard' && validateLessonDashboard(selection.dashboard);
  return dashboard ? { visual: { kind: 'dashboard', dashboard } } : null;
}

export function selectSandboxVisual(selection) {
  const sandbox = selection?.kind === 'sandbox' && validateLessonSandbox(selection.sandbox);
  return sandbox ? { visual: { kind: 'sandbox', sandbox } } : null;
}

export async function selectLessonVisual(selection, videoResources, { sceneVisual = false, dashboardVisual = sceneVisual, sandboxVisual = sceneVisual } = {}) {
  if (selection?.kind === 'scene') return sceneVisual ? selectSceneVisual(selection) : null;
  if (selection?.kind === 'dashboard') return dashboardVisual ? selectDashboardVisual(selection) : null;
  if (selection?.kind === 'sandbox') return sandboxVisual ? selectSandboxVisual(selection) : null;
  if (selection?.kind !== 'image') return selectLessonVideo(selection, videoResources);
  const visual = await resolveLessonImage(selection);
  return visual && { visual };
}
