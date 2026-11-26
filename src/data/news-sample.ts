// Sample posts shown until the news API exists (build step 4). They use the same
// fields as the news table (brief §5.2) and can be seeded as the first real posts.
export type NewsItem = {
  id: string;
  title_en: string;
  title_ar: string;
  body_en: string;
  body_ar: string;
  image: string | null;
  link: string | null;
  published_at: string;
};

export const SAMPLE_NEWS: NewsItem[] = [
  {
    id: "pre-registration-open",
    title_en: "Pre-registration is open",
    title_ar: "التسجيل المسبق مفتوح الآن",
    body_en: "Sign up for launch news and early-access invites. Your spot on the grid starts here.",
    body_ar: "سجّل لتصلك أخبار الإطلاق ودعوات الوصول المبكر. مكانك على خط البداية يبدأ من هنا.",
    image: "hero",
    link: "#pre-register",
    published_at: "2026-11-26",
  },
  {
    id: "meet-the-ranks",
    title_en: "Meet the six ranks",
    title_ar: "تعرّف على الرتب الست",
    body_en: "From Salik to Sultan X: how the ranked ladder works and why rank rewards are never sold.",
    body_ar: "من سالك إلى سلطان: كيف يعمل سلّم الرتب، ولماذا لا تُباع مكافآت الرتب أبدًا.",
    image: "ranks",
    link: "#ranks",
    published_at: "2026-11-26",
  },
  {
    id: "built-not-bought",
    title_en: "Built, not bought",
    title_ar: "بالجدارة، لا بالشراء",
    body_en: "Scoring ignores your car. Here's what that means for every Captain on the ladder.",
    body_ar: "احتساب النقاط لا يتأثر بسيارتك. إليك ما يعنيه ذلك لكل قبطان على السلّم.",
    image: "garage",
    link: "#game",
    published_at: "2026-11-26",
  },
];
