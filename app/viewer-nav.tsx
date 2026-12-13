import Link from "next/link";

export default function ViewerNav({ mode }: { mode: "2D" | "3D" }) {
  return (
    <nav className="viewer-nav" aria-label="Viewer mode">
      <Link href="/" aria-current={mode === "2D" ? "page" : undefined}>2D</Link>
      <Link href="/3d" aria-current={mode === "3D" ? "page" : undefined}>3D</Link>
    </nav>
  );
}
