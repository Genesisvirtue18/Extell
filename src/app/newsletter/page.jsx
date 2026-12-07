import SiteLayoutWrapper from '@/app/layout-wrapper';
import NewsletterPage from '@/pages/NewsletterPage';
import { canonicalUrl } from '@/lib/siteUrl';

export const metadata = {
  title: 'Newsletter | ExTell Systems',
  description: 'Read the latest news, insights, and updates from ExTell Systems.',
  alternates: { canonical: canonicalUrl('/newsletter') },
  openGraph: {
    title: 'Newsletter | ExTell Systems',
    description: 'Read the latest news, insights, and updates from ExTell Systems.',
    url: canonicalUrl('/newsletter'),
    siteName: 'ExTell Systems',
    type: 'website',
  },
};

export default function Page() {
  return <SiteLayoutWrapper><NewsletterPage /></SiteLayoutWrapper>;
}
