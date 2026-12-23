import { Directory, File, Paths } from 'expo-file-system';

export interface ParsedLinkMetadata {
  url: string;
  domain: string;
  title: string;
  description: string;
  imageUrl: string | null;
  faviconUrl: string | null;
  cachedThumbUri: string | null;
  fetchedAt: number | null;
}

const URL_REGEX = /https?:\/\/[^\s<>"'`)\]]+/gi;

export function extractUrlsFromText(text: string): string[] {
  if (!text) return [];
  const matches = text.match(URL_REGEX) ?? [];
  const unique = new Set<string>();
  for (const m of matches) {
    const validated = normalizeAndValidateUrl(m);
    if (validated) unique.add(validated);
  }
  return Array.from(unique);
}

export function normalizeAndValidateUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim().replace(/[.,;!?)]+$/, '');
  if (!trimmed) return null;
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    const host = parsed.hostname.toLowerCase();
    if (!host || !host.includes('.')) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function extractDomainFromUrl(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    return u.hostname.replace(/^www\./i, '');
  } catch {
    return rawUrl.replace(/^https?:\/\//i, '').replace(/^www\./i, '').split('/')[0] || 'link';
  }
}

function isSafeRemoteFetchHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (
    lower === 'localhost' ||
    lower === '127.0.0.1' ||
    lower === '0.0.0.0' ||
    lower.endsWith('.local') ||
    lower.startsWith('10.') ||
    lower.startsWith('192.168.') ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(lower)
  ) {
    return false;
  }
  return true;
}

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

function pickMetaContent(html: string, keys: string[]): string {
  for (const key of keys) {
    const re1 = new RegExp(
      `<meta[^>]+(?:property|name)=["']${key}["'][^>]+content=["']([^"']+)["'][^>]*>`,
      'i',
    );
    const m1 = html.match(re1);
    if (m1?.[1]) return decodeHtmlEntities(m1[1]);

    const re2 = new RegExp(
      `<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${key}["'][^>]*>`,
      'i',
    );
    const m2 = html.match(re2);
    if (m2?.[1]) return decodeHtmlEntities(m2[1]);
  }
  return '';
}

function resolveMaybeRelative(baseUrl: string, candidate?: string | null): string | null {
  if (!candidate || !candidate.trim()) return null;
  try {
    const resolved = new URL(candidate.trim(), baseUrl);
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') return null;
    return resolved.toString();
  } catch {
    return null;
  }
}

export function parseOpenGraphHtml(html: string, finalUrl: string): {
  title: string;
  description: string;
  imageUrl: string | null;
  faviconUrl: string | null;
} {
  const domain = extractDomainFromUrl(finalUrl);
  const ogTitle = pickMetaContent(html, ['og:title', 'twitter:title']);
  const tagTitleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
  const title = ogTitle || (tagTitleMatch?.[1] ? decodeHtmlEntities(tagTitleMatch[1]) : domain);

  const description = pickMetaContent(html, ['og:description', 'twitter:description', 'description']);
  const rawImage = pickMetaContent(html, ['og:image', 'og:image:secure_url', 'twitter:image']);
  const imageUrl = resolveMaybeRelative(finalUrl, rawImage);

  const iconMatch =
    html.match(/<link[^>]+rel=["'][^"']*icon[^"']*["'][^>]+href=["']([^"']+)["'][^>]*>/i) ??
    html.match(/<link[^>]+href=["']([^"']+)["'][^>]+rel=["'][^"']*icon[^"']*["'][^>]*>/i);
  const faviconUrl =
    resolveMaybeRelative(finalUrl, iconMatch?.[1]) ??
    `${new URL(finalUrl).origin}/favicon.ico`;

  return { title, description, imageUrl, faviconUrl };
}

async function cacheThumbnailLocally(imageUrl: string | null): Promise<string | null> {
  if (!imageUrl) return null;
  try {
    const dir = new Directory(Paths.document, 'link_cache');
    if (!dir.exists) dir.create({ intermediates: true });
    const ext = imageUrl.toLowerCase().includes('.png') ? 'png' : 'jpg';
    const fileName = `thumb_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.${ext}`;
    const targetFile = new File(dir, fileName);
    const downloaded = await File.downloadFileAsync(imageUrl, targetFile, { idempotent: true });
    return downloaded.uri;
  } catch {
    return null;
  }
}

export async function fetchRichLinkPreview(
  rawUrl: string,
  options: { allowNetwork?: boolean; timeoutMs?: number } = {},
): Promise<ParsedLinkMetadata> {
  const normalized = normalizeAndValidateUrl(rawUrl) ?? rawUrl.trim();
  const domain = extractDomainFromUrl(normalized);
  const fallback: ParsedLinkMetadata = {
    url: normalized,
    domain,
    title: domain,
    description: '',
    imageUrl: null,
    faviconUrl: null,
    cachedThumbUri: null,
    fetchedAt: null,
  };

  if (options.allowNetwork === false) {
    return fallback;
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(normalized);
  } catch {
    return fallback;
  }
  if (!isSafeRemoteFetchHost(parsedUrl.hostname)) {
    return fallback;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 6000);
  try {
    let currentUrl = normalized;
    let res: Response | null = null;
    for (let hop = 0; hop < 4; hop++) {
      let hopParsed: URL;
      try {
        hopParsed = new URL(currentUrl);
      } catch {
        return fallback;
      }
      if (!isSafeRemoteFetchHost(hopParsed.hostname)) {
        return fallback;
      }
      res = await fetch(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
        },
      });
      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location');
        if (!location) break;
        const resolved = resolveMaybeRelative(currentUrl, location);
        const validatedNext = resolved ? normalizeAndValidateUrl(resolved) : null;
        if (!validatedNext) return fallback;
        currentUrl = validatedNext;
        continue;
      }
      break;
    }

    if (!res) return fallback;
    const finalUrl = normalizeAndValidateUrl(res.url || currentUrl) ?? currentUrl;
    const finalDomain = extractDomainFromUrl(finalUrl);
    if (!res.ok) {
      return { ...fallback, url: finalUrl, domain: finalDomain, title: finalDomain };
    }
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('text/html') && !contentType.includes('xhtml')) {
      return { ...fallback, url: finalUrl, domain: finalDomain, title: finalDomain, fetchedAt: Date.now() };
    }
    const rawHtml = await res.text();
    const snippet = rawHtml.slice(0, 120_000);
    const meta = parseOpenGraphHtml(snippet, finalUrl);
    const cachedThumbUri = await cacheThumbnailLocally(meta.imageUrl);
    return {
      url: finalUrl,
      domain: finalDomain,
      title: meta.title || finalDomain,
      description: meta.description,
      imageUrl: meta.imageUrl,
      faviconUrl: meta.faviconUrl,
      cachedThumbUri,
      fetchedAt: Date.now(),
    };
  } catch {
    return fallback;
  } finally {
    clearTimeout(timer);
  }
}
