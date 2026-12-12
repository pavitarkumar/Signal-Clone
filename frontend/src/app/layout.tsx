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

const THEME_INIT_SCRIPT = `(function(){try{var r=localStorage.getItem('signal_clone_settings');var t=r?(JSON.parse(r).theme||'light'):'light';var d=t==='dark'||(t==='system'&&window.matchMedia('(prefers-color-scheme: dark)').matches);if(d){document.documentElement.setAttribute('data-theme','dark');}else{document.documentElement.removeAttribute('data-theme');}}catch(e){}})();`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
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
