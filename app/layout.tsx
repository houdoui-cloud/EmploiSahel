import type { Metadata, Viewport } from "next";
import { CitySync, Consent, Footer, Header } from "@/components/chrome";
import { brand } from "@/lib/brand";
import { indexingEnabled, siteUrl } from "@/lib/site";
import "./globals.css";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const index = indexingEnabled();
  return {
    metadataBase: new URL(siteUrl()),
    title: {
      default: `${brand.name} — emplois au Mali, au Burkina Faso et au Niger`,
      template: `%s · ${brand.name}`,
    },
    description: "Offres d'emploi au Mali, au Burkina Faso et au Niger. Recherche par métier, pays et ville.",
    robots: index ? { index: true, follow: true } : { index: false, follow: false },
    applicationName: brand.name,
  };
}

export const viewport: Viewport = {
  themeColor: "#1b4a38",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="fr">
      <body>
        <a className="skip" href="#contenu">
          Aller au contenu
        </a>
        <Header />
        {children}
        <Footer />
        <Consent />
        <CitySync />
      </body>
    </html>
  );
}
