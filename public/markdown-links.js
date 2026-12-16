// #290: Check parsed destinations on the web with the same rules as the server.
export const WIKIPEDIA = /^https:\/\/en\.wikipedia\.org\/wiki\/[^\s?#]+$/;
const YOUTUBE_SEARCH = /^https:\/\/www\.youtube\.com\/results\?search_query=[^\s#]+$/;

export function isTrustedMarkdownLink(url, resources) {
  if (!/^https?:\/\//.test(url)) return false;
  let target;
  try { target = new URL(url); } catch { return false; }
  return resources.has(url)
    || (WIKIPEDIA.test(url) && WIKIPEDIA.test(target.href))
    || (YOUTUBE_SEARCH.test(url) && YOUTUBE_SEARCH.test(target.href));
}
