import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { isTrustedMarkdownLink } from '../../public/markdown-links.js';
import { lessonMarkdown } from '../../public/lesson-markdown.js';
import { courseBrowser } from '../../public/course-browser.js';
import { attachVoiceInput } from '../../public/voice-input.js';

// Load the vendored classic scripts in the same order as the learning page.
// The DOM doubles evaluate app.js in a VM and get its module imports in scope.
export function learnScripts(html, context) {
  for (const [, src] of html.matchAll(/<script src="(\/vendor\/[^"]+\.js)"><\/script>/g)) {
    vm.runInContext(readFileSync(new URL(`../../public${src}`, import.meta.url), 'utf8'), context);
  }
  context.isTrustedMarkdownLink = isTrustedMarkdownLink;
  context.lessonMarkdown = lessonMarkdown;
  context.attachVoiceInput = attachVoiceInput;
  addCourseBrowser(context);
  // #461: the DOM doubles are too thin for the preview module; tests/resource-preview.test.js runs it in a real browser.
  context.attachPreview = () => false;
}

// #460: the unit doubles track dialog state. The real-browser suite covers focus trapping and history.
export function trackLearnerPanels(get) {
  for (const id of ['#view-topics', '#view-chat', '#view-account', '#delete-account-confirmation']) {
    const dialog = get(id);
    Object.assign(dialog, {
      open: false,
      show() { this.open = true; },
      showModal() { this.open = true; },
      close() { this.open = false; },
    });
  }
}

const SHARED_IMPORT = /^import\s+\{[\s\S]*?\}\s+from\s+['"](?:\.|\.\.)\/(?:markdown-links|lesson-markdown|voice-input|resource-preview|course-browser)\.js['"];\n?/gm;
const LOCAL_JS_IMPORT = /^import\s+\{[\s\S]*?\}\s+from\s+['"](\.\/(?:js\/)?[^'"]+\.js)['"];\n?/gm;

export function browserSource(source, baseDir = new URL('../../public/', import.meta.url), seen = new Set()) {
  const isRoot = seen.size === 0;
  const inlined = [];
  const stripped = source
    .replace(SHARED_IMPORT, '')
    .replace(LOCAL_JS_IMPORT, (_m, rel) => {
      const target = new URL(rel, baseDir);
      if (seen.has(target.href)) return '';
      seen.add(target.href);
      const child = readFileSync(target, 'utf8');
      const childBase = new URL('./', target);
      inlined.push(browserSource(child, childBase, seen).replace(/^export\s+(?=(?:async\s+)?function\b|const\b|let\b)/gm, ''));
      return '';
    });
  const suffix = isRoot && inlined.length ? "\nif (typeof ctx !== 'undefined') Object.assign(globalThis, ctx);\n" : '';
  return [...inlined, stripped, suffix].join('\n');
}

export function addCourseBrowser(context) {
  context.courseBrowser = {
    ...courseBrowser,
    populateCategories: (...args) => courseBrowser.populateCategories(...args, context.document),
  };
}

// Resolve local `./css/*.css` @import rules so stylesheet tests work on modular CSS files.
export function readStylesheet(file) {
  const base = new URL(`../../public/${file}`, import.meta.url);
  const css = readFileSync(base, 'utf8');
  return css.replace(/^@import\s+url\(['"](\.\/[^'"]+)['"]\);\s*$/gm, (_m, rel) => {
    return readFileSync(new URL(rel, base), 'utf8');
  });
}
