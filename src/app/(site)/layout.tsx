import Header from "@/components/layout/header";
import Footer from "@/components/layout/footer";
import { SeasonalExperience } from "@/components/common/SeasonalExperience";

export default function SiteLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <SeasonalExperience>
      <Header />
      {children}
      <Footer />
    </SeasonalExperience>
  );
}
