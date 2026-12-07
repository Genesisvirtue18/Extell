const WORDPRESS_POSTS_URL = 'https://blog.extellsystems.com/wp-json/wp/v2/posts';
const POSTS_PER_REQUEST = 100;

export const revalidate = 3600;

export async function GET() {
  try {
    const posts = [];
    let page = 1;

    while (true) {
      const query = new URLSearchParams({
        per_page: String(POSTS_PER_REQUEST),
        page: String(page),
        _embed: '1',
      });
      const response = await fetch(`${WORDPRESS_POSTS_URL}?${query}`, {
        next: { revalidate },
        headers: { Accept: 'application/json' },
      });

      if (!response.ok) return Response.json({ posts: [] }, { status: 502 });

      const pagePosts = await response.json();
      if (!Array.isArray(pagePosts)) return Response.json({ posts: [] }, { status: 502 });
      posts.push(...pagePosts);

      if (pagePosts.length < POSTS_PER_REQUEST) break;
      page += 1;
    }

    return Response.json(
      posts.map((post) => ({
        id: post.id,
        title: post.title?.rendered || 'Untitled article',
        excerpt: post.excerpt?.rendered || '',
        date: post.date || '',
        link: post.link || 'https://blog.extellsystems.com/',
        image: post._embedded?.['wp:featuredmedia']?.[0]?.source_url || null,
        imageAlt: post._embedded?.['wp:featuredmedia']?.[0]?.alt_text || '',
      })),
      { headers: { 'Cache-Control': 's-maxage=3600, stale-while-revalidate=86400' } },
    );
  } catch {
    return Response.json({ posts: [] }, { status: 502 });
  }
}
