// Content checks for cold email. Runs in the browser, no network calls.
// Not a guarantee — inbox placement also depends on domain setup (SPF/DKIM/DMARC),
// sending volume and reputation — but it catches the most common content mistakes.

export type CheckLevel = "pass" | "warn" | "fail";
export type ContentCheck = {
  id: string;
  level: CheckLevel;
  title: string;
  detail: string;
};
export type SpamReport = {
  score: number;
  grade: "Great" | "Good" | "Risky" | "Poor";
  checks: ContentCheck[];
  triggerWords: string[];
};

const SPAM_PHRASES = [
  "100% free",
  "100% satisfied",
  "act now",
  "additional income",
  "affordable",
  "all new",
  "apply now",
  "as seen on",
  "bargain",
  "be your own boss",
  "best price",
  "big bucks",
  "billion",
  "buy now",
  "call now",
  "cancel at any time",
  "cash",
  "cheap",
  "click below",
  "click here",
  "congratulations",
  "credit card",
  "dear friend",
  "discount",
  "do it today",
  "don't delete",
  "double your",
  "earn money",
  "easy money",
  "exclusive deal",
  "extra income",
  "fast cash",
  "final notice",
  "for free",
  "free access",
  "free gift",
  "free trial",
  "get paid",
  "giveaway",
  "guarantee",
  "guaranteed",
  "incredible deal",
  "increase sales",
  "instant",
  "investment",
  "limited time",
  "lowest price",
  "make money",
  "miracle",
  "money back",
  "no catch",
  "no cost",
  "no fees",
  "no obligation",
  "no strings attached",
  "offer expires",
  "once in a lifetime",
  "only $",
  "order now",
  "please read",
  "pre-approved",
  "prize",
  "promise you",
  "risk-free",
  "risk free",
  "save big",
  "special promotion",
  "this isn't spam",
  "this is not spam",
  "unbeatable",
  "unlimited",
  "urgent",
  "winner",
  "you have been selected",
  "100%",
  "act immediately",
  "free money",
  "free consultation",
  "earn",
  "$$$",
  "€€€",
  "winning",
];

const URL_SHORTENERS = [
  "bit.ly",
  "tinyurl",
  "goo.gl",
  "t.co/",
  "ow.ly",
  "is.gd",
  "buff.ly",
  "rebrand.ly",
  "cutt.ly",
  "shorturl",
];

function stripVars(text: string) {
  return text
    .replace(/\{\{[^}]*\}\}/g, "Alex")
    .replace(
      /\{([^{}]*\|[^{}]*)\}/g,
      (_, inner: string) => inner.split("|")[0],
    );
}

export function analyzeContent(input: {
  subject: string;
  body: string;
  hasAttachment?: boolean;
}): SpamReport {
  const checks: ContentCheck[] = [];
  const subject = stripVars(input.subject ?? "");
  const body = stripVars(input.body ?? "");
  const all = `${subject}\n${body}`.toLowerCase();
  let penalty = 0;
  const add = (c: ContentCheck, cost: number) => {
    checks.push(c);
    if (c.level !== "pass") penalty += cost;
  };

  // Trigger words
  const triggerWords = SPAM_PHRASES.filter((p) => {
    const escaped = p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(^|[^a-z])${escaped}([^a-z]|$)`, "i").test(all);
  });
  add(
    triggerWords.length === 0
      ? {
          id: "words",
          level: "pass",
          title: "No spam trigger words",
          detail: "Your copy avoids common spam phrases.",
        }
      : {
          id: "words",
          level: triggerWords.length > 2 ? "fail" : "warn",
          title: `${triggerWords.length} spam trigger word${triggerWords.length > 1 ? "s" : ""}`,
          detail: `Rephrase: ${triggerWords
            .slice(0, 8)
            .map((w) => `"${w}"`)
            .join(", ")}`,
        },
    Math.min(30, triggerWords.length * 8),
  );

  // Subject
  const subjLen = subject.trim().length;
  if (!subjLen)
    add(
      {
        id: "subject",
        level: "fail",
        title: "Subject is empty",
        detail: "Emails without a subject are often filtered.",
      },
      25,
    );
  else if (subjLen > 60)
    add(
      {
        id: "subject",
        level: "warn",
        title: "Subject is long",
        detail: `${subjLen} characters. Aim for under 50 — short, lowercase-ish subjects look personal.`,
      },
      6,
    );
  else
    add(
      {
        id: "subject",
        level: "pass",
        title: "Subject length is good",
        detail: `${subjLen} characters.`,
      },
      0,
    );

  const capsWords =
    (subject.match(/\b[A-Z]{4,}\b/g) ?? []).length +
    (body.match(/\b[A-Z]{5,}\b/g) ?? []).length;
  add(
    capsWords === 0
      ? {
          id: "caps",
          level: "pass",
          title: "No ALL-CAPS shouting",
          detail: "Good.",
        }
      : {
          id: "caps",
          level: capsWords > 2 ? "fail" : "warn",
          title: "ALL-CAPS words found",
          detail: `${capsWords} word(s) in capitals. Write in normal sentence case.`,
        },
    Math.min(15, capsWords * 5),
  );

  const exclaims = (all.match(/!/g) ?? []).length;
  const subjectExclaim = subject.includes("!");
  add(
    exclaims <= 1 && !subjectExclaim
      ? {
          id: "punct",
          level: "pass",
          title: "Punctuation looks natural",
          detail: "No excessive ! marks.",
        }
      : {
          id: "punct",
          level: subjectExclaim || exclaims > 3 ? "fail" : "warn",
          title: "Too many exclamation marks",
          detail: subjectExclaim
            ? "Remove ! from the subject line."
            : `${exclaims} exclamation marks. Keep it to one or none.`,
        },
    subjectExclaim ? 10 : Math.min(10, exclaims * 2),
  );

  // Links
  const links = body.match(/https?:\/\/[^\s)>"]+|www\.[^\s)>"]+/gi) ?? [];
  const shortened = links.filter((l) =>
    URL_SHORTENERS.some((s) => l.toLowerCase().includes(s)),
  );
  if (shortened.length)
    add(
      {
        id: "links",
        level: "fail",
        title: "Link shortener used",
        detail:
          "bit.ly-style links are heavily filtered. Use the full link to your own domain.",
      },
      20,
    );
  else if (links.length > 2)
    add(
      {
        id: "links",
        level: "warn",
        title: `${links.length} links`,
        detail: "Cold emails with 0–1 links land in the inbox most often.",
      },
      10,
    );
  else if (links.length === 2)
    add(
      {
        id: "links",
        level: "warn",
        title: "2 links",
        detail: "Consider keeping just one link (or none) in the first email.",
      },
      4,
    );
  else
    add(
      {
        id: "links",
        level: "pass",
        title: links.length ? "1 link" : "No links",
        detail: "Low link count — good for a first-touch email.",
      },
      0,
    );

  // Length
  const words = body.trim().split(/\s+/).filter(Boolean).length;
  if (words < 25)
    add(
      {
        id: "length",
        level: "warn",
        title: "Very short email",
        detail: `${words} words. Very short emails can look automated; 50–150 words works well.`,
      },
      6,
    );
  else if (words > 250)
    add(
      {
        id: "length",
        level: "warn",
        title: "Long email",
        detail: `${words} words. Cold emails under 150 words get more replies and fewer spam flags.`,
      },
      6,
    );
  else
    add(
      {
        id: "length",
        level: "pass",
        title: "Good length",
        detail: `${words} words.`,
      },
      0,
    );

  // Personalization
  const hasVars = /\{\{[^}]+\}\}/.test(`${input.subject}${input.body}`);
  add(
    hasVars
      ? {
          id: "personal",
          level: "pass",
          title: "Personalised",
          detail: "Uses {{variables}} so each email is unique.",
        }
      : {
          id: "personal",
          level: "warn",
          title: "No personalisation",
          detail:
            "Add {{first_name}} or {{company}}. Identical emails sent in bulk are a strong spam signal.",
        },
    10,
  );

  const hasSpintax =
    /\{[^{}]*\|[^{}]*\}/.test(input.body ?? "") ||
    /\{[^{}]*\|[^{}]*\}/.test(input.subject ?? "");
  add(
    hasSpintax
      ? {
          id: "spintax",
          level: "pass",
          title: "Uses variations",
          detail: "Spintax makes each email's wording slightly different.",
        }
      : {
          id: "spintax",
          level: "warn",
          title: "No wording variations",
          detail:
            "Tip: write {Hi|Hello|Hey} {{first_name}} so not every email is identical.",
        },
    3,
  );

  // Money / symbols
  const symbols = (all.match(/[$€£₹]\s?\d|%\s*off|\d+%/g) ?? []).length;
  if (symbols > 0)
    add(
      {
        id: "money",
        level: symbols > 2 ? "fail" : "warn",
        title: "Prices or percentages",
        detail:
          "Money amounts and % offers look promotional. Save pricing for the reply.",
      },
      Math.min(12, symbols * 4),
    );

  // Opt-out
  const hasOptOut =
    /(unsubscribe|opt[- ]?out|not interested|not relevant|let me know if|reply ["“]?no|don't want to hear|stop hearing)/i.test(
      body,
    );
  add(
    hasOptOut
      ? {
          id: "optout",
          level: "pass",
          title: "Has an opt-out line",
          detail: "Gives recipients an easy way to say no.",
        }
      : {
          id: "optout",
          level: "warn",
          title: "No opt-out line",
          detail:
            'Add a soft line like "Not relevant? Just reply and I won\'t follow up." It reduces spam reports.',
        },
    6,
  );

  if (input.hasAttachment)
    add(
      {
        id: "attach",
        level: "warn",
        title: "Attachment on a cold email",
        detail:
          "Attachments from unknown senders are often filtered. Consider sending it after they reply.",
      },
      10,
    );

  const score = Math.max(0, Math.min(100, 100 - penalty));
  const grade =
    score >= 85
      ? "Great"
      : score >= 70
        ? "Good"
        : score >= 50
          ? "Risky"
          : "Poor";
  return { score, grade, checks, triggerWords };
}
