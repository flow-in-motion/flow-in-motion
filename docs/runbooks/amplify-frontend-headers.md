# Amplify frontend response headers

`customHttp.yml` at the repository root sets response headers for the static Vite frontend hosted by Amplify Hosting. It applies the security policy and makes successful responses revalidate immediately so an older cached `index.html` cannot pin a visitor to a previous release. The policy allows HTTPS and WebSocket connections because the API and Supabase origins come from build-time environment variables; it also permits HTTPS images for user-provided avatars and inline styles used by the UI. Scripts remain same-origin only.

The app uses React Router browser routes. Keep the existing Amplify SPA rewrite from `/<*>` to `/index.html` with a `200` response when managing Hosting redirects and rewrites; `customHttp.yml` does not configure that rule.

For rollout, include this repository-root file in the next Amplify Hosting build, then check the response headers on `/` and on a representative deep link. Repository-defined headers override matching custom headers configured in the Amplify console, so consolidate any console-only header rules here before relying on them. No live Hosting settings are changed by this repository update.

AWS references: [custom headers](https://docs.aws.amazon.com/amplify/hosting/userguide/setting-custom-headers.html), [custom header YAML](https://docs.aws.amazon.com/amplify/hosting/userguide/custom-header-YAML-format.html), and [Cache-Control behavior](https://docs.aws.amazon.com/amplify/hosting/userguide/Using-headers-to-control-cache-duration.html).
