import type { Metadata, Viewport } from "next";
import "@fontsource-variable/inter";
import "./globals.css";
import { AppProvider } from "@/lib/store";
import { Shell } from "@/components/Shell";
import { ToastProvider } from "@/components/ui";

export const metadata: Metadata = {
  title: "GAVREN — Promise, Inspect, Prove",
  description: "Operations platform for rural craft enterprises: promise delivery dates, inspect quality, prove reliability to buyers.",
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#111827" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className="font-sans antialiased">
        <AppProvider>
          <ToastProvider>
            <Shell>{children}</Shell>
          </ToastProvider>
        </AppProvider>
      </body>
    </html>
  );
}
