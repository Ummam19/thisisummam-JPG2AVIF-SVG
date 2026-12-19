import { createRootRoute, HeadContent, Outlet, Scripts } from "@tanstack/react-router";
import { AuthProvider } from "@/lib/auth/provider";
import { PreviewHostBridge } from "@/components/preview-host-bridge";
import appCss from "../styles.css?url";
import { useEffect } from "react";

function ClickSound() {
  useEffect(() => {
    const audio = new Audio(`${import.meta.env.BASE_URL}click.mp3`);
    audio.preload = "auto";

    const handleClick = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;

      const button = target.closest(
        'button, [role="button"], input[type="button"], input[type="submit"], input[type="reset"]'
      );

      if (!button) return;
      if (button.matches(":disabled") || button.getAttribute("aria-disabled") === "true") return;

      const sound = audio.cloneNode(true) as HTMLAudioElement;
      sound.volume = audio.volume;
      sound.play().catch(() => {});
    };

    document.addEventListener("click", handleClick, true);
    return () => document.removeEventListener("click", handleClick, true);
  }, []);

  return null;
}

const APP_NAME = "thisisummam";

const themeBoot = `try{if(localStorage.getItem("ummam-theme")==="light")document.documentElement.classList.add("light")}catch(e){}`;

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: APP_NAME },
      {
        name: "description",
        content: "Convert JPG to AVIF or SVG in the browser. thisisummam.",
      },
      { name: "theme-color", content: "#000000" },
    ],
    links: [
      { rel: "icon", type: "image/svg+xml", href: "/jpg2avif-svg/favicon.svg" },
      { rel: "stylesheet", href: appCss },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Inter:wght@500;600;700;800&display=swap",
      },
      { rel: "manifest", href: "/jpg2avif-svg/__grok/manifest.webmanifest" },
      { rel: "apple-touch-icon", href: "/jpg2avif-svg/__grok/icon-180.png" },
    ],
  }),
  component: () => (
    <html lang="id" suppressHydrationWarning>
      <head>
        <HeadContent />
        <script dangerouslySetInnerHTML={{ __html: themeBoot }} />
      </head>
      <body>
        <ClickSound />
        <PreviewHostBridge />
        <AuthProvider>
          <Outlet />
        </AuthProvider>
        <Scripts />
      </body>
    </html>
  ),
});
