import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "BizFlow",
    short_name: "BizFlow",
    description: "Private Diamond Business Management Platform",
    start_url: "/trading",
    display: "standalone",
    background_color: "#0b0d0c",
    theme_color: "#26774b",
  };
}
