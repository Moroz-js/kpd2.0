import { lookup } from "node:dns/promises";
import { get } from "node:https";
import ipaddr from "ipaddr.js";
import { extensions } from "@/lib/documents";

// Never forward credentials or follow redirects. Pin the validated address for the TLS connection.
export async function documentTitle(url: URL) {
  try {
    const file = decodeURIComponent(url.pathname.split("/").pop() ?? "");
    if (extensions.some((ext) => file.toLowerCase().endsWith(ext))) return file.slice(0, 500);
    if (url.protocol !== "https:" || url.port || url.username || url.password) return null;
    const { address } = await lookup(url.hostname, { family: 4 });
    if (ipaddr.parse(address).range() !== "unicast") return null;
    return await new Promise<string | null>((resolve) => {
      const request = get(url, {
        agent: false, family: 4, signal: AbortSignal.timeout(3500),
        lookup: (_host, _options, callback) => callback(null, address, 4),
      }, (response) => {
        if (response.statusCode !== 200 || !response.headers["content-type"]?.startsWith("text/html")) {
          response.destroy();
          return resolve(null);
        }
        let html = "";
        response.setEncoding("utf8");
        response.on("data", (part) => {
          html += part;
          const title = html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1].trim();
          if (title || html.length > 131072) {
            resolve(title?.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'")
              .replace(/ - Google (Drive|Диск|Docs|Документы|Таблицы)$/i, "").slice(0, 500) || null);
            response.destroy();
          }
        });
        response.on("close", () => resolve(null));
        response.on("error", () => resolve(null));
      });
      request.on("error", () => resolve(null));
    });
  } catch { return null; }
}
