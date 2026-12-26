// SiteDNA page scan: tech-stack detection rules and script-list helpers.
// collectPageSignals() is injected into the page's MAIN world (it must stay
// self-contained); everything else is pure and runs in the popup / tests.
var PageScan = (function () {
  var CATEGORY_ORDER = [
    'Languages', 'Frameworks', 'CMS', 'Ecommerce & Payments', 'UI & CSS', 'JavaScript Libraries',
    'Analytics', 'Marketing & Chat', 'Monitoring', 'CDN & Hosting', 'Fonts', 'Widgets',
    'Developer Tools'
  ];

  // Each rule: name, cat, and any of
  //   probe  – key in signals.probes (page globals; string value = version)
  //   marker – key in signals.markers (DOM markers; string value = version)
  //   url / style / iframe – RegExp tested on script / stylesheet / iframe URLs
  //   host   – RegExp tested on the page's own hostname
  //   generator – RegExp tested on <meta name="generator">
  //   score + min – class-name heuristic (gives a "likely" result)
  var RULES = [
    // Frameworks
    { name: 'React', cat: 'Frameworks', probe: 'react', url: /\/react(?:-dom)?(?:@[\d.]+|[.-](?:\d|production|development|min))/i },
    { name: 'Next.js', cat: 'Frameworks', probe: 'nextjs', marker: 'nextjs', url: /\/_next\/static\//, generator: /next\.js/i },
    { name: 'Vue.js', cat: 'Frameworks', probe: 'vue', url: /\/vue(?:@[\d.]+|\.(?:min|global|runtime|esm)|[.-]\d)/i },
    { name: 'Nuxt', cat: 'Frameworks', probe: 'nuxt', marker: 'nuxt', url: /\/_nuxt\//, generator: /nuxt/i },
    { name: 'Angular', cat: 'Frameworks', marker: 'angular' },
    { name: 'AngularJS', cat: 'Frameworks', probe: 'angularjs', url: /\/angular(?:@[\d.]+|(?:\.min)?\.js)/i },
    { name: 'Svelte', cat: 'Frameworks', marker: 'svelte' },
    { name: 'SvelteKit', cat: 'Frameworks', marker: 'sveltekit', url: /\/_app\/immutable\// },
    { name: 'Gatsby', cat: 'Frameworks', marker: 'gatsby', generator: /gatsby/i },
    { name: 'Astro', cat: 'Frameworks', marker: 'astro', generator: /astro/i },
    { name: 'Remix', cat: 'Frameworks', probe: 'remix' },
    { name: 'Preact', cat: 'Frameworks', probe: 'preact', url: /\/preact(?:@[\d.]+|[.-]\d|\.min|\/dist)/i },
    { name: 'Ember.js', cat: 'Frameworks', probe: 'ember', url: /\/ember(?:@[\d.]+|(?:\.min|\.prod)?\.js)/i },
    { name: 'Alpine.js', cat: 'Frameworks', probe: 'alpine', url: /alpinejs/i },
    { name: 'htmx', cat: 'Frameworks', probe: 'htmx', url: /\/htmx(?:\.org)?(?:@[\d.]+|(?:\.min)?\.js)/i },
    { name: 'Lit', cat: 'Frameworks', probe: 'lit' },
    { name: 'Hotwire Turbo', cat: 'Frameworks', probe: 'turbo' },
    { name: 'Qwik', cat: 'Frameworks', marker: 'qwik' },

    // CMS
    { name: 'WordPress', cat: 'CMS', url: /\/wp-(?:content|includes)\//, style: /\/wp-(?:content|includes)\//, generator: /wordpress/i },
    { name: 'Drupal', cat: 'CMS', probe: 'drupal', generator: /drupal/i, url: /\/sites\/(?:all|default)\/(?:modules|themes)\// },
    { name: 'Joomla', cat: 'CMS', probe: 'joomla', generator: /joomla/i },
    { name: 'Ghost', cat: 'CMS', generator: /ghost/i },
    { name: 'Wix', cat: 'CMS', probe: 'wix', url: /static\.parastorage\.com|wixstatic\.com/i, generator: /wix\.com/i },
    { name: 'Squarespace', cat: 'CMS', probe: 'squarespace', url: /static1?\.squarespace\.com|squarespace-cdn\.com/i, generator: /squarespace/i },
    { name: 'Webflow', cat: 'CMS', probe: 'webflow', url: /website-files\.com|webflow\.com\/js/i, generator: /webflow/i },
    { name: 'HubSpot CMS', cat: 'CMS', generator: /hubspot/i },
    { name: 'Framer', cat: 'CMS', url: /framerusercontent\.com|framer\.com\/m\//i, generator: /framer/i },
    { name: 'Hugo', cat: 'CMS', generator: /hugo/i },
    { name: 'Jekyll', cat: 'CMS', generator: /jekyll/i },

    // Ecommerce & Payments
    { name: 'Shopify', cat: 'Ecommerce & Payments', probe: 'shopify', url: /cdn\.shopify\.com|\/cdn\/shop\//i },
    { name: 'WooCommerce', cat: 'Ecommerce & Payments', probe: 'woocommerce', url: /\/plugins\/woocommerce\//i, style: /\/plugins\/woocommerce\//i },
    { name: 'Magento', cat: 'Ecommerce & Payments', url: /\/static\/version\d+\/|Magento_/ },
    { name: 'BigCommerce', cat: 'Ecommerce & Payments', url: /cdn\d*\.bigcommerce\.com/i },
    { name: 'Stripe', cat: 'Ecommerce & Payments', probe: 'stripe', url: /js\.stripe\.com/i, iframe: /js\.stripe\.com/i },
    { name: 'PayPal', cat: 'Ecommerce & Payments', probe: 'paypal', url: /paypal\.com\/sdk|paypalobjects\.com/i },

    // UI & CSS
    { name: 'Bootstrap', cat: 'UI & CSS', probe: 'bootstrap', url: /\/bootstrap(?:@[\d.]+|[.-]\d|\.bundle|\.min|\.js)/i, style: /\/bootstrap(?:@[\d.]+|[.-]\d|\.min|\.css)/i, score: 'bootstrapScore', min: 8 },
    { name: 'Tailwind CSS', cat: 'UI & CSS', url: /cdn\.tailwindcss\.com/i, style: /tailwind/i, score: 'tailwindScore', min: 15 },
    { name: 'Bulma', cat: 'UI & CSS', style: /\/bulma(?:@[\d.]+|[.-]\d|\.min|\.css|\/)/i },
    { name: 'Foundation', cat: 'UI & CSS', style: /foundation(?:\.min)?\.css|foundation-sites/i },
    { name: 'Materialize', cat: 'UI & CSS', style: /materialize/i },
    { name: 'Material UI', cat: 'UI & CSS', marker: 'mui' },
    { name: 'Animate.css', cat: 'UI & CSS', style: /animate(?:\.min)?\.css/i },
    { name: 'styled-components', cat: 'UI & CSS', marker: 'styledComponents' },
    { name: 'Emotion', cat: 'UI & CSS', marker: 'emotion' },

    // JavaScript Libraries
    { name: 'jQuery', cat: 'JavaScript Libraries', probe: 'jquery', url: /\/jquery(?:@[\d.]+|-\d|(?:\.min)?\.js)/i },
    { name: 'jQuery UI', cat: 'JavaScript Libraries', probe: 'jqueryui', url: /jquery-ui/i },
    { name: 'Lodash', cat: 'JavaScript Libraries', probe: 'lodash', url: /\/lodash(?:@[\d.]+|[.-]|\/)/i },
    { name: 'Underscore.js', cat: 'JavaScript Libraries', probe: 'underscore', url: /\/underscore(?:@[\d.]+|(?:-min)?\.js)/i },
    { name: 'Moment.js', cat: 'JavaScript Libraries', probe: 'moment', url: /\/moment(?:@[\d.]+|(?:\.min)?\.js)/i },
    { name: 'Day.js', cat: 'JavaScript Libraries', probe: 'dayjs', url: /\/dayjs(?:@[\d.]+|\/|(?:\.min)?\.js)/i },
    { name: 'GSAP', cat: 'JavaScript Libraries', probe: 'gsap', url: /\/gsap(?:@[\d.]+|\/|(?:\.min)?\.js)|TweenMax/i },
    { name: 'Three.js', cat: 'JavaScript Libraries', probe: 'three', url: /\/three(?:@[\d.]+|(?:\.module)?(?:\.min)?\.js)/i },
    { name: 'D3.js', cat: 'JavaScript Libraries', probe: 'd3', url: /\/d3(?:@[\d.]+|(?:\.v\d)?(?:\.min)?\.js)/i },
    { name: 'Chart.js', cat: 'JavaScript Libraries', probe: 'chartjs', url: /\/chart(?:\.js@[\d.]+|(?:\.umd)?(?:\.min)?\.js)/i },
    { name: 'Swiper', cat: 'JavaScript Libraries', probe: 'swiper', url: /\/swiper(?:@[\d.]+|-bundle|(?:\.min)?\.js|\/)/i },
    { name: 'Axios', cat: 'JavaScript Libraries', probe: 'axios', url: /\/axios(?:@[\d.]+|(?:\.min)?\.js)/i },
    { name: 'Lottie', cat: 'JavaScript Libraries', probe: 'lottie', url: /lottie/i },
    { name: 'Modernizr', cat: 'JavaScript Libraries', probe: 'modernizr', url: /modernizr/i },
    { name: 'Socket.IO', cat: 'JavaScript Libraries', probe: 'socketio', url: /socket\.io(?:\.min)?\.js|\/socket\.io\//i },
    { name: 'Backbone.js', cat: 'JavaScript Libraries', probe: 'backbone', url: /\/backbone(?:@[\d.]+|(?:-min|\.min)?\.js)/i },
    { name: 'Knockout', cat: 'JavaScript Libraries', probe: 'knockout', url: /knockout(?:-[\d.]+)?(?:\.min)?\.js/i },

    // Analytics
    { name: 'Google Analytics', cat: 'Analytics', probe: 'ga', url: /google-analytics\.com\/(?:analytics|ga)\.js|googletagmanager\.com\/gtag\/js/i },
    { name: 'Google Tag Manager', cat: 'Analytics', probe: 'gtm', url: /googletagmanager\.com\/gtm\.js/i },
    { name: 'Hotjar', cat: 'Analytics', probe: 'hotjar', url: /static\.hotjar\.com/i },
    { name: 'Mixpanel', cat: 'Analytics', probe: 'mixpanel', url: /cdn\.mxpnl\.com|mixpanel\.com\/libs/i },
    { name: 'Segment', cat: 'Analytics', probe: 'segment', url: /cdn\.segment\.com/i },
    { name: 'Amplitude', cat: 'Analytics', probe: 'amplitude', url: /cdn\.amplitude\.com|amplitude\.com\/libs/i },
    { name: 'Plausible', cat: 'Analytics', probe: 'plausible', url: /plausible\.io\/js/i },
    { name: 'Fathom', cat: 'Analytics', url: /usefathom\.com/i },
    { name: 'Matomo', cat: 'Analytics', probe: 'matomo', url: /matomo\.js|piwik\.js/i },
    { name: 'Microsoft Clarity', cat: 'Analytics', probe: 'clarity', url: /clarity\.ms/i },
    { name: 'PostHog', cat: 'Analytics', probe: 'posthog', url: /posthog/i },
    { name: 'Heap', cat: 'Analytics', probe: 'heap', url: /heapanalytics\.com/i },
    { name: 'Meta Pixel', cat: 'Analytics', probe: 'fbq', url: /connect\.facebook\.net\/.*fbevents/i },
    { name: 'TikTok Pixel', cat: 'Analytics', probe: 'ttq', url: /analytics\.tiktok\.com/i },
    { name: 'LinkedIn Insight', cat: 'Analytics', probe: 'lintrk', url: /snap\.licdn\.com/i },
    { name: 'X (Twitter) Pixel', cat: 'Analytics', probe: 'twq', url: /static\.ads-twitter\.com/i },
    { name: 'Pinterest Tag', cat: 'Analytics', probe: 'pintrk', url: /s\.pinimg\.com\/ct/i },
    { name: 'Vercel Analytics', cat: 'Analytics', url: /\/_vercel\/insights\//i },
    { name: 'Cloudflare Web Analytics', cat: 'Analytics', url: /static\.cloudflareinsights\.com/i },

    // Marketing & Chat
    { name: 'Intercom', cat: 'Marketing & Chat', probe: 'intercom', url: /widget\.intercom\.io|js\.intercomcdn\.com/i },
    { name: 'Crisp', cat: 'Marketing & Chat', probe: 'crisp', url: /client\.crisp\.chat/i },
    { name: 'Tawk.to', cat: 'Marketing & Chat', probe: 'tawk', url: /embed\.tawk\.to/i },
    { name: 'Zendesk', cat: 'Marketing & Chat', probe: 'zendesk', url: /static\.zdassets\.com/i },
    { name: 'Drift', cat: 'Marketing & Chat', probe: 'drift', url: /js\.driftt\.com/i },
    { name: 'HubSpot', cat: 'Marketing & Chat', probe: 'hubspot', url: /js\.hs-scripts\.com|js\.hsforms\.net|js\.hs-analytics\.net/i },
    { name: 'Mailchimp', cat: 'Marketing & Chat', url: /chimpstatic\.com|list-manage\.com/i },
    { name: 'Klaviyo', cat: 'Marketing & Chat', probe: 'klaviyo', url: /static\.klaviyo\.com/i },
    { name: 'OneTrust', cat: 'Marketing & Chat', probe: 'onetrust', url: /cdn\.cookielaw\.org/i },
    { name: 'Cookiebot', cat: 'Marketing & Chat', probe: 'cookiebot', url: /consent\.cookiebot\.com/i },

    // Monitoring
    { name: 'Sentry', cat: 'Monitoring', probe: 'sentry', url: /sentry-cdn\.com|\/@sentry\//i },
    { name: 'New Relic', cat: 'Monitoring', probe: 'newrelic', url: /js-agent\.newrelic\.com/i },
    { name: 'Datadog RUM', cat: 'Monitoring', probe: 'datadog', url: /datadoghq/i },
    { name: 'LogRocket', cat: 'Monitoring', probe: 'logrocket', url: /cdn\.logrocket\.io|cdn\.lr-ingest/i },
    { name: 'Bugsnag', cat: 'Monitoring', probe: 'bugsnag', url: /bugsnag/i },

    // CDN & Hosting
    { name: 'Cloudflare', cat: 'CDN & Hosting', url: /\/cdn-cgi\//i },
    { name: 'cdnjs', cat: 'CDN & Hosting', url: /cdnjs\.cloudflare\.com/i, style: /cdnjs\.cloudflare\.com/i },
    { name: 'jsDelivr', cat: 'CDN & Hosting', url: /cdn\.jsdelivr\.net/i, style: /cdn\.jsdelivr\.net/i },
    { name: 'unpkg', cat: 'CDN & Hosting', url: /unpkg\.com/i, style: /unpkg\.com/i },
    { name: 'Google Hosted Libraries', cat: 'CDN & Hosting', url: /ajax\.googleapis\.com/i },
    { name: 'Amazon CloudFront', cat: 'CDN & Hosting', url: /\.cloudfront\.net/i, style: /\.cloudfront\.net/i },
    { name: 'Akamai', cat: 'CDN & Hosting', url: /akamaihd\.net|akamaized\.net/i },
    { name: 'Vercel', cat: 'CDN & Hosting', url: /\/_vercel\//i, host: /\.vercel\.app$/i },
    { name: 'Firebase', cat: 'CDN & Hosting', probe: 'firebase', url: /gstatic\.com\/firebasejs|\/__\/firebase\//i, host: /\.web\.app$|\.firebaseapp\.com$/i },
    { name: 'GitHub Pages', cat: 'CDN & Hosting', host: /\.github\.io$/i },
    { name: 'GitLab Pages', cat: 'CDN & Hosting', host: /\.gitlab\.io$/i },
    { name: 'Netlify', cat: 'CDN & Hosting', host: /\.netlify\.app$/i },
    { name: 'Cloudflare Pages', cat: 'CDN & Hosting', host: /\.pages\.dev$/i },
    { name: 'Cloudflare Workers', cat: 'CDN & Hosting', host: /\.workers\.dev$/i },
    { name: 'Render', cat: 'CDN & Hosting', host: /\.onrender\.com$/i },
    { name: 'Heroku', cat: 'CDN & Hosting', host: /\.herokuapp\.com$/i },
    { name: 'AWS Amplify', cat: 'CDN & Hosting', host: /\.amplifyapp\.com$/i },
    { name: 'Azure Static Web Apps', cat: 'CDN & Hosting', host: /\.azurestaticapps\.net$/i },
    { name: 'Surge', cat: 'CDN & Hosting', host: /\.surge\.sh$/i },

    // Fonts
    { name: 'Google Fonts', cat: 'Fonts', style: /fonts\.googleapis\.com/i },
    { name: 'Adobe Fonts', cat: 'Fonts', style: /use\.typekit\.net|p\.typekit\.net/i, url: /use\.typekit\.net/i },
    { name: 'Bunny Fonts', cat: 'Fonts', style: /fonts\.bunny\.net/i },
    { name: 'Font Awesome', cat: 'Fonts', probe: 'fontawesome', url: /kit\.fontawesome\.com|font-?awesome/i, style: /kit\.fontawesome\.com|font-?awesome/i },

    // Widgets
    { name: 'YouTube', cat: 'Widgets', iframe: /youtube(?:-nocookie)?\.com\/embed/i },
    { name: 'Vimeo', cat: 'Widgets', iframe: /player\.vimeo\.com/i },
    { name: 'Google Maps', cat: 'Widgets', probe: 'googlemaps', url: /maps\.googleapis\.com/i, iframe: /google\.[a-z.]+\/maps/i },
    { name: 'reCAPTCHA', cat: 'Widgets', probe: 'recaptcha', url: /google\.com\/recaptcha|recaptcha\/api/i, iframe: /recaptcha/i },
    { name: 'hCaptcha', cat: 'Widgets', probe: 'hcaptcha', url: /hcaptcha\.com/i },
    { name: 'Cloudflare Turnstile', cat: 'Widgets', probe: 'turnstile', url: /challenges\.cloudflare\.com\/turnstile/i },
    { name: 'Facebook SDK', cat: 'Widgets', probe: 'fbsdk', url: /connect\.facebook\.net\/.*sdk\.js/i },
    { name: 'X (Twitter) Embeds', cat: 'Widgets', url: /platform\.twitter\.com\/widgets/i },
    { name: 'Disqus', cat: 'Widgets', url: /disqus\.com/i },
    { name: 'Typeform', cat: 'Widgets', url: /embed\.typeform\.com/i },
    { name: 'Calendly', cat: 'Widgets', url: /assets\.calendly\.com/i },
    { name: 'Algolia', cat: 'Widgets', probe: 'algolia', url: /algolia/i },

    // Developer Tools
    { name: 'Webpack', cat: 'Developer Tools', probe: 'webpack' },
    { name: 'Vite', cat: 'Developer Tools', marker: 'vite' },
    { name: 'Parcel', cat: 'Developer Tools', probe: 'parcel' },
    { name: 'RequireJS', cat: 'Developer Tools', probe: 'requirejs', url: /\/require(?:@[\d.]+|(?:\.min)?\.js)/i }
  ];

  var URL_VERSION = /(?:@|[-\/_]v?)(\d+\.\d+(?:\.\d+)?)(?!\.?\d)/;

  function versionFromUrl(url) {
    var path = url;
    try { path = new URL(url).pathname; } catch (e) { /* keep raw */ }
    var m = URL_VERSION.exec(path);
    return m ? m[1] : '';
  }

  function firstMatch(list, re) {
    if (!re || !Array.isArray(list)) return null;
    for (var i = 0; i < list.length; i++) {
      if (typeof list[i] === 'string' && re.test(list[i])) return list[i];
    }
    return null;
  }

  function asVersion(value) {
    return typeof value === 'string' ? value : (typeof value === 'number' ? String(value) : '');
  }

  // Categories that say how a page is built; without any of them it is plain HTML, CSS and JavaScript
  var BUILT_WITH = ['Frameworks', 'CMS', 'Ecommerce & Payments', 'UI & CSS', 'JavaScript Libraries', 'Developer Tools'];

  function count(n, word) { return n + ' ' + word + (n === 1 ? '' : 's'); }

  function plainLanguages(signals) {
    var out = [];
    var add = function (name, detail, confidence) {
      out.push({ name: name, category: 'Languages', version: '', detail: detail, confidence: confidence });
    };
    if (signals.html) add('HTML', 'Page markup', 'confirmed');
    if (signals.styleCount) add('CSS', count(signals.styleCount, 'stylesheet'), 'confirmed');
    // Only likely: a library bundled into the site's own files can leave no trace
    var scripts = (signals.scriptList || []).length;
    if (scripts) add('Plain JavaScript', count(scripts, 'script'), 'likely');
    return out;
  }

  function isPlain(list) {
    return (list || []).some(function (t) { return t.category === 'Languages'; });
  }

  function detectTech(signals) {
    if (!signals || typeof signals !== 'object') return [];
    var probes = signals.probes || {};
    var markers = signals.markers || {};
    var generator = typeof signals.generator === 'string' ? signals.generator : '';
    var found = [];

    RULES.forEach(function (rule) {
      var confirmed = false;
      var version = '';

      if (rule.probe && probes[rule.probe]) { confirmed = true; version = version || asVersion(probes[rule.probe]); }
      if (rule.marker && markers[rule.marker]) { confirmed = true; version = version || asVersion(markers[rule.marker]); }
      if (rule.generator && generator && rule.generator.test(generator)) {
        confirmed = true;
        var gm = /(\d+(?:\.\d+)+)/.exec(generator);
        version = version || (gm ? gm[1] : '');
      }
      var hit = firstMatch(signals.scripts, rule.url) || firstMatch(signals.styles, rule.style);
      if (hit) { confirmed = true; version = version || versionFromUrl(hit); }
      if (firstMatch(signals.iframes, rule.iframe)) confirmed = true;
      var hosted = !!(rule.host && signals.host && rule.host.test(signals.host));
      if (hosted) confirmed = true;

      var likely = !confirmed && rule.score && (signals[rule.score] || 0) >= rule.min;
      if (confirmed || likely) {
        var tech = { name: rule.name, category: rule.cat, version: version, confidence: confirmed ? 'confirmed' : 'likely' };
        if (hosted && !version) tech.detail = 'Hosting';
        found.push(tech);
      }
    });

    var built = found.some(function (t) { return BUILT_WITH.indexOf(t.category) !== -1; });
    var languages = built ? [] : plainLanguages(signals);

    found.sort(function (a, b) {
      var ca = CATEGORY_ORDER.indexOf(a.category);
      var cb = CATEGORY_ORDER.indexOf(b.category);
      if (ca !== cb) return ca - cb;
      return a.name.localeCompare(b.name);
    });
    return languages.concat(found);
  }

  function groupTech(list) {
    var groups = [];
    (list || []).forEach(function (t) {
      var last = groups[groups.length - 1];
      if (!last || last.category !== t.category) {
        last = { category: t.category, items: [] };
        groups.push(last);
      }
      last.items.push(t);
    });
    return groups;
  }

  function techAsText(list, host) {
    var head = 'Tech stack for ' + (host || 'this page') + '\n\n';
    return head + groupTech(list).map(function (g) {
      return g.category + '\n' + g.items.map(function (t) {
        return '- ' + t.name + (t.version ? ' ' + t.version : '') + (t.confidence === 'likely' ? ' (likely)' : '') + '\n';
      }).join('');
    }).join('\n');
  }

  // ---- scripts ----

  function siteOf(host) {
    host = String(host || '').toLowerCase().replace(/\.$/, '');
    if (/^[\d.]+$/.test(host) || host.indexOf(':') !== -1) return host;
    var parts = host.split('.');
    if (parts.length <= 2) return host;
    var tld = parts[parts.length - 1];
    var sld = parts[parts.length - 2];
    var take = (tld.length === 2 && sld.length <= 3) ? 3 : 2;
    return parts.slice(-take).join('.');
  }

  function hostOf(url) {
    try {
      var u = new URL(url);
      return (u.protocol === 'http:' || u.protocol === 'https:') ? u.hostname : '';
    } catch (e) {
      return '';
    }
  }

  function isThirdParty(src, pageUrl) {
    var a = hostOf(src);
    var b = hostOf(pageUrl);
    if (!a || !b) return false;
    return siteOf(a) !== siteOf(b);
  }

  function scriptName(src) {
    try {
      var u = new URL(src);
      var segs = u.pathname.split('/').filter(Boolean);
      if (!segs.length) return u.hostname;
      try { return decodeURIComponent(segs[segs.length - 1]); } catch (e) { return segs[segs.length - 1]; }
    } catch (e) {
      return String(src || '');
    }
  }

  function formatBytes(n) {
    if (typeof n !== 'number' || !isFinite(n) || n < 0) return '—';
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
    return (n / (1024 * 1024)).toFixed(1) + ' MB';
  }

  function firstLine(text) {
    var lines = String(text || '').split('\n');
    for (var i = 0; i < lines.length; i++) {
      var t = lines[i].trim();
      if (t) return t.slice(0, 80);
    }
    return '';
  }

  function summarizeScripts(list, pageUrl) {
    var s = { total: 0, external: 0, inline: 0, thirdParty: 0, totalBytes: 0, unknownSizes: 0 };
    (list || []).forEach(function (sc) {
      s.total++;
      if (sc.kind === 'inline') s.inline++; else s.external++;
      if (sc.kind !== 'inline' && isThirdParty(sc.src, pageUrl)) s.thirdParty++;
      if (typeof sc.size === 'number') s.totalBytes += sc.size; else s.unknownSizes++;
    });
    return s;
  }

  function filterScripts(list, filter, pageUrl) {
    return (list || []).filter(function (sc) {
      if (filter === 'inline') return sc.kind === 'inline';
      if (filter === 'third') return sc.kind !== 'inline' && isThirdParty(sc.src, pageUrl);
      if (filter === 'first') return sc.kind !== 'inline' && !isThirdParty(sc.src, pageUrl);
      return true;
    });
  }

  function zipName(sc, index) {
    var n = index + 1;
    var prefix = (n < 10 ? '0' : '') + n + '-';
    if (sc.kind === 'inline') return prefix + 'inline.js';
    var name = scriptName(sc.src).replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^\.+/, '').slice(0, 80) || 'script';
    if (!/\.(?:m?js|cjs|jsx|ts)$/i.test(name)) name += '.js';
    return prefix + name;
  }

  // ---- runs inside the page (MAIN world). Must not reference anything outside itself. ----
  function collectPageSignals() {
    var w = window;
    var d = document;
    function safe(fn) { try { return fn(); } catch (e) { return false; } }

    var probes = {
      react: function () {
        if (w.React && w.React.version) return w.React.version;
        var hook = w.__REACT_DEVTOOLS_GLOBAL_HOOK__;
        if (hook && hook.renderers && hook.renderers.size) {
          var v = '';
          hook.renderers.forEach(function (r) { if (!v && r && r.version) v = r.version; });
          if (v) return v;
        }
        return false;
      },
      nextjs: function () { return (w.next && w.next.version) || (w.__NEXT_DATA__ ? true : false); },
      vue: function () { return w.Vue && w.Vue.version; },
      nuxt: function () { return !!(w.__NUXT__ || w.$nuxt || w.useNuxtApp); },
      angularjs: function () { return w.angular && w.angular.version && w.angular.version.full; },
      remix: function () { return !!w.__remixContext; },
      preact: function () { return w.preact && (w.preact.version || true); },
      ember: function () { return w.Ember && (w.Ember.VERSION || true); },
      alpine: function () { return w.Alpine && (w.Alpine.version || true); },
      htmx: function () { return w.htmx && (w.htmx.version || true); },
      lit: function () { return (w.litElementVersions && w.litElementVersions[0]) || (w.litHtmlVersions && w.litHtmlVersions[0]) || false; },
      turbo: function () { return !!(w.Turbo && w.Turbo.visit); },
      drupal: function () { return !!(w.Drupal && w.Drupal.behaviors); },
      joomla: function () { return !!w.Joomla; },
      wix: function () { return !!(w.wixBiSession || w.wixPerformanceMeasurements); },
      squarespace: function () { return !!(w.Static && w.Static.SQUARESPACE_CONTEXT); },
      webflow: function () { return !!w.Webflow; },
      shopify: function () { return !!(w.Shopify && w.Shopify.shop); },
      woocommerce: function () { return !!(w.woocommerce_params || w.wc_add_to_cart_params); },
      stripe: function () { return typeof w.Stripe === 'function'; },
      paypal: function () { return !!(w.paypal && w.paypal.Buttons); },
      bootstrap: function () {
        if (w.bootstrap && w.bootstrap.Tooltip && w.bootstrap.Tooltip.VERSION) return w.bootstrap.Tooltip.VERSION;
        var jq = w.jQuery;
        return !!(jq && jq.fn && jq.fn.tooltip && jq.fn.tooltip.Constructor && jq.fn.tooltip.Constructor.VERSION) && jq.fn.tooltip.Constructor.VERSION;
      },
      jquery: function () { return w.jQuery && w.jQuery.fn && w.jQuery.fn.jquery; },
      jqueryui: function () { return w.jQuery && w.jQuery.ui && (w.jQuery.ui.version || true); },
      lodash: function () { return w._ && typeof w._.cloneDeep === 'function' && (w._.VERSION || true); },
      underscore: function () { return w._ && typeof w._.cloneDeep !== 'function' && typeof w._.each === 'function' && (w._.VERSION || true); },
      moment: function () { return typeof w.moment === 'function' && (w.moment.version || true); },
      dayjs: function () { return typeof w.dayjs === 'function'; },
      gsap: function () { return (w.gsap && (w.gsap.version || true)) || (w.TweenMax && (w.TweenMax.version || true)); },
      three: function () { return w.THREE && (w.THREE.REVISION ? 'r' + w.THREE.REVISION : true); },
      d3: function () { return w.d3 && typeof w.d3.select === 'function' && (w.d3.version || true); },
      chartjs: function () { return typeof w.Chart === 'function' && (w.Chart.version || true); },
      swiper: function () { return typeof w.Swiper === 'function'; },
      axios: function () { return w.axios && typeof w.axios.get === 'function' && (w.axios.VERSION || true); },
      lottie: function () { var l = w.lottie || w.bodymovin; return l && typeof l.loadAnimation === 'function' && (l.version || true); },
      modernizr: function () { return w.Modernizr && (w.Modernizr._version || true); },
      socketio: function () { return !!(w.io && (w.io.Socket || w.io.Manager)); },
      backbone: function () { return w.Backbone && (w.Backbone.VERSION || true); },
      knockout: function () { return w.ko && typeof w.ko.applyBindings === 'function' && (w.ko.version || true); },
      ga: function () { return !!(w.gaGlobal || (w.ga && w.ga.create)); },
      gtm: function () { return !!w.google_tag_manager; },
      hotjar: function () { return typeof w.hj === 'function'; },
      mixpanel: function () { return !!(w.mixpanel && w.mixpanel.track); },
      segment: function () { return w.analytics && typeof w.analytics.track === 'function' && w.analytics.Integrations ? (w.analytics.VERSION || true) : false; },
      amplitude: function () { return !!(w.amplitude && (w.amplitude.getInstance || w.amplitude.track)); },
      plausible: function () { return typeof w.plausible === 'function'; },
      matomo: function () { return !!(w._paq || w.Matomo || w.Piwik); },
      clarity: function () { return typeof w.clarity === 'function'; },
      posthog: function () { return w.posthog && typeof w.posthog.capture === 'function' && (w.posthog.version || true); },
      heap: function () { return !!(w.heap && w.heap.appid); },
      fbq: function () { return typeof w.fbq === 'function'; },
      ttq: function () { return !!(w.ttq && w.ttq.track); },
      lintrk: function () { return !!(w.lintrk || w._linkedin_partner_id); },
      twq: function () { return typeof w.twq === 'function'; },
      pintrk: function () { return typeof w.pintrk === 'function'; },
      intercom: function () { return typeof w.Intercom === 'function'; },
      crisp: function () { return !!w.$crisp; },
      tawk: function () { return !!w.Tawk_API; },
      zendesk: function () { return !!(w.zE || w.zEmbed); },
      drift: function () { return !!(w.drift && w.drift.on); },
      hubspot: function () { return !!(w._hsq || w.HubSpotConversations); },
      klaviyo: function () { return !!(w.klaviyo || w._learnq); },
      onetrust: function () { return !!(w.OneTrust || w.OptanonWrapper); },
      cookiebot: function () { return !!w.Cookiebot; },
      sentry: function () { return (w.Sentry && (w.Sentry.SDK_VERSION || true)) || !!w.__SENTRY__; },
      newrelic: function () { return !!(w.NREUM || w.newrelic); },
      datadog: function () { return !!(w.DD_RUM || w.DD_LOGS); },
      logrocket: function () { return !!w.LogRocket; },
      bugsnag: function () { return !!(w.Bugsnag || w.bugsnagClient); },
      firebase: function () { return w.firebase && (w.firebase.SDK_VERSION || true); },
      googlemaps: function () { return w.google && w.google.maps && (w.google.maps.version || true); },
      recaptcha: function () { return !!w.grecaptcha; },
      hcaptcha: function () { return !!w.hcaptcha; },
      turnstile: function () { return !!(w.turnstile && w.turnstile.render); },
      fbsdk: function () { return !!(w.FB && w.FB.init); },
      algolia: function () { return (w.algoliasearch && (w.algoliasearch.version || true)) || !!w.instantsearch; },
      fontawesome: function () { return !!(w.FontAwesome || w.___FONT_AWESOME___); },
      webpack: function () {
        return Object.keys(w).some(function (k) { return k.indexOf('webpackChunk') === 0 || k === 'webpackJsonp' || k === '__webpack_require__'; });
      },
      parcel: function () { return !!(w.parcelRequire || Object.keys(w).some(function (k) { return k.indexOf('parcelRequire') === 0; })); },
      requirejs: function () { return w.requirejs && typeof w.requirejs.config === 'function' && (w.requirejs.version || true); }
    };

    var probeResults = {};
    Object.keys(probes).forEach(function (k) {
      var v = safe(probes[k]);
      if (v) probeResults[k] = (typeof v === 'string' || typeof v === 'number') ? String(v) : true;
    });

    var markers = {};
    function mark(key, value) { if (value && !markers[key]) markers[key] = value; }
    safe(function () {
      mark('nextjs', d.getElementById('__next') || d.getElementById('__NEXT_DATA__') ? true : false);
      mark('nuxt', d.getElementById('__nuxt') || d.getElementById('__layout') ? true : false);
      var ng = d.querySelector('[ng-version]');
      if (ng) mark('angular', ng.getAttribute('ng-version') || true);
      mark('gatsby', d.getElementById('___gatsby') ? true : false);
      mark('astro', d.querySelector('astro-island, astro-slot') ? true : false);
      mark('sveltekit', d.querySelector('[data-sveltekit-preload-data], [data-sveltekit-hydrate]') ? true : false);
      mark('qwik', d.querySelector('[q\\:container]') ? true : false);
      mark('styledComponents', d.querySelector('style[data-styled], style[data-styled-version]') ? true : false);
      mark('emotion', d.querySelector('style[data-emotion]') ? true : false);
      mark('vite', d.querySelector('script[src*="/@vite/client"]') ? true : false);
      if (d.querySelector('[data-reactroot]')) probeResults.react = probeResults.react || true;
    });

    // One pass over elements: framework expando properties and class-name heuristics.
    var tailwindScore = 0;
    var bootstrapScore = 0;
    var TW = /^(?:[a-z0-9-]+:)*(?:-?(?:p|m)[xytrbl]?-(?:\d+(?:\.5)?|px)|(?:text|bg|border)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}|(?:sm|md|lg|xl|2xl):[a-z][a-z0-9-]*|rounded-(?:sm|md|lg|xl|2xl|3xl|full)|shadow-(?:sm|md|lg|xl|2xl))$/;
    var BS = /^(?:col-(?:xs|sm|md|lg|xl)-\d+|btn-(?:primary|secondary|success|danger|outline-[a-z]+)|navbar-(?:expand(?:-[a-z]+)?|brand|toggler)|d-(?:none|flex|block|inline-block)|card-body|form-control)$/;
    safe(function () {
      var els = d.getElementsByTagName('*');
      var max = Math.min(els.length, 4000);
      for (var i = 0; i < max; i++) {
        var el = els[i];
        if (!probeResults.react || probeResults.react === true) {
          var keys = Object.keys(el);
          for (var k = 0; k < keys.length; k++) {
            var key = keys[k];
            if (key.indexOf('__reactFiber') === 0 || key.indexOf('__reactContainer') === 0 || key.indexOf('__reactInternalInstance') === 0 || key === '_reactRootContainer') {
              probeResults.react = probeResults.react || true;
            }
          }
        }
        if (!probeResults.vue || probeResults.vue === true) {
          if (el.__vue_app__) probeResults.vue = el.__vue_app__.version || true;
          else if (el.__vue__) probeResults.vue = (el.__vue__.$root && el.__vue__.$root.constructor && el.__vue__.$root.constructor.version) || true;
        }
        var cls = el.getAttribute && el.getAttribute('class');
        if (!cls) continue;
        var tokens = cls.split(/\s+/);
        var tw = false;
        var bs = false;
        for (var t = 0; t < tokens.length; t++) {
          var tok = tokens[t];
          if (!tok) continue;
          if (!tw && TW.test(tok)) tw = true;
          if (!bs && BS.test(tok)) bs = true;
          if (!markers.svelte && /^svelte-[a-z0-9]{4,}$/.test(tok)) markers.svelte = true;
          if (!markers.mui && /^Mui[A-Z][A-Za-z]+-/.test(tok)) markers.mui = true;
        }
        if (tw) tailwindScore++;
        if (bs) bootstrapScore++;
      }
    });

    function urls(selector, attr) {
      var out = [];
      safe(function () {
        d.querySelectorAll(selector).forEach(function (el) { if (el[attr]) out.push(String(el[attr])); });
      });
      return out;
    }

    var generator = '';
    safe(function () {
      var g = d.querySelector('meta[name="generator" i]');
      generator = g ? (g.getAttribute('content') || '') : '';
    });

    // Script list (for the JS Inspector)
    var sizes = {};
    var timedScripts = [];
    safe(function () {
      performance.getEntriesByType('resource').forEach(function (e) {
        var size = e.decodedBodySize || e.encodedBodySize || 0;
        if (size) sizes[e.name] = size;
        if (e.initiatorType === 'script') timedScripts.push(e.name);
      });
    });

    var JS_TYPE = /^(?:text\/javascript|application\/javascript|text\/ecmascript|application\/ecmascript|module|text\/jsx)$/i;
    var list = [];
    var seen = {};
    var inlineBudget = 3 * 1024 * 1024;
    safe(function () {
      d.querySelectorAll('script').forEach(function (s) {
        if (list.length >= 400) return;
        var type = (s.getAttribute('type') || '').trim();
        if (type && !JS_TYPE.test(type)) return;
        if (s.src) {
          if (seen[s.src]) return;
          seen[s.src] = true;
          list.push({
            kind: 'external', src: s.src, size: sizes[s.src] || null,
            async: !!s.async, defer: !!s.defer, module: type.toLowerCase() === 'module', nomodule: s.noModule === true, dynamic: false
          });
        } else {
          var text = s.textContent || '';
          if (!text.trim()) return;
          var full = text.length;
          if (text.length > inlineBudget) text = text.slice(0, Math.max(0, inlineBudget));
          inlineBudget -= text.length;
          list.push({
            kind: 'inline', src: '', text: text, truncated: text.length < full, size: full,
            async: false, defer: false, module: type.toLowerCase() === 'module', nomodule: s.noModule === true, dynamic: false
          });
        }
      });
      timedScripts.forEach(function (src) {
        if (seen[src] || list.length >= 400) return;
        seen[src] = true;
        list.push({ kind: 'external', src: src, size: sizes[src] || null, async: false, defer: false, module: false, nomodule: false, dynamic: true });
      });
    });

    return {
      probes: probeResults,
      markers: markers,
      scripts: urls('script[src]', 'src').concat(timedScripts),
      styles: urls('link[rel~="stylesheet"][href], link[rel="preload"][as="style"][href]', 'href'),
      iframes: urls('iframe[src]', 'src'),
      generator: generator,
      host: w.location.hostname,
      html: d.contentType === 'text/html',
      styleCount: d.styleSheets.length,
      tailwindScore: tailwindScore,
      bootstrapScore: bootstrapScore,
      scriptList: list
    };
  }

  return {
    CATEGORY_ORDER: CATEGORY_ORDER,
    detectTech: detectTech,
    isPlain: isPlain,
    groupTech: groupTech,
    techAsText: techAsText,
    siteOf: siteOf,
    isThirdParty: isThirdParty,
    scriptName: scriptName,
    formatBytes: formatBytes,
    firstLine: firstLine,
    summarizeScripts: summarizeScripts,
    filterScripts: filterScripts,
    zipName: zipName,
    collectPageSignals: collectPageSignals
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = PageScan;
