// Bank transfer files generated from a payment batch.
//
// MASAV (מס״ב) — Israeli inter-bank clearing, fixed-width 128-character records, CRLF line ends:
//   K  header   1 'K' · 2-9 institute code (8) · 10-11 '00' · 12-17 payment date YYMMDD · 18 '0' · 19-21 serial '001'
//               · 22 '0' · 23-28 creation date YYMMDD · 29-33 sending institute (5) · 34-39 '000000'
//               · 40-69 institute name (30) · 70-125 spaces (56) · 126-128 'KOT'
//   1  movement 1 '1' · 2-9 institute (8) · 10-11 '00' · 12-17 '000000' · 18-19 bank (2) · 20-22 branch (3)
//               · 23-26 account type '0000' · 27-35 account (9) · 36 '0' · 37-45 payee id (9) · 46-61 payee name (16)
//               · 62-74 amount in agorot (13) · 75-94 reference (20) · 95-102 period YYMMYYMM · 103-105 '000'
//               · 106-108 '006' (credit transfer) · 109-126 zeros (18) · 127-128 spaces
//   5  total    1 '5' · 2-9 institute (8) · 10-11 '00' · 12-17 payment date · 18 '0' · 19-21 '001'
//               · 22-36 total in agorot (15) · 37-51 zeros (15) · 52-58 record count (7) · 59-65 zeros (7) · 66-128 spaces
//   9  end      128 × '9'
// Hebrew text is written in visual order (reversed) as MASAV systems expect; the download is encoded CP862
// (Hebrew letters 0x80–0x9A), one byte per character, so each line is exactly 128 bytes. A UTF-8 preview of the
// same content is offered for inspection.
//
// SWIFT — one MT103 single customer credit transfer per USD payment, messages separated by '$'.
import "server-only";

export type BankLine = {
  requestNumber: string; invoice: string; supplierName: string; supplierLegalId: string | null; billingMonth: string;
  amount: number; currency: string; bankCode: string | null; branch: string | null; account: string; iban: string | null; swift: string | null; holder: string; bankName: string;
};
export type BatchHead = { number: string; name: string; executeDate: Date; orgName: string; orgLegalId: string | null; source?: { bank: string; branch: string; account: string; currency: string } | null };

const digits = (s: string | null | undefined) => (s ?? "").replace(/\D/g, "");
const padL = (s: string | number, n: number, c = "0") => String(s).slice(-n).padStart(n, c);
const padR = (s: string, n: number) => (s.length > n ? s.slice(0, n) : s.padEnd(n, " "));
const yymmdd = (d: Date) => `${String(d.getFullYear()).slice(2)}${padL(d.getMonth() + 1, 2)}${padL(d.getDate(), 2)}`;

/** Visual-order Hebrew: reverse runs so the bank's left-to-right printer shows the name correctly. */
function visual(s: string, max = 99) {
  // cut to the field width before reversing, so a long name keeps its beginning
  const clean = s.replace(/[״"׳'`]/g, "").replace(/[^\u05D0-\u05EAA-Za-z0-9 .\-&]/g, " ").replace(/\s+/g, " ").trim().slice(0, max).trim();
  return /[\u05D0-\u05EA]/.test(clean) ? [...clean].reverse().join("") : clean.toUpperCase();
}

/**
 * MASAV assigns each paying organisation an institute code (8 digits) and a sending-institute code (5 digits).
 * Set them in MASAV_INSTITUTE_CODE / MASAV_SENDING_INSTITUTE. Without them the file falls back to digits of the
 * company ID, which is good for a format check only — the bank will not accept it.
 */
export function instituteCode(legalId: string | null) {
  return padL(digits(process.env.MASAV_INSTITUTE_CODE) || digits(legalId) || "0", 8);
}
export const masavConfigured = () => !!digits(process.env.MASAV_INSTITUTE_CODE);

export function masavText(h: BatchHead, lines: BankLine[]) {
  const inst = instituteCode(h.orgLegalId);
  const today = new Date();
  const pay = yymmdd(h.executeDate);
  const out: string[] = [];
  out.push("K" + inst + "00" + pay + "0" + "001" + "0" + yymmdd(today) + padL(digits(process.env.MASAV_SENDING_INSTITUTE) || inst.slice(-5), 5) + "000000" + padR(visual(h.orgName, 30), 30) + " ".repeat(56) + "KOT");
  let total = 0;
  for (const l of lines) {
    const ag = Math.round(l.amount * 100);
    total += ag;
    const [y, m] = l.billingMonth.split("-");
    const period = `${y.slice(2)}${m}${y.slice(2)}${m}`;
    out.push(
      "1" + inst + "00" + "000000" + padL(digits(l.bankCode), 2) + padL(digits(l.branch), 3) + "0000" + padL(digits(l.account), 9) + "0" +
      padL(digits(l.supplierLegalId), 9) + padR(visual(l.holder || l.supplierName, 16), 16) + padL(ag, 13) + padR(l.requestNumber.replace(/^PAY-/, "") + " " + l.invoice, 20).replace(/[^\x20-\x7E]/g, " ") +
      period + "000" + "006" + "0".repeat(18) + "  ",
    );
  }
  out.push("5" + inst + "00" + pay + "0" + "001" + padL(total, 15) + "0".repeat(15) + padL(lines.length, 7) + "0".repeat(7) + " ".repeat(63));
  out.push("9".repeat(128));
  for (const l of out) if (l.length !== 128) throw new Error(`MASAV record length ${l.length} ≠ 128`);
  return out.join("\r\n") + "\r\n";
}

/** CP862 (DOS Hebrew) encoding — Hebrew letters → 0x80..0x9A, ASCII as is, anything else → space. */
export function cp862(s: string) {
  const buf = Buffer.alloc(s.length);
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    buf[i] = c < 0x80 ? c : c >= 0x05d0 && c <= 0x05ea ? 0x80 + (c - 0x05d0) : 0x20;
  }
  return buf;
}

const BIC: Record<string, string> = { "10": "LUMIILIT", "11": "IDBLILIT", "12": "POALILIT", "13": "IGBLILIT", "14": "OTZRILIT", "17": "MRKAILIT", "20": "MIZBILIT", "31": "FIRBILIT", "46": "MASDILIT", "52": "PAGIILIT", "54": "JERUILIT" };

const latin = (s: string) => s.replace(/[^A-Za-z0-9 /\-?:().,'+]/g, "").replace(/\s+/g, " ").trim();

export function swiftText(h: BatchHead, lines: BankLine[]) {
  const sender = (h.source && BIC[digits(h.source.bank)]) || "POALILIT";
  const valueDate = yymmdd(h.executeDate);
  const msgs = lines.map((l, i) => {
    const ref = latin(`${h.number}-${i + 1}`).slice(0, 16);
    const amt = l.amount.toFixed(2).replace(".", ",");
    const recvBic = (l.swift ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").padEnd(8, "X").slice(0, 8);
    const benAcc = (l.iban || l.account).replace(/\s/g, "");
    return [
      `{1:F01${sender}AXXX0000000000}{2:I103${recvBic}XXXXN}{4:`,
      `:20:${ref}`,
      `:23B:CRED`,
      `:32A:${valueDate}${l.currency}${amt}`,
      `:50K:/${digits(h.source?.account) || "00000000"}`,
      latin(h.orgName) || "SABATIER GROUP",
      `:59:/${benAcc}`,
      (latin(l.holder) || latin(l.supplierName) || "BENEFICIARY").slice(0, 35),
      `:70:/INV/${latin(l.invoice)} ${latin(l.requestNumber)}`.slice(0, 39),
      `:71A:OUR`,
      `-}`,
    ].join("\r\n");
  });
  return msgs.join("\r\n$\r\n") + "\r\n";
}
