import { ImageResponse } from "next/og";

/** Relay's app icon, matching the logo: two linked rings on a lime to mint gradient. */
export function relayIcon(size: number) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="${size}" height="${size}"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#d6f97a"/><stop offset="0.55" stop-color="#a8ea5a"/><stop offset="1" stop-color="#6fdcbc"/></linearGradient></defs><rect width="64" height="64" rx="18" fill="url(#g)"/><circle cx="24" cy="32" r="11" fill="none" stroke="#12140f" stroke-width="5"/><circle cx="40" cy="32" r="11" fill="none" stroke="#12140f" stroke-width="5"/><path d="M32 24.6a11 11 0 0 1 0 14.8" fill="none" stroke="#d6f97a" stroke-width="5" stroke-linecap="round"/><circle cx="24" cy="32" r="3.2" fill="#12140f"/><circle cx="40" cy="32" r="3.2" fill="#12140f"/></svg>`;
  const src = `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
  return new ImageResponse(
    (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={src} width={size} height={size} alt="" />
    ),
    { width: size, height: size },
  );
}
