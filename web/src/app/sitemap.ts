import type { MetadataRoute } from "next";

import { SITE_URL } from "./seo";
import { siteRoutes } from "./site-routes";

export default function sitemap(): MetadataRoute.Sitemap {
  return siteRoutes.map(([path, lastModified]) => ({
    url: new URL(path, SITE_URL).toString(),
    lastModified: new Date(lastModified),
  }));
}
