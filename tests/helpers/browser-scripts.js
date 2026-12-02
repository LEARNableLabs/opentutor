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

export function browserSource(source) {
  return source.replace(/^import \{ (?:isTrustedMarkdownLink|lessonMarkdown|attachVoiceInput|attachPreview|courseBrowser) \} from '.\/(?:markdown-links|lesson-markdown|voice-input|resource-preview|course-browser)\.js';\n/gm, '');
}

export function addCourseBrowser(context) {
  context.courseBrowser = {
    ...courseBrowser,
    populateCategories: (...args) => courseBrowser.populateCategories(...args, context.document),
  };
}
