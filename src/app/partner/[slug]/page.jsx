import { permanentRedirect } from 'next/navigation';

export default async function Page({ params }) {
  const resolvedParams = await params;
  permanentRedirect(`/extell-partners/${resolvedParams?.slug || ''}`);
}
