'use strict';

hexo.extend.generator.register('home_posts_json', function (locals) {
  const posts = locals.posts
    .sort('-date')
    .filter((post) => post.published !== false)
    .map((post) => ({
      title: post.title || 'Untitled',
      path: '/' + post.path.replace(/^\/+/, ''),
      date: post.date ? post.date.format('YYYY-MM-DD') : '',
      categories: post.categories
        ? post.categories.toArray().map((c) => c.name)
        : [],
      tags: post.tags ? post.tags.toArray().map((t) => t.name) : []
    }));

  const payload = {
    generatedAt: new Date().toISOString(),
    stats: {
      posts: posts.length,
      categories: locals.categories ? locals.categories.length : 0,
      tags: locals.tags ? locals.tags.length : 0
    },
    posts
  };

  return {
    path: 'home/posts.json',
    data: JSON.stringify(payload)
  };
});
