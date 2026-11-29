import { ImageResponse } from "next/og";

/** Relay's app icon, matching the logo: an open notebook with two voices joined by an arc. */
export function relayIcon(size: number) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="${size}" height="${size}"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#e07a5f"/><stop offset="1" stop-color="#b8452f"/></linearGradient></defs><rect width="64" height="64" rx="15" fill="url(#g)"/><path d="M12 22c6-3 13-3 20 1v25c-7-4-14-4-20-1z" fill="#f6f3ee"/><path d="M52 22c-6-3-13-3-20 1v25c7-4 14-4 20-1z" fill="#efe7da"/><path d="M21 30c3-11 19-11 22 0" fill="none" stroke="#f6f3ee" stroke-width="3.2" stroke-linecap="round"/><circle cx="21" cy="32" r="5" fill="#10a37f" stroke="#f6f3ee" stroke-width="2"/><circle cx="43" cy="32" r="5" fill="#c8553d" stroke="#f6f3ee" stroke-width="2"/><path d="M17 40h8M17 44h6M39 40h8M41 44h6" stroke="#c9bba5" stroke-width="1.6" stroke-linecap="round"/></svg>`;
  const src = `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
  return new ImageResponse(
    (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={src} width={size} height={size} alt="" />
    ),
    { width: size, height: size },
  );
}
