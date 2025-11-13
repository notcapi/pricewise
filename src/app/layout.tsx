import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { cn } from "@/lib/utils";
import { Toaster } from "@/components/ui/toaster";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "PriceWise · Comparador responsable",
  description:
    "Metabúsqueda de e-commerce, scraping respetuoso con robots.txt y exportaciones (CSV, JSON, Excel) para inteligencia de precios.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es" suppressHydrationWarning>
      <body
        className={cn(
          inter.variable,
          "min-h-screen bg-background font-sans text-foreground antialiased",
        )}
      >
        <div className="relative flex min-h-screen flex-col">
          {children}
          <Toaster />
        </div>
      </body>
    </html>
  );
}
