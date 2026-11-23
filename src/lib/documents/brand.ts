import { LOGO_HEIGHT, LOGO_PNG_BASE64, LOGO_WIDTH } from "./logo-data";

/** Brand colours taken from the 10X Creative logo and sample documents. */
export const BRAND = {
  red: "#D71920",
  ink: "#1F2128",
  muted: "#6B7280",
  line: "#E5E7EB",
  soft: "#F7F7F8",
};

/** The 10X Creative logo (black wordmark) as an <img>, embedded as a data URI. */
export function logoSvg(height = 44): string {
  const w = Math.round((height * LOGO_WIDTH) / LOGO_HEIGHT);
  return `<img src="data:image/png;base64,${LOGO_PNG_BASE64}" width="${w}" height="${height}" alt="10X Creative" style="display:block;width:${w}px;height:${height}px">`;
}

export function brandLockup(height = 44): string {
  return `<div style="display:flex;align-items:center;gap:10px">${logoSvg(height)}<div style="line-height:1.1">
    <div style="font-size:${Math.max(8, Math.round(height * 0.2))}px;color:${BRAND.muted}">Digital Marketing &amp; Web Development</div>
  </div></div>`;
}

export const DOC_FONT_LINK =
  '<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800;900&display=swap" rel="stylesheet">';
