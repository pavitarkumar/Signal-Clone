import type { Metadata, Viewport } from "next";
import { ThemeSync } from "@/components/ui/ThemeSync";
import { ToastContainer } from "@/components/ui/Toast";
import "./globals.css";

export const metadata: Metadata = {
  title: "Relay — Private Messaging Demo",
  description: "Relay messaging web app (student demo inspired by Signal)",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
};

const THEME_INIT_SCRIPT = `(function(){try{var r=localStorage.getItem('signal_clone_settings');var t=r?(JSON.parse(r).theme||'light'):'light';var d=t==='dark'||(t==='system'&&window.matchMedia('(prefers-color-scheme: dark)').matches);if(d){document.documentElement.setAttribute('data-theme','dark');}else{document.documentElement.removeAttribute('data-theme');}var f32=document.getElementById('relay-favicon-32');if(f32)f32.setAttribute('href',d?'/brand/favicon-dark-32.png':'/brand/favicon-light-32.png');var f192=document.getElementById('relay-favicon-192');if(f192)f192.setAttribute('href',d?'/brand/icon-dark-192.png':'/brand/icon-light-192.png');var f512=document.getElementById('relay-favicon-512');if(f512)f512.setAttribute('href',d?'/brand/icon-dark-512.png':'/brand/icon-light-512.png');}catch(e){}})();`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <link
          id="relay-favicon-32"
          rel="icon"
          type="image/png"
          sizes="32x32"
          href="/brand/favicon-light-32.png"
        />
        <link
          id="relay-favicon-192"
          rel="icon"
          type="image/png"
          sizes="192x192"
          href="/brand/icon-light-192.png"
        />
        <link
          id="relay-favicon-512"
          rel="icon"
          type="image/png"
          sizes="512x512"
          href="/brand/icon-light-512.png"
        />
        <link
          rel="apple-touch-icon"
          sizes="180x180"
          href="/brand/apple-touch-icon.png"
        />
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="font-sans antialiased">
        <ThemeSync />
        {children}
        <ToastContainer />
      </body>
    </html>
  );
}
