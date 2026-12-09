// Privacy Policy and Terms of Use for the website (not the game).
// Recommended starting text, written for what this site actually does today:
// pre-registration, the partner and pitch-deck forms (saved to a Google Sheet),
// the language choice kept in the browser, and no analytics or ad cookies yet.
// MUST be reviewed by legal counsel before launch (GDD item SX-079), and the
// Arabic by a native speaker. {company} and {email} are filled in by LegalPage.astro.

export type LegalSection = { h: string; p?: string[]; list?: string[] };
export type LegalDoc = { updated: string; intro: string; sections: LegalSection[] };

export const CONTACT_EMAIL = "developer@zyberatechnologies.com";
const UPDATED = "2026-12-07";

export const LEGAL: Record<"en" | "ar", { privacy: LegalDoc; terms: LegalDoc; updatedLabel: string }> = {
  en: {
    updatedLabel: "Last updated",
    privacy: {
      updated: UPDATED,
      intro:
        "This policy explains what personal information {company} (\"we\", \"us\") collects through the Sultan X: Royal Drift website, why we collect it and the choices you have. It covers this website only. The game will have its own privacy policy when it launches.",
      sections: [
        {
          h: "What we collect",
          p: ["We only collect what you type into our forms, plus the minimum a website needs to work."],
          list: [
            "Pre-registration: your email address, country, platform (Android or iOS), language, and your consent to receive news.",
            "Get in touch and Get Pitch Deck: your name, company, email address, partnership type and message, as you enter them.",
            "Campaign tags: if you arrived from a link with campaign tags (utm_source, utm_medium, utm_campaign), we store those tags with your pre-registration.",
            "Your browser: your language choice is saved in your own browser (local storage) so the site opens in the same language next time. It is not sent to us.",
            "Server logs: our hosting provider keeps standard technical logs (such as IP address, browser type and time of visit) for security and to keep the site running.",
          ],
        },
        {
          h: "Why we use it",
          list: [
            "To send you news about Sultan X and tell you when the game or early access is available, if you asked us to.",
            "To reply to partnership, investment, publishing, brand and creator enquiries, and to send the pitch deck you requested.",
            "To understand which campaigns bring visitors, using totals rather than individual profiles.",
            "To keep the website secure and stop spam and abuse.",
          ],
          p: ["We use your information on the basis of your consent (news emails), your request (replying to you), and our legitimate interest in running a secure website."],
        },
        {
          h: "Cookies and tracking",
          p: [
            "The website does not currently use advertising or analytics cookies. If we add analytics later, we will update this policy and, where the law requires it, ask for your consent first.",
          ],
        },
        {
          h: "Who we share it with",
          p: [
            "We do not sell your personal information. We share it only with service providers that help us run the website and handle your requests, such as our hosting provider and Google (form submissions are stored in Google Sheets). They may only use it on our behalf. We may also disclose information when the law requires it.",
          ],
        },
        {
          h: "Where it is stored",
          p: [
            "Your information may be stored and processed outside your country, including by our service providers. When it is, we take reasonable steps to keep it protected as this policy describes.",
          ],
        },
        {
          h: "How long we keep it",
          list: [
            "Pre-registration details: until the game launches and for up to 12 months after, or until you unsubscribe or ask us to delete them.",
            "Enquiries and pitch deck requests: for as long as needed to handle the conversation, and no longer than 24 months.",
            "Server logs: for a short period, usually no more than 90 days.",
          ],
        },
        {
          h: "Your choices and rights",
          p: [
            "You can unsubscribe from news emails at any time using the link in any email or by contacting us. Depending on where you live, including under the UAE Personal Data Protection Law and the EU GDPR, you may also have the right to access, correct or delete your information, to object to or limit how we use it, and to withdraw your consent. To make a request, email {email}. You may also complain to your local data protection authority.",
          ],
        },
        {
          h: "Children",
          p: [
            "This website is not meant for children under 13, and we do not knowingly collect their information. If you believe a child has given us personal information, contact us and we will delete it.",
          ],
        },
        {
          h: "Security",
          p: [
            "We use reasonable technical and organisational measures to protect your information. No website is completely secure, so please do not send us sensitive information through our forms.",
          ],
        },
        {
          h: "Changes to this policy",
          p: ["We may update this policy. We will change the date at the top and, for important changes, let pre-registered players know by email."],
        },
        {
          h: "Contact us",
          p: ["{company}. Email: {email}"],
        },
      ],
    },
    terms: {
      updated: UPDATED,
      intro:
        "These terms apply to your use of the Sultan X: Royal Drift website, operated by {company} (\"we\", \"us\"). By using the website you agree to them. The game itself will have its own terms of service when it launches.",
      sections: [
        {
          h: "About the website",
          p: [
            "The website shares information about Sultan X: Royal Drift, a game that is still in development. Everything shown, including cars, modes, ranks, features, images and video, is work in progress and may change or never be released.",
          ],
        },
        {
          h: "Pre-registration",
          p: [
            "Pre-registering is free and only signs you up for news. It does not create a game account, reserve a username, guarantee access to early access or the final game, or give you any item or reward unless we clearly say so. You can unsubscribe at any time.",
          ],
        },
        {
          h: "Using the website",
          p: ["Please use the website lawfully. You must not:"],
          list: [
            "send false, misleading, offensive or unlawful information through our forms;",
            "send spam, or use bots or scripts to submit forms or scrape the site;",
            "try to break, overload or get unauthorised access to the website or its systems.",
          ],
        },
        {
          h: "What you send us",
          p: [
            "Make sure what you send through our forms is accurate and that you are allowed to share it. Do not send confidential information or unsolicited ideas: we may already be working on similar ideas, and sending one does not create any obligation for us.",
          ],
        },
        {
          h: "Our content",
          p: [
            "The Sultan X name, logo, artwork, videos, text and other content on this website belong to {company} or its licensors and are protected by law. You may share links to the website and view its content for personal use. Do not copy, change or use it commercially without our written permission.",
          ],
        },
        {
          h: "Pitch deck and partner materials",
          p: [
            "Any pitch deck or business material we send you is confidential and for your evaluation only. Please do not share it without our permission. It is not an offer of securities or of any investment.",
          ],
        },
        {
          h: "Links to other sites",
          p: ["The website may link to app stores, social networks and other sites we do not control. Their own terms and privacy policies apply."],
        },
        {
          h: "No warranty",
          p: [
            "The website is provided \"as is\". We do our best to keep it accurate and available, but we do not promise that it will always be correct, complete, secure or online.",
          ],
        },
        {
          h: "Limitation of liability",
          p: [
            "To the extent the law allows, we are not liable for any indirect or consequential loss, or any loss of data or profit, that comes from using or being unable to use the website. Nothing in these terms limits liability that cannot be limited by law.",
          ],
        },
        {
          h: "Changes",
          p: ["We may update these terms. The date at the top shows the latest version. If you keep using the website after a change, you accept the updated terms."],
        },
        {
          h: "Governing law",
          p: ["These terms are governed by the laws of the United Arab Emirates, and the courts of the United Arab Emirates have jurisdiction over any dispute."],
        },
        {
          h: "Contact us",
          p: ["{company}. Email: {email}"],
        },
      ],
    },
  },
  ar: {
    updatedLabel: "آخر تحديث",
    privacy: {
      updated: UPDATED,
      intro:
        "توضّح هذه السياسة المعلومات الشخصية التي تجمعها {company} («نحن») عبر موقع Sultan X: Royal Drift، وسبب جمعها، والخيارات المتاحة لك. تنطبق هذه السياسة على هذا الموقع فقط، وستكون للعبة سياسة خصوصية خاصة بها عند إطلاقها.",
      sections: [
        {
          h: "ما الذي نجمعه",
          p: ["نجمع فقط ما تكتبه في نماذجنا، إضافةً إلى الحد الأدنى الذي يحتاجه الموقع ليعمل."],
          list: [
            "التسجيل المسبق: بريدك الإلكتروني، ودولتك، ومنصتك (Android أو iOS)، ولغتك، وموافقتك على تلقي الأخبار.",
            "نموذجا «تواصل معنا» و«احصل على العرض التقديمي»: اسمك، وشركتك، وبريدك الإلكتروني، ونوع الشراكة، ورسالتك، كما تدخلها.",
            "وسوم الحملات: إذا وصلت عبر رابط يحمل وسوم حملات (utm_source وutm_medium وutm_campaign)، نحفظ هذه الوسوم مع تسجيلك المسبق.",
            "متصفحك: نحفظ اختيارك للغة في متصفحك (التخزين المحلي) ليفتح الموقع باللغة نفسها في المرة القادمة، ولا يُرسل إلينا.",
            "سجلات الخادم: يحتفظ مزوّد الاستضافة بسجلات تقنية معتادة (مثل عنوان IP ونوع المتصفح ووقت الزيارة) لأغراض الأمان وتشغيل الموقع.",
          ],
        },
        {
          h: "لماذا نستخدمها",
          list: [
            "لنرسل لك أخبار Sultan X ونخبرك عند توفر اللعبة أو الوصول المبكر، إن طلبت ذلك.",
            "للرد على استفسارات الشراكة والاستثمار والنشر والعلامات التجارية وصنّاع المحتوى، ولإرسال العرض التقديمي الذي طلبته.",
            "لفهم الحملات التي تجلب الزوار، باستخدام أرقام إجمالية لا ملفات فردية.",
            "للحفاظ على أمان الموقع ومنع الرسائل المزعجة وإساءة الاستخدام.",
          ],
          p: ["نستخدم معلوماتك بناءً على موافقتك (رسائل الأخبار)، أو طلبك (الرد عليك)، أو مصلحتنا المشروعة في تشغيل موقع آمن."],
        },
        {
          h: "ملفات تعريف الارتباط والتتبّع",
          p: [
            "لا يستخدم الموقع حاليًا ملفات تعريف ارتباط إعلانية أو تحليلية. إذا أضفنا أدوات تحليل لاحقًا، سنحدّث هذه السياسة ونطلب موافقتك أولًا حيث يشترط القانون ذلك.",
          ],
        },
        {
          h: "مع من نشاركها",
          p: [
            "لا نبيع معلوماتك الشخصية. نشاركها فقط مع مزوّدي خدمات يساعدوننا في تشغيل الموقع ومعالجة طلباتك، مثل مزوّد الاستضافة وGoogle (تُحفظ النماذج المرسلة في Google Sheets)، ولا يجوز لهم استخدامها إلا نيابةً عنا. وقد نفصح عن المعلومات عندما يلزمنا القانون بذلك.",
          ],
        },
        {
          h: "أين تُحفظ",
          p: [
            "قد تُحفظ معلوماتك وتُعالج خارج بلدك، بما في ذلك لدى مزوّدي خدماتنا. وفي هذه الحالة نتخذ خطوات معقولة لحمايتها كما تصف هذه السياسة.",
          ],
        },
        {
          h: "مدة الاحتفاظ بها",
          list: [
            "بيانات التسجيل المسبق: حتى إطلاق اللعبة ولمدة تصل إلى 12 شهرًا بعده، أو إلى أن تلغي اشتراكك أو تطلب حذفها.",
            "الاستفسارات وطلبات العرض التقديمي: طالما احتجنا إليها لمتابعة المحادثة، ولمدة لا تتجاوز 24 شهرًا.",
            "سجلات الخادم: لفترة قصيرة، عادةً لا تزيد على 90 يومًا.",
          ],
        },
        {
          h: "خياراتك وحقوقك",
          p: [
            "يمكنك إلغاء الاشتراك في رسائل الأخبار في أي وقت عبر الرابط الموجود في أي رسالة أو بالتواصل معنا. وبحسب مكان إقامتك، بما في ذلك وفق قانون حماية البيانات الشخصية في الإمارات واللائحة الأوروبية العامة لحماية البيانات، قد يحق لك الاطلاع على معلوماتك أو تصحيحها أو حذفها، والاعتراض على استخدامها أو تقييده، وسحب موافقتك. لتقديم طلب راسلنا على {email}، ويمكنك أيضًا تقديم شكوى إلى جهة حماية البيانات في بلدك.",
          ],
        },
        {
          h: "الأطفال",
          p: [
            "هذا الموقع غير موجّه للأطفال دون 13 عامًا، ولا نجمع معلوماتهم عن قصد. إذا كنت تعتقد أن طفلًا قدّم لنا معلومات شخصية، فتواصل معنا وسنحذفها.",
          ],
        },
        {
          h: "الأمان",
          p: [
            "نستخدم إجراءات تقنية وتنظيمية معقولة لحماية معلوماتك. لا يوجد موقع آمن تمامًا، لذا نرجو ألا ترسل معلومات حساسة عبر نماذجنا.",
          ],
        },
        {
          h: "التغييرات على هذه السياسة",
          p: ["قد نحدّث هذه السياسة. سنغيّر التاريخ في أعلى الصفحة، وسنُعلم المسجّلين مسبقًا بالتغييرات المهمة عبر البريد الإلكتروني."],
        },
        {
          h: "تواصل معنا",
          p: ["{company}. البريد الإلكتروني: {email}"],
        },
      ],
    },
    terms: {
      updated: UPDATED,
      intro:
        "تنطبق هذه الشروط على استخدامك لموقع Sultan X: Royal Drift الذي تديره {company} («نحن»). باستخدامك الموقع فإنك توافق عليها. وستكون للعبة نفسها شروط خدمة خاصة بها عند إطلاقها.",
      sections: [
        {
          h: "عن الموقع",
          p: [
            "يقدّم الموقع معلومات عن Sultan X: Royal Drift، وهي لعبة ما زالت قيد التطوير. كل ما يُعرض، بما في ذلك السيارات والأوضاع والرتب والميزات والصور والفيديو، قيد العمل وقد يتغير أو لا يُطلق أبدًا.",
          ],
        },
        {
          h: "التسجيل المسبق",
          p: [
            "التسجيل المسبق مجاني ويقتصر على الاشتراك في الأخبار. لا يُنشئ حسابًا في اللعبة، ولا يحجز اسم مستخدم، ولا يضمن الوصول المبكر أو اللعبة النهائية، ولا يمنحك أي عنصر أو مكافأة ما لم نذكر ذلك صراحة. يمكنك إلغاء الاشتراك في أي وقت.",
          ],
        },
        {
          h: "استخدام الموقع",
          p: ["نرجو استخدام الموقع بشكل قانوني. ولا يجوز لك:"],
          list: [
            "إرسال معلومات كاذبة أو مضللة أو مسيئة أو غير قانونية عبر نماذجنا؛",
            "إرسال رسائل مزعجة، أو استخدام برامج آلية لتعبئة النماذج أو نسخ محتوى الموقع؛",
            "محاولة تعطيل الموقع أو إثقاله أو الوصول غير المصرّح به إليه أو إلى أنظمته.",
          ],
        },
        {
          h: "ما ترسله إلينا",
          p: [
            "تأكد من أن ما ترسله عبر نماذجنا صحيح وأنه يحق لك مشاركته. لا ترسل معلومات سرية أو أفكارًا غير مطلوبة: فقد نكون نعمل على أفكار مشابهة، وإرسالها لا يُنشئ أي التزام علينا.",
          ],
        },
        {
          h: "محتوانا",
          p: [
            "اسم Sultan X وشعارها ورسوماتها ومقاطعها ونصوصها وسائر محتوى هذا الموقع مملوكة لـ {company} أو للجهات المرخِّصة لها ومحمية بالقانون. يمكنك مشاركة روابط الموقع ومشاهدة محتواه للاستخدام الشخصي، ولا يجوز نسخه أو تعديله أو استخدامه تجاريًا دون إذن كتابي منا.",
          ],
        },
        {
          h: "العرض التقديمي ومواد الشراكة",
          p: [
            "أي عرض تقديمي أو مواد أعمال نرسلها إليك سرية ولتقييمك فقط، فنرجو عدم مشاركتها دون إذننا. وهي ليست عرضًا لأوراق مالية أو لأي استثمار.",
          ],
        },
        {
          h: "الروابط إلى مواقع أخرى",
          p: ["قد يحتوي الموقع على روابط إلى متاجر التطبيقات وشبكات التواصل ومواقع أخرى لا نتحكم بها، وتنطبق عليها شروطها وسياسات خصوصيتها."],
        },
        {
          h: "إخلاء المسؤولية",
          p: [
            "يُقدَّم الموقع «كما هو». نبذل جهدنا ليبقى دقيقًا ومتاحًا، لكننا لا نضمن أن يكون دائمًا صحيحًا أو كاملًا أو آمنًا أو متصلًا.",
          ],
        },
        {
          h: "حدود المسؤولية",
          p: [
            "في الحدود التي يسمح بها القانون، لا نتحمل المسؤولية عن أي خسارة غير مباشرة أو تبعية، أو أي فقدان للبيانات أو الأرباح، ينتج عن استخدام الموقع أو تعذّر استخدامه. ولا يحدّ أي شيء في هذه الشروط من مسؤولية لا يجوز تقييدها قانونًا.",
          ],
        },
        {
          h: "التغييرات",
          p: ["قد نحدّث هذه الشروط، ويبيّن التاريخ في أعلى الصفحة أحدث نسخة. واستمرارك في استخدام الموقع بعد أي تغيير يعني قبولك للشروط المحدّثة."],
        },
        {
          h: "القانون الحاكم",
          p: ["تخضع هذه الشروط لقوانين دولة الإمارات العربية المتحدة، وتختص محاكم دولة الإمارات العربية المتحدة بالنظر في أي نزاع."],
        },
        {
          h: "تواصل معنا",
          p: ["{company}. البريد الإلكتروني: {email}"],
        },
      ],
    },
  },
};
