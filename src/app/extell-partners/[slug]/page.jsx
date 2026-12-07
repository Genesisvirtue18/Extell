import SiteLayoutWrapper from '@/app/layout-wrapper';
import PartnerDetailPage from '@/pages/PartnerDetailPage';
import { canonicalUrl } from '@/lib/siteUrl';

export async function generateMetadata({ params }) {
  const { slug } = await params;
  const partnerName = (slug || 'partner')
    .split('-').filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join(' ');

  return {
    title: { absolute: `${partnerName.slice(0, 35).trimEnd()} | ExTell Systems` },
    description: 'Partner detail page for ExTell Systems channel partners.',
    alternates: { canonical: canonicalUrl(`/extell-partners/${slug}`) },
  };
}

export default async function Page({ params }) {
  const { slug } = await params;
  return <SiteLayoutWrapper><PartnerDetailPage partnerSlug={slug || ''} /></SiteLayoutWrapper>;
}
