import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Adega Sync | Gestão de Estoque",
  description: "Gestão inteligente de estoque, produtos e movimentações para adegas.",
  applicationName: "Adega Sync",
  appleWebApp: { capable: true, statusBarStyle: "black-translucent", title: "Adega Sync" },
};
export const viewport: Viewport = {
  themeColor: "#08090d",
  width: "device-width",
  initialScale: 1,
};
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="pt-BR"><body>{children}</body></html>;
}