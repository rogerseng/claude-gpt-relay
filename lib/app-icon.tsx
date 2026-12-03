import { ImageResponse } from "next/og";
import { cerebroMarkSvg } from "./cerebro-mark";

/** Cerebro's app icon, the same mark as the page logo. */
export function cerebroIcon(size: number) {
  const src = `data:image/svg+xml;base64,${Buffer.from(cerebroMarkSvg(size)).toString("base64")}`;
  return new ImageResponse(
    (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={src} width={size} height={size} alt="" />
    ),
    { width: size, height: size },
  );
}

/** Old name, kept so nothing that imports it breaks. */
export const relayIcon = cerebroIcon;
