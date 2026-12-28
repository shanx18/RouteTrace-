import type { Platform } from '../engine/types';

export interface QuickTestUrl {
  label: string;
  url: string;
  tone?: 'emerald' | 'amber' | 'rose' | 'cyan';
}

export interface SampleConfig {
  id: string;
  label: string;
  badge: string;
  description: string;
  platform: Platform;
  testUrl: string;
  quickUrls: QuickTestUrl[];
  content: string;
}

export const SAMPLE_CONFIGS: SampleConfig[] = [
  {
    id: 'netlify-chaos',
    label: 'Broken SaaS _redirects',
    badge: 'Loop + Shadow + Open Redirect',
    description: 'Real-world production bugs: 2-hop loop, catch-all shadowing, 3-hop chain & open redirect.',
    platform: 'netlify',
    testUrl: 'https://myapp.com/blog/old-post?ref=twitter',
    quickUrls: [
      { label: '3-hop chain', url: 'https://myapp.com/blog/old-post?ref=twitter', tone: 'amber' },
      { label: 'Infinite loop', url: 'https://myapp.com/docs/getting-started', tone: 'rose' },
      { label: ':slug capture', url: 'https://myapp.com/blog/hello-world?utm=hn', tone: 'cyan' },
      { label: 'Open redirect', url: 'https://myapp.com/out/evil.com', tone: 'rose' },
      { label: '200 proxy', url: 'https://myapp.com/api/v1/users', tone: 'emerald' },
    ],
    content: `# RouteTrace Demo — Broken Production _redirects
# Try clicking diagnostics or changing the test URL!

# 1. Multi-hop redirect chain (3 hops)
/blog/old-post          /news/old-post             301
/news/old-post          /archive/old-post          301
/archive/old-post       /articles/2026/old-post    301

# 2. Infinite redirect loop (A -> B -> A)
/docs/getting-started   /learn/quickstart          301
/learn/quickstart       /docs/getting-started      301

# 3. Dynamic route capturing :slug param
/blog/:slug             /articles/:slug            302

# 4. Open redirect vulnerability (unvalidated external host)
/out/*                  https://:splat             302

# 5. API proxy rewrite (clean 200 match)
/api/*                  https://api.routetrace.dev/:splat  200!

# 6. Catch-all placed too early — shadows everything below!
/*                      /index.html                200

# 7. Dead / shadowed rules below catch-all
/pricing                /plans                     301
/about                  /company                   302
`,
  },
  {
    id: 'vercel-conflicts',
    label: 'Conflicting vercel.json',
    badge: 'Cycle + Duplicate',
    description: 'Vercel redirects & rewrites with an infinite loop, duplicate route, and open redirect.',
    platform: 'vercel',
    testUrl: 'https://myapp.com/v1/dashboard?tab=billing',
    quickUrls: [
      { label: 'Infinite loop', url: 'https://myapp.com/v1/dashboard?tab=billing', tone: 'rose' },
      { label: 'Shadowed rule', url: 'https://myapp.com/legacy/intro', tone: 'amber' },
      { label: 'Open redirect', url: 'https://myapp.com/redirect/evil.com', tone: 'rose' },
      { label: 'API rewrite', url: 'https://myapp.com/api/status', tone: 'emerald' },
    ],
    content: `{
  "redirects": [
    {
      "source": "/v1/dashboard",
      "destination": "/app/home",
      "permanent": true
    },
    {
      "source": "/app/home",
      "destination": "/v1/dashboard",
      "permanent": false
    },
    {
      "source": "/legacy/:slug*",
      "destination": "/docs/:slug*",
      "permanent": true
    },
    {
      "source": "/legacy/intro",
      "destination": "/welcome",
      "permanent": true
    },
    {
      "source": "/redirect/:url*",
      "destination": "https://:url*",
      "permanent": false
    },
    {
      "source": "/pricing",
      "destination": "/plans",
      "permanent": true
    },
    {
      "source": "/pricing",
      "destination": "/billing",
      "statusCode": 302
    }
  ],
  "rewrites": [
    {
      "source": "/api/:path*",
      "destination": "https://edge-api.routetrace.dev/:path*"
    },
    {
      "source": "/blog/:slug",
      "destination": "/posts/:slug"
    }
  ]
}`,
  },
  {
    id: 'nextjs-phases',
    label: 'Next.js Redirect Loop',
    badge: 'beforeFiles + Loop',
    description: 'next.config.ts with a 3-rule redirect cycle, shadowed dynamic rule, and API rewrites.',
    platform: 'nextjs',
    testUrl: 'https://myapp.com/en/docs/cli?utm=hn',
    quickUrls: [
      { label: '3-rule cycle', url: 'https://myapp.com/en/docs/cli?utm=hn', tone: 'rose' },
      { label: 'Shadowed sale', url: 'https://myapp.com/shop/sale', tone: 'amber' },
      { label: 'beforeFiles', url: 'https://myapp.com/healthz', tone: 'emerald' },
    ],
    content: `import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async redirects() {
    return [
      // 3-rule cycle: /en/docs/:slug -> /docs/:slug -> /guide/:slug -> /en/docs/:slug
      {
        source: "/en/docs/:slug",
        destination: "/docs/:slug",
        permanent: true,
      },
      {
        source: "/docs/:slug",
        destination: "/guide/:slug",
        permanent: true,
      },
      {
        source: "/guide/:slug",
        destination: "/en/docs/:slug",
        permanent: false,
      },
      // Broad rule shadows specific rule below
      {
        source: "/shop/:path*",
        destination: "/store/:path*",
        permanent: true,
      },
      {
        source: "/shop/sale",
        destination: "/campaigns/black-friday",
        permanent: false,
      },
    ];
  },

  async rewrites() {
    return {
      beforeFiles: [
        {
          source: "/healthz",
          destination: "/api/health",
        },
      ],
      afterFiles: [
        {
          source: "/api/:path*",
          destination: "https://internal.api.dev/:path*",
        },
      ],
      fallback: [
        {
          source: "/:path*",
          destination: "https://legacy.example.com/:path*",
        },
      ],
    };
  },
};

export default nextConfig;
`,
  },
  {
    id: 'nginx-regex',
    label: 'Nginx Rewrite Traps',
    badge: 'Regex + Self-Loop',
    description: 'nginx.conf with a classic self-referencing rewrite, permanent redirect loop & SPA fallback.',
    platform: 'nginx',
    testUrl: 'https://myapp.com/docs/v2/install',
    quickUrls: [
      { label: 'Self-loop', url: 'https://myapp.com/docs/v2/install', tone: 'rose' },
      { label: 'Login loop', url: 'https://myapp.com/login', tone: 'rose' },
      { label: 'Regex capture', url: 'https://myapp.com/v1/users/42', tone: 'cyan' },
      { label: 'Proxy pass', url: 'https://myapp.com/api/health', tone: 'emerald' },
    ],
    content: `server {
  listen 443 ssl http2;
  server_name myapp.com;

  # Classic Nginx self-loop (missing negative lookahead!)
  rewrite ^/docs/(.*)$ /docs/$1 permanent;

  # Clean API version bump rewrite
  rewrite ^/v1/([a-z]+)/([0-9]+)$ /v2/$1/$2 last;

  # Two-step redirect loop
  location /login {
    return 301 /signin;
  }

  location /signin {
    return 302 /login;
  }

  # Reverse proxy to backend service
  location /api/ {
    proxy_pass https://api.routetrace.dev;
  }

  # SPA fallback
  location / {
    try_files $uri $uri/ /index.html;
  }
}
`,
  },
  {
    id: 'clean-reference',
    label: 'Clean Production _redirects',
    badge: '0 Errors',
    description: 'Best-practice ordering: exact rules first, parameterized routes next, catch-all last.',
    platform: 'netlify',
    testUrl: 'https://myapp.com/blog/launch-day?ref=producthunt',
    quickUrls: [
      { label: ':slug redirect', url: 'https://myapp.com/blog/launch-day?ref=producthunt', tone: 'cyan' },
      { label: 'Featured exact', url: 'https://myapp.com/blog/featured', tone: 'amber' },
      { label: 'API proxy', url: 'https://myapp.com/api/ping', tone: 'emerald' },
      { label: 'SPA fallback', url: 'https://myapp.com/settings/profile', tone: 'emerald' },
    ],
    content: `# Clean Production _redirects (0 conflicts)
# Specific exact routes first
/blog/featured          /spotlight                         301
/github                 https://github.com/routetrace      302

# Parameterized routes second
/blog/:slug             /articles/:slug                    301
/docs/v1/:page          /docs/v2/:page                     308

# API proxy rewrite
/api/*                  https://api.routetrace.dev/:splat  200!

# SPA fallback catch-all MUST be last
/*                      /index.html                        200
`,
  },
];

export const DEFAULT_SAMPLE = SAMPLE_CONFIGS[0];
