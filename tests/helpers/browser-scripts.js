import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { isTrustedMarkdownLink } from '../../public/markdown-links.js';
import { lessonMarkdown } from '../../public/lesson-markdown.js';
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
}

export function browserSource(source) {
  return source.replace(/^import \{ (?:isTrustedMarkdownLink|lessonMarkdown|attachVoiceInput) \} from '.\/(?:markdown-links|lesson-markdown|voice-input)\.js';\n/gm, '');
}
