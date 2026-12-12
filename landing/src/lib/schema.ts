/**
 * Построители JSON-LD (schema.org). Узлы связаны через @id, чтобы Google/Яндекс
 * видели один сайт и одну организацию на всех страницах.
 */
import { SITE_NAME, botUrl } from '../config';

const abs = (site: URL, path: string): string => new URL(path, site).href;

export function organizationNode(site: URL): Record<string, unknown> {
  return {
    '@type': 'Organization',
    '@id': abs(site, '/#organization'),
    name: SITE_NAME,
    url: abs(site, '/'),
    logo: abs(site, '/apple-touch-icon.png'),
    sameAs: [botUrl()],
  };
}

export function websiteNode(site: URL): Record<string, unknown> {
  return {
    '@type': 'WebSite',
    '@id': abs(site, '/#website'),
    name: SITE_NAME,
    url: abs(site, '/'),
    inLanguage: 'ru-RU',
    publisher: { '@id': abs(site, '/#organization') },
  };
}

export function softwareNode(
  site: URL,
  description: string,
): Record<string, unknown> {
  return {
    '@type': 'SoftwareApplication',
    '@id': abs(site, '/#app'),
    name: SITE_NAME,
    description,
    applicationCategory: 'SportsApplication',
    operatingSystem: 'Web, Telegram',
    url: abs(site, '/'),
    installUrl: botUrl(),
    inLanguage: 'ru-RU',
    publisher: { '@id': abs(site, '/#organization') },
  };
}

export function faqNode(
  items: readonly { q: string; a: string }[],
): Record<string, unknown> {
  return {
    '@type': 'FAQPage',
    mainEntity: items.map((item) => ({
      '@type': 'Question',
      name: item.q,
      acceptedAnswer: { '@type': 'Answer', text: item.a },
    })),
  };
}

export function breadcrumbNode(
  site: URL,
  trail: readonly { name: string; path: string }[],
): Record<string, unknown> {
  return {
    '@type': 'BreadcrumbList',
    itemListElement: trail.map((crumb, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: crumb.name,
      item: abs(site, crumb.path),
    })),
  };
}

export function howToNode(
  site: URL,
  path: string,
  howTo: {
    name: string;
    steps: readonly { name: string; text: string; anchor: string }[];
  },
): Record<string, unknown> {
  return {
    '@type': 'HowTo',
    name: howTo.name,
    inLanguage: 'ru-RU',
    step: howTo.steps.map((step, i) => ({
      '@type': 'HowToStep',
      position: i + 1,
      name: step.name,
      text: step.text,
      url: abs(site, `${path}#${step.anchor}`),
    })),
  };
}
