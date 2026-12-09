import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Adega | Estoque",
  description: "Controle de estoque e movimentações da adega",
  applicationName: "Adega Estoque",
  appleWebApp: { capable: true, statusBarStyle: "black-translucent", title: "Adega" },
};
export const viewport: Viewport = {
  themeColor: "#101114",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
};
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="pt-BR"><body>{children}</body></html>;
}