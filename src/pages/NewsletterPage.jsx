'use client';

import { useEffect, useState } from 'react';
import { ArrowUpRight, CalendarDays, Newspaper } from 'lucide-react';
import PageHero from '../components/ui/PageHero';
import { newsletterFallback } from '../data/newsletterFallback';

const WORDPRESS_POSTS_URL =
  'https://blog.extellsystems.com/wp-json/wp/v2/posts';
const POSTS_PER_REQUEST = 100;
const POSTS_PER_PAGE = 6;

const fetchAllWordPressPosts = async () => {
  const allPosts = [];
  let page = 1;

  while (true) {
    const query = new URLSearchParams({
      per_page: String(POSTS_PER_REQUEST),
      page: String(page),
      _embed: '1',
    });
    const response = await fetch(`${WORDPRESS_POSTS_URL}?${query}`);
    if (!response.ok) throw new Error('WordPress feed unavailable');

    const pagePosts = await response.json();
    if (!Array.isArray(pagePosts)) throw new Error('Invalid WordPress feed');
    allPosts.push(...pagePosts);

    if (pagePosts.length < POSTS_PER_REQUEST) return allPosts;
    page += 1;
  }
};

const normalizePosts = (data) => {
  const posts = Array.isArray(data) ? data : data?.posts;
  if (!Array.isArray(posts)) throw new Error('Invalid newsletter feed');
  return posts.map((post) => ({
    id: post.id,
    title: post.title?.rendered || post.title || 'Untitled article',
    excerpt: post.excerpt?.rendered || post.excerpt || '',
    date: post.date || '',
    link: post.link || 'https://blog.extellsystems.com/',
    image:
      post._embedded?.['wp:featuredmedia']?.[0]?.source_url || post.image || null,
    imageAlt:
      post._embedded?.['wp:featuredmedia']?.[0]?.alt_text || post.imageAlt || '',
  }));
};

const plainText = (html) => {
  if (typeof window === 'undefined') return '';
  const documentFragment = new DOMParser().parseFromString(html, 'text/html');
  return documentFragment.body.textContent?.replace(/\s+/g, ' ').trim() || '';
};

const formatDate = (date) => {
  if (!date) return '';
  const parsed = new Date(date);
  if (Number.isNaN(parsed.getTime())) return '';
  return new Intl.DateTimeFormat('en', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(parsed);
};

export default function NewsletterPage() {
  const [posts, setPosts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [isFallback, setIsFallback] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const pageCount = Math.max(1, Math.ceil(posts.length / POSTS_PER_PAGE));
  const visiblePosts = posts.slice(
    (currentPage - 1) * POSTS_PER_PAGE,
    currentPage * POSTS_PER_PAGE,
  );

  useEffect(() => {
    let active = true;

    const loadPosts = async () => {
      try {
        let data;
        try {
          const response = await fetch('/newsletter-feed');
          if (!response.ok) throw new Error('Newsletter feed proxy unavailable');
          data = await response.json();
        } catch {
          data = await fetchAllWordPressPosts();
        }

        const loadedPosts = normalizePosts(data);
        if (active) setPosts(loadedPosts.length ? loadedPosts : newsletterFallback);
        if (active && !loadedPosts.length) setIsFallback(true);
      } catch {
        if (active) {
          setPosts(newsletterFallback);
          setIsFallback(true);
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    loadPosts();

    return () => { active = false; };
  }, []);

  return (
    <>
      <PageHero
        title="Newsletter"
        description="News, ideas, and updates from the ExTell Systems team."
        heroImage="/assets/homebg.jpg"
      />

      <section className="mx-auto max-w-7xl px-6 py-14">
        {loading ? (
          <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3" aria-label="Loading articles" role="status">
            {Array.from({ length: 6 }).map((_, index) => (
              <div key={index} className="animate-pulse overflow-hidden rounded-3xl border border-slate-200 bg-white">
                <div className="h-52 bg-slate-200" />
                <div className="space-y-3 p-6">
                  <div className="h-4 w-1/3 rounded bg-slate-200" />
                  <div className="h-6 w-5/6 rounded bg-slate-200" />
                  <div className="h-4 rounded bg-slate-100" />
                  <div className="h-4 w-2/3 rounded bg-slate-100" />
                </div>
              </div>
            ))}
          </div>
        ) : posts.length ? (
          <>
            {isFallback ? (
              <p className="mb-6 text-sm text-slate-500">
                Showing the latest available articles. Visit the{' '}
                <a className="font-semibold text-[#ed2125] underline" href="https://blog.extellsystems.com/">ExTell blog</a>{' '}
                for new posts.
              </p>
            ) : null}
            <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
            {visiblePosts.map((post) => {
              const title = plainText(post.title) || 'Read the latest from ExTell';
              const excerpt = plainText(post.excerpt);
              return (
                <a
                  key={post.id}
                  href={post.link}
                  className="group flex h-full flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm transition hover:-translate-y-1 hover:shadow-xl focus:outline-none focus:ring-2 focus:ring-[#ed2125]"
                >
                  {post.image ? (
                    <img src={post.image} alt={post.imageAlt || title} className="h-52 w-full object-cover" loading="lazy" />
                  ) : (
                    <div className="flex h-52 items-center justify-center bg-gradient-to-br from-slate-900 to-slate-700 text-white">
                      <Newspaper size={42} aria-hidden="true" />
                    </div>
                  )}
                  <div className="flex flex-1 flex-col p-6">
                    {post.date ? (
                      <p className="mb-3 flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-slate-500">
                        <CalendarDays size={14} aria-hidden="true" /> {formatDate(post.date)}
                      </p>
                    ) : null}
                    <h2 className="text-xl font-bold leading-snug text-slate-900 transition group-hover:text-[#ed2125]">{title}</h2>
                    {excerpt ? <p className="mt-3 line-clamp-3 text-sm leading-6 text-slate-600">{excerpt}</p> : null}
                    <span className="mt-4 inline-flex w-fit items-center gap-2 rounded-full bg-[#ed2125] px-5 py-2.5 text-sm font-semibold text-white transition group-hover:bg-[#cf1d20]">
                      Read More <ArrowUpRight size={16} aria-hidden="true" />
                    </span>
                  </div>
                </a>
              );
            })}
            </div>
            {pageCount > 1 ? (
              <nav aria-label="Newsletter pages" className="mt-10 flex items-center justify-center gap-5">
                <button
                  type="button"
                  onClick={() => setCurrentPage((page) => Math.max(1, page - 1))}
                  disabled={currentPage === 1}
                  className="rounded-full border border-slate-300 px-5 py-2.5 text-sm font-semibold text-slate-700 transition hover:border-[#ed2125] hover:text-[#ed2125] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Previous
                </button>
                <span aria-live="polite" className="text-sm font-medium text-slate-600">
                  Page {currentPage} of {pageCount}
                </span>
                <button
                  type="button"
                  onClick={() => setCurrentPage((page) => Math.min(pageCount, page + 1))}
                  disabled={currentPage === pageCount}
                  className="rounded-full border border-slate-300 px-5 py-2.5 text-sm font-semibold text-slate-700 transition hover:border-[#ed2125] hover:text-[#ed2125] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Next
                </button>
              </nav>
            ) : null}
          </>
        ) : <p className="text-sm text-slate-600">No newsletter articles are available right now.</p>}
      </section>
    </>
  );
}
