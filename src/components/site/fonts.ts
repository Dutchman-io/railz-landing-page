import { Fraunces, IBM_Plex_Mono, Manrope } from "next/font/google";

/*
 * The marketing site's three faces, self-hosted by next/font. The same faces
 * the signed-in web app and zemfi-mobile use: the Fraunces serif for titles,
 * Manrope for text, Plex Mono for small labels. Each exposes a CSS variable
 * that the --display / --body / --mono tokens in site.css put in front of
 * their fallback stacks. Fraunces keeps its optical-size axis, as in (web).
 */

export const display = Fraunces({
  variable: "--font-display",
  subsets: ["latin"],
  axes: ["opsz"],
});

export const body = Manrope({
  variable: "--font-body",
  subsets: ["latin"],
});

export const mono = IBM_Plex_Mono({
  variable: "--font-mono",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
});
