// The words of the stop cards, the map and the résumé. The title page is in index.html, buttons and messages are in
// ui.js and main.js, and some names and numbers are also built into the scenery (see README.md).

export const PERSON = {
  name: 'Uday Gupta',
  fullName: 'Uday Kumar Gupta',
  role: 'Backend engineer (SDE-1)',
  place: 'Bengaluru, India',
  email: 'udaydevelops@gmail.com',
  pdf: '', // put your PDF into assets/ and its path here ('assets/resume.pdf'): the résumé page then offers it
  links: [
    { label: 'LinkedIn', href: 'https://www.linkedin.com/in/uday-gupta1104/' },
    { label: 'GitHub', href: 'https://github.com/udaykumargupta' },
    { label: 'LeetCode', href: 'https://leetcode.com/u/uday_gupta11/' },
  ],
};

const MTX = 'https://github.com/udaykumargupta/MetaTradeX-FullStack';
const SPC = 'https://github.com/udaykumargupta/SponsorConnect';
const LC = 'https://leetcode.com/u/uday_gupta11/';
const CF = 'https://codeforces.com/profile/14Gingka';
const CC = 'https://www.codechef.com/users/uday_gupta11';
const GFG = 'https://www.geeksforgeeks.org/user/udaygupta04/';

// fn: the call on the stack.  sign: the short name on a road sign.
export const STOPS = {
  start: {
    fn: 'start( )',
    sign: 'Start',
    title: 'Start',
    sub: 'The root of the tree',
    blocks: [
      {
        h: 'How this works',
        p: 'Every roundabout is a function call: its side roads are the stops, and its last exit calls the next chapter. Take the first exit you have not taken yet, and you are doing a depth-first search.',
        facts: [],
      },
    ],
    stats: [],
    tags: [],
    links: [],
  },
  learn: {
    fn: 'learn( )',
    sign: 'learn( )',
    title: 'Learn',
    sub: 'IIIT Kota, and the chess team',
    blocks: [{ h: '', p: 'Computer science at IIIT Kota, and captain of its chess team.', facts: [] }],
    stats: [],
    tags: [],
    links: [],
  },
  iiit: {
    fn: 'iiit( )',
    sign: 'IIIT Kota',
    title: 'IIIT Kota',
    sub: 'Indian Institute of Information Technology, Kota',
    when: 'Nov 2022 to Aug 2026',
    stats: [{ n: '8.62', label: 'CGPA, out of 10' }],
    blocks: [
      { h: 'B.Tech, Computer Science and Engineering', p: 'Graduated in August 2026.', facts: [] },
      { h: 'ALGORITHMUS', p: 'Core member of the competitive programming club, 2023 to 2026.', facts: [] },
      {
        h: 'Before college',
        p: 'Senior Secondary (Class XII) at G.N. National Public School, Gorakhpur, 2021: 90.6%.',
        facts: [],
      },
    ],
    tags: [],
    links: [],
  },
  chess: {
    fn: 'chess( )',
    sign: 'Chess',
    title: 'Chess',
    sub: 'Captain, IIIT Kota chess team',
    when: '2024 to 2026',
    stats: [{ n: 'Silver', label: 'Intra-IIIT tournament' }],
    blocks: [
      {
        h: 'Leading the team',
        p: 'Captained the college chess team for two years and led it at Inter-IIIT tournaments.',
        facts: [],
      },
    ],
    tags: [],
    links: [],
  },
  compete: {
    fn: 'compete( )',
    sign: 'compete( )',
    title: 'Compete',
    sub: 'Competitive programming',
    blocks: [{ h: '', p: 'Four judges, four ratings: LeetCode, Codeforces, CodeChef and GeeksforGeeks.', facts: [] }],
    stats: [],
    tags: [],
    links: [],
  },
  leetcode: {
    fn: 'leetcode( )',
    sign: 'LeetCode',
    title: 'LeetCode',
    sub: 'Knight badge',
    stats: [
      { n: '1982', label: 'Peak rating' },
      { n: '1300+', label: 'Problems solved' },
      { n: '90+', label: 'Contests' },
    ],
    blocks: [],
    tags: [],
    links: [{ label: 'LeetCode profile', href: LC }],
  },
  codeforces: {
    fn: 'codeforces( )',
    sign: 'Codeforces',
    title: 'Codeforces',
    sub: 'Specialist',
    stats: [{ n: '1442', label: 'Peak rating' }],
    blocks: [],
    tags: [],
    links: [{ label: 'Codeforces profile', href: CF }],
  },
  codechef: {
    fn: 'codechef( )',
    sign: 'CodeChef',
    title: 'CodeChef',
    sub: '3 star',
    stats: [{ n: '1735', label: 'Rating' }],
    blocks: [],
    tags: [],
    links: [{ label: 'CodeChef profile', href: CC }],
  },
  gfg: {
    fn: 'geeksforgeeks( )',
    sign: 'GeeksforGeeks',
    title: 'GeeksforGeeks',
    sub: '4 star',
    stats: [
      { n: '1833', label: 'Peak rating' },
      { n: '350+', label: 'Problems solved' },
      { n: '58', label: 'Rank at IIIT Kota' },
    ],
    blocks: [],
    tags: [],
    links: [{ label: 'GeeksforGeeks profile', href: GFG }],
  },
  build: {
    fn: 'build( )',
    sign: 'build( )',
    title: 'Build',
    sub: 'Things I built on my own time',
    blocks: [{ h: '', p: 'Two full-stack projects: a trading platform and a sponsorship marketplace.', facts: [] }],
    stats: [],
    tags: [],
    links: [],
  },
  metatradex: {
    fn: 'metaTradeX( )',
    sign: 'MetaTradeX',
    title: 'MetaTradeX',
    sub: 'Full-stack cryptocurrency trading platform',
    when: 'Sep 2024 to Mar 2025',
    stats: [
      { n: '100+', label: 'Coins with live price graphs' },
      { n: '80%', label: 'Of queries answered by the chatbot' },
    ],
    blocks: [
      {
        h: 'Trade, watch, pay',
        p: 'Real-time dashboards, live price graphs and Razorpay payments, with a wallet that tracks the portfolio and every transaction.',
        facts: [],
      },
      {
        h: 'Assistant and sign-in',
        p: 'An AI chatbot on the Gemini API, and JWT auth with two-factor authentication.',
        facts: [],
      },
    ],
    tags: ['Spring Boot', 'Spring Security', 'MySQL', 'React.js', 'Gemini API'],
    links: [{ label: 'MetaTradeX on GitHub', href: MTX }],
  },
  sponsor: {
    fn: 'sponsorConnect( )',
    sign: 'Sponsor Connect',
    title: 'Sponsor Connect',
    sub: 'Microservices sponsorship marketplace',
    when: 'Apr 2025 to Aug 2025',
    stats: [
      { n: '+30–40%', label: 'User engagement' },
      { n: '15–20%', label: 'Less time to sign up' },
    ],
    blocks: [
      { h: 'Offers from end to end', p: 'Send, negotiate and manage an offer in one workflow.', facts: [] },
      {
        h: 'A feed worth following',
        p: 'Real-time feed, hashtags, mentions and follow graphs, plus Google OAuth 2.0 sign-in and an admin moderation dashboard.',
        facts: [],
      },
    ],
    tags: ['Spring Boot', 'Microservices', 'React.js', 'Redux', 'MySQL'],
    links: [{ label: 'Sponsor Connect on GitHub', href: SPC }],
  },
  work: {
    fn: 'work( )',
    sign: 'work( )',
    title: 'Work',
    sub: 'Upstox, then CoinSwitch',
    blocks: [{ h: '', p: 'Backend engineering on trading platforms, in Java and Go.', facts: [] }],
    stats: [],
    tags: [],
    links: [],
  },
  upstox: {
    fn: 'upstox( )',
    sign: 'Upstox',
    title: 'Upstox',
    sub: 'Software Development Engineer Intern, Bengaluru',
    when: 'Nov 2025 to Jan 2026',
    stats: [
      { n: '15+', label: 'Services moved from Java 11 to 21' },
      { n: '~20%', label: 'Better service performance' },
      { n: '~50%', label: 'Fewer false audit alerts' },
    ],
    blocks: [
      {
        h: 'The Java 21 upgrade',
        p: 'Migrated production Spring Boot microservices across the broking platform, including framework and dependency upgrades.',
        facts: [],
      },
      {
        h: 'Fewer false alarms',
        p: 'Built audit and re-audit workflows that reconcile internal user positions against client positions.',
        facts: [],
      },
    ],
    tags: ['Java', 'Spring Boot', 'SQL', 'AWS'],
    links: [],
  },
  coinswitch: {
    fn: 'coinswitch( )',
    sign: 'CoinSwitch',
    title: 'CoinSwitch',
    sub: 'Software Development Engineer 1, Backend, Bengaluru',
    when: 'Jan 2026 to present',
    stats: [
      { n: '35 → 1', label: 'Node.js pods to one Go deployment' },
      { n: '~620', label: 'Markets streaming' },
      { n: '+30%', label: 'Capital efficiency' },
    ],
    blocks: [
      {
        h: 'Live prices, moved while running',
        p: 'Price streams moved from Redis to NATS and their service rewritten in Go, without downtime.',
        facts: [],
      },
      {
        h: 'Eleven order streams',
        p: 'Moved to a larger Redis of their own, one by one, each with an instant way back.',
        facts: [],
      },
      {
        h: 'Request-for-quote pricing',
        p: 'A slippage guard before the trade, a price from real order-book depth after it.',
        facts: [],
      },
      {
        h: 'Many users, one account',
        p: 'Order routing that needs less capital, with a safety net for volatile markets.',
        facts: [],
      },
    ],
    tags: ['Go', 'Python', 'NATS', 'Redis', 'PostgreSQL', 'etcd', 'Docker', 'Grafana', 'AWS'],
    links: [],
  },
  skills: {
    fn: 'skills( )',
    sign: 'Skills',
    title: 'Skills',
    sub: 'What I work with',
    stats: [],
    blocks: [
      {
        h: 'Used in production',
        p: '',
        facts: [
          'Go and Python',
          'Java and Spring Boot',
          'PostgreSQL and SQL',
          'Redis, Redis Streams and NATS',
          'AWS, Docker, Grafana and etcd',
          'Microservices',
        ],
      },
      {
        h: 'Also at hand',
        p: 'C/C++, JavaScript, Hibernate, MySQL, MongoDB, React.js and Redux.',
        facts: [],
      },
      {
        h: 'Fundamentals',
        p: 'Data structures and algorithms, OOP, operating systems, computer networks, DBMS and system design.',
        facts: [],
      },
    ],
    tags: [],
    links: [],
  },
  contact: {
    fn: 'contact( )',
    sign: 'Contact',
    title: 'Say hello',
    sub: 'Based in Bengaluru, India',
    stats: [],
    email: true,
    blocks: [{ h: '', p: 'Email is the fastest way to reach me.', facts: [] }],
    tags: [],
    links: [
      { label: 'LinkedIn', href: PERSON.links[0].href },
      { label: 'GitHub', href: PERSON.links[1].href },
      { label: 'Résumé', href: '#resume' },
    ],
  },
};

export const RESUME = {
  summary:
    'Backend engineer (SDE-1) at CoinSwitch, building trading infrastructure in Go and Python. Before that, Java and Spring Boot at Upstox.',
  sections: [
    {
      h: 'Experience',
      items: [
        {
          t: 'CoinSwitch',
          role: 'Software Development Engineer 1, Backend',
          when: 'Jan 2026 to present',
          note: 'Bengaluru.',
          points: [
            [
              'Market-data migration.',
              'Moved Bybit futures market-data streams (about 620 markets, 4 stream types) from Redis to NATS. Rewrote the interceptor in Go, taking 35 Node.js pods to 1 Go deployment, with a zero-downtime, reversible cutover: dual-run pipelines and etcd-gated consumer jobs across every downstream service.',
            ],
            [
              'Eleven streams, no downtime.',
              'Migrated 11 production Redis streams behind the futures and options order-processing services to a dedicated, higher-capacity ElastiCache instance, using a dual-write wrapper, idempotent consumers and stream-by-stream cutover with instant rollback.',
            ],
            [
              'Pricing on the live order path.',
              'Built RFQ (Request for Quote) execution pricing in Go: a pre-trade slippage guard and post-trade weighted-average pricing from real order-book depth. Rolled out to 100% of RFQ traffic through kill-switched, phased releases, and fixed a production bug that blocked users from closing large positions.',
            ],
            [
              'Many users, one account.',
              'Developed many-to-one order routing that maps many users to one exchange subaccount, and a risk management (RMS) fallback for auto-liquidation in volatile markets: +30% capital efficiency and about 25% lower liquidation risk.',
            ],
          ],
          tags: 'Go, Python, NATS, Redis, PostgreSQL, etcd, Docker, Grafana, AWS',
        },
        {
          t: 'Upstox',
          role: 'Software Development Engineer Intern',
          when: 'Nov 2025 to Jan 2026',
          note: 'Bengaluru.',
          points: [
            [
              'Java 21 upgrade.',
              'Migrated 15+ production Spring Boot microservices from Java 11 to Java 21 across the broking platform, including framework and dependency upgrades: about 20% better service performance.',
            ],
            [
              'Fewer false alarms.',
              'Built audit and re-audit workflows that reconcile internal user positions against client positions: about 50% fewer false audit alerts.',
            ],
          ],
          tags: 'Java, Spring Boot, SQL, AWS',
        },
      ],
    },
    {
      h: 'Projects',
      items: [
        {
          t: 'MetaTradeX',
          role: 'Full-stack cryptocurrency trading platform',
          when: 'Sep 2024 to Mar 2025',
          link: { label: 'Code on GitHub', href: MTX },
          points: [
            [
              '',
              'Real-time dashboards, live price graphs for 100+ coins, Razorpay payments, and a wallet for portfolio and transaction tracking.',
            ],
            ['', 'AI chatbot on the Gemini API that answers 80% of queries. JWT auth with two-factor authentication.'],
          ],
          tags: 'Spring Boot, Spring Security, MySQL, React.js, Gemini API',
        },
        {
          t: 'Sponsor Connect',
          role: 'Microservices sponsorship marketplace',
          when: 'Apr 2025 to Aug 2025',
          link: { label: 'Code on GitHub', href: SPC },
          points: [
            [
              '',
              'End-to-end offer workflow (send, negotiate, manage), a real-time feed, hashtags, mentions and follow graphs: 30 to 40% more engagement.',
            ],
            ['', 'Google OAuth 2.0 sign-in, with 15 to 20% faster sign-up, and an admin moderation dashboard.'],
          ],
          tags: 'Spring Boot microservices, React.js, Redux, MySQL',
        },
      ],
    },
    {
      h: 'Competitive programming',
      ratings: [
        { n: '1982', t: 'LeetCode', note: 'Knight badge. Peak rating, 90+ contests, 1300+ problems', href: LC },
        { n: '1833', t: 'GeeksforGeeks', note: '4 star. Peak rating, 350+ problems, rank 58 at IIIT Kota', href: GFG },
        { n: '1735', t: 'CodeChef', note: '3 star. Rating', href: CC },
        { n: '1442', t: 'Codeforces', note: 'Specialist. Peak rating', href: CF },
      ],
    },
    {
      h: 'Skills',
      rows: [
        ['Languages', 'Java, Go, Python, C/C++, SQL, JavaScript'],
        ['Backend', 'Spring Boot, Spring Security, Spring Data JPA, Hibernate, RESTful APIs, microservices'],
        ['Data and messaging', 'PostgreSQL, MySQL, MongoDB, Redis, Redis Streams, NATS'],
        ['Infrastructure and tools', 'AWS (EC2), Docker, Grafana, etcd, Git, GitHub, Postman'],
        ['Frontend', 'React.js, Redux, HTML, CSS, Tailwind CSS'],
        [
          'Fundamentals',
          'Data structures and algorithms, OOP, operating systems, computer networks, DBMS, system design',
        ],
      ],
    },
    {
      h: 'Education',
      items: [
        {
          t: 'IIIT Kota',
          role: 'B.Tech, Computer Science and Engineering',
          when: 'Nov 2022 to Aug 2026',
          note: 'Indian Institute of Information Technology, Kota. CGPA 8.62/10.',
          points: [],
        },
        {
          t: 'G.N. National Public School',
          role: 'Senior Secondary (Class XII), Gorakhpur',
          when: '2021',
          note: '90.6%',
          points: [],
        },
      ],
    },
    {
      h: 'Beyond code',
      items: [
        {
          t: 'Chess',
          role: 'Captain, IIIT Kota chess team',
          when: '2024 to 2026',
          note: 'Led the college team at Inter-IIIT tournaments. Silver at the Intra-IIIT tournament.',
          points: [],
        },
        {
          t: 'ALGORITHMUS',
          role: 'Core member, competitive programming club',
          when: '2023 to 2026',
          points: [],
          link: {
            label: 'Certificate',
            href: 'https://drive.google.com/file/d/1AKz6eO4jederyE9YnmEd10uJC4j_NPmH/view?usp=sharing',
          },
        },
      ],
    },
  ],
};
