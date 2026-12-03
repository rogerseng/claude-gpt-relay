import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Cerebro",
    short_name: "Cerebro",
    description: "One shared memory for GPT and Claude.",
    start_url: "/",
    display: "standalone",
    background_color: "#080E1D",
    theme_color: "#080E1D",
    icons: [
      { src: "/icon", sizes: "512x512", type: "image/png" },
      { src: "/apple-icon", sizes: "180x180", type: "image/png" },
    ],
  };
}
