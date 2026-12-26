export const PUBLIC_APP_URL = "https://killswitch.apps.grok.bot";

export function xmlEscape(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function badgeMarkdown(botId: string): string {
  return `[![Protected by Killswitch](${PUBLIC_APP_URL}/api/public/badge/${botId}.svg)](${PUBLIC_APP_URL})`;
}

export function badgeHtml(botId: string): string {
  return `<a href="${PUBLIC_APP_URL}"><img src="${PUBLIC_APP_URL}/api/public/badge/${botId}.svg" alt="Protected by Killswitch" /></a>`;
}
