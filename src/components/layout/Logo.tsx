import Image from "next/image";

// The IIT Ropar logo (public/iit-ropar-logo.png). It sits on a small white tile so it reads well on the dark top bar too.
// Same component on every page: the top bar (all signed-in pages) and the login / choose-role screens.
// height = fixed height in pixels. fill = take the full height of the box it is in (used by the top bar, so the logo is as tall as the bar).
// unoptimized = the file is sent exactly as it is. Without it, Next.js re-compresses the picture (smaller size, lower quality).
export function Logo({ height = 48, fill = false }: { height?: number; fill?: boolean }) {
  return (
    <Image
      src="/iit-ropar-logo.png"
      alt="Indian Institute of Technology Ropar"
      width={286} // the file's own size (pixels); it is only shown smaller than this, never stretched
      height={314}
      unoptimized
      priority
      className="shrink-0 rounded-[3px] bg-white p-0.5"
      style={{ height: fill ? "100%" : height, width: "auto" }}
    />
  );
}
