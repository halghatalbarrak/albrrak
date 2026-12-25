// كوكي وضع الطالب: وجودها وحده يحبس المتصفّح في /kid (middleware.ts)، والتحقّق منها في src/server/kid-mode.ts.
export const KID_COOKIE = "albrrak.kid";
/** ما يصل إليه المتصفّح في وضع الطالب، وما عداه مردودٌ من الخادم. */
export const kidMayOpen = (path: string): boolean =>
  path === "/kid" || path === "/api/kid" || path === "/api/mushaf/marks" || path === "/api/mushaf/fonts" || path === "/api/market/bidder" || path === "/api/market/suggestions";
