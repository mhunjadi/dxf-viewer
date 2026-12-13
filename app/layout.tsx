import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Draftview | 2D DXF Viewer",
  description: "Open and inspect 2D DXF drawings in your browser.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
