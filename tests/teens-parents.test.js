import { describe, it, expect } from 'vitest';
import fs from 'node:fs';

// #467: the age statement, the parent link, the minors section and the data notes are page content,
// so the tests read the pages the browser is served.
const page = (name) => fs.readFileSync(new URL(`../public/${name}`, import.meta.url), 'utf8');

it('discloses custom topic searches before submission and links to the privacy details (#520)', () => {
  const html = page('learn.html');
  expect(html).toMatch(/<summary>Add a topic<\/summary>[\s\S]*?id="add-topic-privacy"[^>]*>[^\n]*public research services[^\n]*href="\/privacy.html#custom-topic-research"[^\n]*\n\s*<div id="add-topic-form"/);
  expect(page('privacy.html')).toMatch(/id="custom-topic-research"[\s\S]*?arXiv, Semantic Scholar, OpenAlex,[\s\S]*?DuckDuckGo, YouTube through Invidious, and GitHub/);
});

describe('teens and parents pages (#467)', () => {
  it('signup asks for the age statement, as a required box shown only in signup mode', () => {
    const html = page('login.html');
    expect(html).toMatch(/id="age-field"[^>]*hidden/);
    expect(html).toMatch(/13 or older\. If I am under 18, I have a parent or guardian/);
    const js = page('login.js');
    expect(js).toContain("$('#age-statement').required = signup");
    expect(js).toContain("ageStatement: $('#age-statement').checked");
  });

  it('links the parent view beside signup and from the landing page, with a sample on the parent page', () => {
    expect(page('login.html')).toContain('href="/parent.html"');
    expect(page('index.html')).toMatch(/For parents/);
    expect(page('parent.html')).toMatch(/What the parent view shows/);
  });

  it('privacy has a Children and parents section covering age, providers, parent view and deletion', () => {
    const html = page('privacy.html');
    const section = html.slice(html.indexOf('id="children-and-parents"'));
    for (const word of ['13', 'OpenRouter', 'Anthropic', 'OpenAI', 'parent view', 'invite', 'delete']) {
      expect(section).toContain(word);
    }
    expect(html).toMatch(/off by default/);
    expect(html).not.toContain('no switch to stop');
  });

  it('puts a data note where students type, and adds no inline script or handler', () => {
    expect(page('learn.html')).toContain('id="onboarding-data-note"');
    expect(page('index.html')).toContain('id="demo-data-note"');
    for (const name of ['login.html', 'learn.html', 'index.html', 'privacy.html', 'parent.html']) {
      const html = page(name);
      expect(html).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>/);
      expect(html).not.toMatch(/\son[a-z]+=/i);
    }
  });

  it('has a learner-record toggle for life context, unchecked until the server says otherwise', () => {
    expect(page('learn.html')).toMatch(/<input type="checkbox" id="learner-context-optin" \/>/);
    expect(page('app.js')).toContain('contextOptIn');
  });

  it('treats a 5xx consent response as unconfirmed and reads the value back (#493)', () => {
    expect(page('app.js')).toContain('answered = res.status < 500;');
  });

  it('shows the age checkbox when an email link is refused for it (#493)', () => {
    const js = page('login.js');
    const callback = js.slice(js.indexOf("action: 'callback'"));
    expect(callback).toMatch(/age_statement_required'\) \{ needsAge = true; configure\(\); \}/);
  });

  it('says the demo answer stays in this tab, and limits self-deletion to self-signup accounts (#493)', () => {
    expect(page('index.html')).toMatch(/this tab keeps it until you close the tab/);
    expect(page('privacy.html')).toMatch(/self-signup account can delete it themselves/);
    expect(page('privacy.html')).not.toMatch(/A student can delete their account themselves/);
  });
});
