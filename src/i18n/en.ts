// English copy. Source of truth for the copy shape: ar.ts must match it key for key.
// Game facts come from the GDD (docs/research/gdd-facts.md). Do not add features that
// are not in the GDD, and never add prices, revenue, targets, funding or launch dates.
// Lines marked PLACEHOLDER wait on Ashish (docs/01-plan.md, section 8).

export const en = {
  lang: "en",
  dir: "ltr",
  meta: {
    title: "Sultan X: Royal Drift | Mobile multiplayer drift for MENA",
    description:
      "Real-time ranked drift on your phone, built for Gulf car culture. Skill is the only crown: no pay-to-win. Arabic and English. Pre-register now for Android and iOS.",
  },
  a11y: {
    skip: "Skip to content",
    menu: "Menu",
    close: "Close menu",
    prev: "Previous",
    next: "Next",
    home: "Sultan X: Royal Drift home",
  },
  nav: {
    game: "The game",
    modes: "Modes",
    garage: "Garage",
    ranks: "Ranks",
    news: "News",
    community: "Community",
    partners: "Partners",
    faq: "FAQ",
    preregister: "Pre-register",
    switchLabel: "العربية",
    switchTitle: "اقرأ الصفحة بالعربية",
  },
  hero: {
    kicker: "Mobile multiplayer drift · MENA",
    title: "Sultan X: Royal Drift",
    tagline: "Rule the drift.", // PLACEHOLDER: Ashish picks the tagline
    sub: "Real-time ranked drift on your phone, built for Gulf car culture. Your skill is the only thing that scores.",
    cta: "Pre-register now",
    soon: "Coming soon",
    googlePlay: "Google Play",
    appStore: "App Store",
    storeNote: "Store pre-registration opens when the listings go live.",
    scroll: "Scroll",
  },
  preview: {
    crumbGame: "Sultan X: Royal Drift",
    crumbHere: "First look",
    line: "Your first look at the drift. Real-time, ranked and built for Gulf car culture.",
    trailer: "Watch trailer",
    trailerSoon: "Trailer coming soon",
    more: "Learn more",
    platforms: "Coming to",
    pause: "Pause video",
    play: "Play video",
    close: "Close trailer",
    note: "In-development footage. Final game may differ.",
  },
  game: {
    kicker: "The game",
    title: "The MENA drift game where skill is the only crown",
    body: "Sultan X: Royal Drift is real-time multiplayer drifting on your phone. Hold the angle, keep the speed, chain the drift. Climb the ranked ladder from Salik to Sultan X, build a garage that's yours, and meet your Crew in the Drift Club.",
    pillars: [
      {
        icon: "drift",
        title: "Drift skill",
        body: "Your score comes from angle, speed and how long you hold the drift. Same inputs, same score, every time.",
      },
      {
        icon: "versus",
        title: "Real-time PvP",
        body: "Go head to head in live 1v1 Drift Duels and five-Captain Elimination matches.",
      },
      {
        icon: "falcon",
        title: "Gulf culture & style",
        body: "Arabic-first and made of our culture: falcons, calligraphy, desert roads and number plates that mean something.",
      },
    ],
    fairTitle: "Built, not bought.",
    fairBody:
      "Scoring ignores your car. Cars differ in feel, never in what they can score. Nothing in the store changes a score, a rank or a match result, and rank rewards are never sold.",
    fairChip: "No pay-to-win",
  },
  modes: {
    kicker: "Game modes",
    title: "Four ways to drift at launch",
    liveLabel: "At launch",
    laterLabel: "Coming later",
    live: [
      {
        id: "training",
        name: "Training",
        tags: ["Solo"],
        body: "Solo practice with the real ranked scoring shown live. Learn the drift before you race for rank.",
      },
      {
        id: "duel",
        name: "Drift Duel",
        tags: ["1v1", "Ranked"],
        body: "Two Captains, two minutes. The highest drift score at the timer wins. Pure precision, and the heart of the ranked ladder.",
      },
      {
        id: "elimination",
        name: "Elimination",
        tags: ["5 Captains", "Ranked"],
        body: "Five Captains, five minutes. The lowest scorer is cut at 2:00, then every 60 seconds. No coasting on an early lead.",
      },
      {
        id: "club",
        name: "Drift Club",
        tags: ["Social"],
        body: "The social sandbox. Meet other Captains, show off your build, race for the Car Grab, ride along or step out on foot.",
      },
    ],
    later: [
      {
        id: "royal-chase",
        name: "Royal Chase",
        body: "Five Captains hunt the leader, The Royal, whose crown everyone can see.",
      },
      {
        id: "dune-hill-climb",
        name: "Dune Hill Climb",
        body: "Race to the top of the dunes, head to head or in a five-Captain endurance climb.",
      },
    ],
  },
  garage: {
    kicker: "Cars & Garage",
    title: "A garage that's really yours",
    body: "Every themed car comes with its own kit, and every piece is cosmetic. Build a look nobody else has.",
    features: [
      {
        icon: "kit",
        title: "Full kits",
        body: "Rims, underglow, exhaust FX, decals, engine sounds and the drift trail, the most visible cosmetic in the game.",
      },
      {
        icon: "calendar",
        title: "A new car every Thursday",
        body: "A new themed car with its full kit drops every week.",
      },
      {
        icon: "plate",
        title: "Your plate, one of one",
        body: "Number plates in six GCC styles: UAE, KSA, Kuwait, Qatar, Bahrain and Oman. Every plate exists once. The rarest Crown plates are won at auction.",
      },
      {
        icon: "key",
        title: "Try before you own",
        body: "Take a car for a free test drive before you buy it.",
      },
    ],
    carsLabel: "Cars",
    renderNote: "In-development renders. Final cars may differ.",
  },
  ranks: {
    kicker: "Ranked",
    title: "From Salik to Sultan X",
    body: "One ranked ladder across Drift Duel and Elimination. Every Captain starts at Salik. Climb through the seasons and earn rewards that are never sold.",
    list: [
      { id: "salik", name: "Salik", meaning: "The Seeker", line: "Every Captain starts on the path here." },
      { id: "saqr", name: "Saqr", meaning: "The Falcon", line: "Falconry, a living Gulf tradition." },
      { id: "fursan", name: "Fursan", meaning: "The Knights", line: "The noble riders of the Furusiyya." },
      { id: "ameer", name: "Ameer", meaning: "The Prince", line: "A true title across the Gulf." },
      { id: "malik", name: "Malik", meaning: "The King", line: "One step below the throne." },
      { id: "sultan-x", name: "Sultan X", meaning: "The Sultan", line: "The supreme ruler, and the game's own name." },
    ],
    points: [
      "Seasonal ranked play with a soft reset. You never drop below the highest rank you reached that season.",
      "Leaderboards for the season, your friends and your Crew.",
      "Rank rewards are earned only through ranked play.",
    ],
  },
  season: {
    kicker: "Seasons",
    title: "Season 1 is coming",
    body: "Every season brings a new theme and new ways to show your rank.",
    cards: [
      {
        id: "s1",
        tag: "Season 1",
        title: "Be on the grid from day one",
        body: "The first season opens at launch. Pre-register to hear the moment it starts.",
      },
      {
        id: "ramadan",
        tag: "Teaser",
        title: "Ramadan season",
        body: "Ramadan nights, royal style. Themed cosmetics, cultural events and an Eid celebration for every Captain.",
      },
    ],
  },
  preregister: {
    kicker: "Pre-register",
    title: "Claim your spot, Captain",
    body: "Get launch news and early-access invites by email. You'll also be able to pre-register on Google Play and the App Store once the listings are live.",
    email: "Email",
    emailPlaceholder: "you@example.com",
    country: "Country",
    countryPlaceholder: "Select your country",
    countryGroupMena: "Middle East & North Africa",
    countryGroupRest: "Rest of the world",
    platform: "Platform",
    android: "Android",
    ios: "iOS",
    consent: "Yes, send me Sultan X news by email. I can unsubscribe at any time.",
    privacy: "We only store what's in this form.",
    privacyLink: "Privacy Policy",
    submit: "Pre-register",
    sending: "Sending…",
    success: "You're on the list, Captain. Watch your inbox.",
    error: "Something went wrong. Please try again.",
    invalidEmail: "Please enter a valid email address.",
    required: "Please fill in this field.",
  },
  news: {
    kicker: "Latest",
    title: "News & updates",
    empty: "News is on its way. Pre-register to hear first.",
    readMore: "Read more",
  },
  community: {
    kicker: "Community",
    title: "Join the Captains",
    body: "Follow Sultan X for first looks, clips and early-access news.",
    early: "Want in early? Pre-register and we'll tell you when early access opens.",
    cta: "Pre-register",
  },
  partners: {
    kicker: "Investors & partners",
    title: "Build the future of MENA gaming with us",
    body: "Sultan X is made in the region, for the region: an Arabic-first competitive game built around Gulf car culture, with ranked seasons, Crews, live cultural events and a garage players truly own. We're looking for partners who share that vision.",
    types: [
      { id: "investment", title: "Investment", body: "Back the studio as Sultan X grows across MENA." },
      { id: "publishing", title: "Publishing", body: "Bring Sultan X to more players and more markets." },
      { id: "brand", title: "Brands", body: "Partner with a game built for Gulf car culture." },
      { id: "creator", title: "Creators", body: "Clips, streams and community events with Captains across the region." },
    ],
    formTitle: "Get in touch",
    name: "Name",
    company: "Company",
    email: "Email",
    type: "Partnership type",
    typePlaceholder: "Choose one",
    typeOther: "Other",
    message: "Message",
    optional: "optional",
    submit: "Send message",
    sending: "Sending…",
    success: "Thank you. We'll be in touch soon.",
    error: "Something went wrong. Please try again.",
  },
  faq: {
    kicker: "FAQ",
    title: "Questions, answered",
    items: [
      {
        q: "Which platforms is Sultan X on?",
        a: "Android and iOS phones. Sign in with Google on Android or Apple on iOS, or start as a guest.",
      },
      {
        q: "Is it free?",
        a: "Yes, Sultan X is free to play. Optional in-app purchases are cosmetic only.", // Ashish to confirm "free to play"
      },
      {
        q: "Is it pay-to-win?",
        a: "No. Scoring ignores your car, nothing in the store changes a score, a rank or a match result, and rank rewards can only be earned.",
      },
      {
        q: "Which languages does it support?",
        a: "Arabic and English, with the full game mirrored for Arabic.",
      },
      {
        q: "Which countries can play?",
        a: "Sultan X is built for the Middle East and North Africa. Pre-register and we'll tell you when it reaches your country.",
      },
      {
        q: "When does it launch?",
        a: "Soon. Pre-register now to be first to know.",
      },
      {
        q: "Can I play with my friends?",
        a: "Yes. Add friends, join a Crew, drift together in the Drift Club or challenge them in a private room.",
      },
      {
        q: "How do I get the latest news?",
        a: "Pre-register for email news and follow Sultan X on social media.",
      },
    ],
  },
  footer: {
    studio: "Zybera Technologies FZC-LLC", // PLACEHOLDER: Ashish confirms the legal name
    rights: "All rights reserved.",
    privacy: "Privacy Policy",
    terms: "Terms of Use",
    contact: "Contact",
    disclaimer: "All game content shown is in development and may change.",
  },
  legal: {
    back: "Back to home",
    privacyTitle: "Privacy Policy",
    termsTitle: "Terms of Use",
    pending:
      "This page is being prepared with our legal counsel and will be published before launch.",
  },
  notFound: {
    title: "Wrong turn, Captain.",
    body: "This page doesn't exist.",
    cta: "Back to home",
  },
};

export type Copy = typeof en;
