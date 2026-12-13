import type { Metadata } from "next";
import ModelViewer from "./viewer";

export const metadata: Metadata = {
  title: "Draftview | 3D DXF Viewer",
  description: "Open and orbit 3D DXF models in your browser.",
};

export default function ModelPage() {
  return <ModelViewer />;
}
