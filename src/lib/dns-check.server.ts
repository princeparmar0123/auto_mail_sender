import { promises as dns } from "node:dns";

export type DnsStatus = "pass" | "warn" | "fail";
export type DomainReport = {
  domain: string;
  isFreeMailbox: boolean;
  mx: { status: DnsStatus; records: string[] };
  spf: { status: DnsStatus; record: string | null; detail: string };
  dkim: { status: DnsStatus; selectors: string[]; detail: string };
  dmarc: { status: DnsStatus; record: string | null; detail: string };
};

const FREE_MAILBOX_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "outlook.com",
  "hotmail.com",
  "live.com",
  "msn.com",
  "yahoo.com",
  "ymail.com",
  "icloud.com",
  "me.com",
  "aol.com",
  "proton.me",
  "protonmail.com",
  "zoho.com",
  "gmx.com",
  "mail.com",
  "yandex.com",
]);

const DKIM_SELECTORS = [
  "google",
  "default",
  "selector1",
  "selector2",
  "k1",
  "k2",
  "s1",
  "s2",
  "mail",
  "dkim",
  "smtp",
  "mx",
  "zoho",
  "zmail",
  "mandrill",
  "everlytickey1",
  "sig1",
  "hs1",
  "hs2",
  "pm",
  "sendgrid",
  "mailjet",
  "amazonses",
  "titan1",
];

const NETWORK_ERRORS = new Set(["ETIMEOUT", "ECONNREFUSED", "ESERVFAIL", "EREFUSED", "ECANCELLED"]);

async function txt(name: string, onNetworkError?: () => void) {
  try {
    const rows = await dns.resolveTxt(name);
    return rows.map((r) => r.join(""));
  } catch (e) {
    if (NETWORK_ERRORS.has((e as { code?: string }).code ?? "")) onNetworkError?.();
    return [];
  }
}

export async function checkDomain(domainInput: string): Promise<DomainReport> {
  const domain = domainInput.trim().toLowerCase().replace(/^.*@/, "");
  const isFreeMailbox = FREE_MAILBOX_DOMAINS.has(domain);

  // A lookup timeout must not be reported as "record missing".
  let rootLookupFailed = false;
  const markFailed = () => {
    rootLookupFailed = true;
  };
  const rootTxtPromise = txt(domain, markFailed);
  const dmarcPromise = txt(`_dmarc.${domain}`, markFailed);
  await Promise.all([rootTxtPromise, dmarcPromise]);
  if (rootLookupFailed) {
    throw new Error(
      `Couldn't reach DNS servers to check ${domain}. Check your internet connection and try again.`,
    );
  }

  const [mxRecords, rootTxt, dmarcTxt, dkimHits] = await Promise.all([
    dns
      .resolveMx(domain)
      .then((r) =>
        r.sort((a, b) => a.priority - b.priority).map((m) => m.exchange),
      )
      .catch(() => [] as string[]),
    rootTxtPromise,
    dmarcPromise,
    Promise.all(
      DKIM_SELECTORS.map(async (sel) => {
        const records = await txt(`${sel}._domainkey.${domain}`);
        if (records.some((r) => /v=dkim1|k=rsa|p=/i.test(r))) return sel;
        try {
          const cname = await dns.resolveCname(`${sel}._domainkey.${domain}`);
          return cname.length ? sel : null;
        } catch {
          return null;
        }
      }),
    ).then((r) => r.filter((x): x is string => Boolean(x))),
  ]);

  const spfRecord =
    rootTxt.find((r) => r.toLowerCase().startsWith("v=spf1")) ?? null;
  const spf: DomainReport["spf"] = !spfRecord
    ? {
        status: "fail",
        record: null,
        detail:
          "No SPF record. Add a TXT record so mail servers know who may send for this domain.",
      }
    : /[+?]all\b/.test(spfRecord)
      ? {
          status: "warn",
          record: spfRecord,
          detail:
            "SPF ends with +all/?all, which allows anyone to send. Use ~all or -all.",
        }
      : { status: "pass", record: spfRecord, detail: "SPF record found." };

  const dmarcRecord =
    dmarcTxt.find((r) => r.toLowerCase().startsWith("v=dmarc1")) ?? null;
  const dmarc: DomainReport["dmarc"] = !dmarcRecord
    ? {
        status: "fail",
        record: null,
        detail:
          "No DMARC record. Gmail and Yahoo require DMARC for bulk senders. Start with p=none.",
      }
    : {
        status: "pass",
        record: dmarcRecord,
        detail: /p=none/i.test(dmarcRecord)
          ? "DMARC found (p=none — monitoring mode, fine for now)."
          : "DMARC found.",
      };

  const dkim: DomainReport["dkim"] = dkimHits.length
    ? {
        status: "pass",
        selectors: dkimHits,
        detail: `DKIM key found (selector: ${dkimHits.join(", ")}).`,
      }
    : isFreeMailbox
      ? {
          status: "pass",
          selectors: [],
          detail: "Signed automatically by the mailbox provider.",
        }
      : {
          status: "warn",
          selectors: [],
          detail:
            "No DKIM key found on common selectors. Enable DKIM signing in your email provider (Google Workspace, Microsoft 365, Zoho…).",
        };

  return {
    domain,
    isFreeMailbox,
    mx: {
      status: mxRecords.length ? "pass" : "fail",
      records: mxRecords.slice(0, 5),
    },
    spf,
    dkim,
    dmarc,
  };
}
